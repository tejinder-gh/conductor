// src/server/services/orchestration.service.ts
import { prisma } from "@/server/lib/prisma";
import { PipelineStatus, AgentRole, AgentAction } from "@prisma/client";
import { callLLM, LLMCallParams } from "./llm/provider-adapter";
import { decryptApiKey } from "@/server/lib/crypto";
import {
  ORCHESTRATOR_PLAN_SYSTEM_PROMPT,
  ORCHESTRATOR_PLAN_USER_PROMPT,
  ORCHESTRATOR_VERIFY_SYSTEM_PROMPT,
  ORCHESTRATOR_VERIFY_USER_PROMPT,
  WORKER_EXECUTE_SYSTEM_PROMPT,
  WORKER_EXECUTE_USER_PROMPT,
} from "./llm/prompts";
import { LlmProvider } from "@prisma/client";

export interface PlanSubTask {
  id: string;
  title: string;
  description: string;
  type: "FEATURE" | "BUG" | "TASK" | "RESEARCH";
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  assignedAgentRole: string;
  dependencies: string[];
  acceptanceCriteria: string;
}

export interface OrchestratorPlan {
  subTasks: PlanSubTask[];
}

export interface VerifyResult {
  decision: "APPROVED" | "REJECTED" | "ESCALATE";
  reason?: string;
  feedback?: string;
}

export interface AgentConfig {
  id: string;
  provider: LlmProvider;
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface TicketWithRelations {
  id: string;
  title: string;
  description: string;
  type: string;
  priority: string;
  acceptanceCriteria: string | null;
  column: { name: string } | null;
  project: { id: string; orgId: string; name: string; createdAt: Date; updatedAt: Date; description: string | null };
  creatorId: string;
}

export interface SubTaskWithTicketId extends PlanSubTask {
  ticketId: string;
}

export async function getApiKey(orgId: string, provider: LlmProvider): Promise<string> {
  const apiKeyRecord = await prisma.apiKey.findFirst({
    where: { orgId, provider, isActive: true },
  });
  if (!apiKeyRecord) {
    throw new Error(`No active API key for provider ${provider}`);
  }
  return decryptApiKey(apiKeyRecord.encryptedKey);
}

export async function getAgentConfig(configId: string) {
  const config = await prisma.agentConfig.findUnique({ where: { id: configId } });
  if (!config) throw new Error(`Agent config ${configId} not found`);
  return config;
}

export function parseJsonResponse<T>(content: string): T {
  try {
    return JSON.parse(content);
  } catch {
    const match = content.match(/```json\n([\s\S]*?)\n```/);
    if (match) {
      return JSON.parse(match[1]);
    }
    throw new Error("Failed to parse LLM response as JSON");
  }
}

export async function callOrchestratorForPlan(
  ticket: TicketWithRelations,
  orchestratorConfig: AgentConfig,
  apiKey: string
): Promise<OrchestratorPlan> {
  const userPrompt = ORCHESTRATOR_PLAN_USER_PROMPT({
    title: ticket.title,
    description: ticket.description,
    type: ticket.type,
    priority: ticket.priority,
    acceptanceCriteria: ticket.acceptanceCriteria || "None specified",
    context: ticket.column?.name,
  });

  const params: LLMCallParams = {
    provider: orchestratorConfig.provider,
    model: orchestratorConfig.model,
    apiKey,
    systemPrompt: ORCHESTRATOR_PLAN_SYSTEM_PROMPT,
    userPrompt,
    temperature: orchestratorConfig.temperature,
    maxTokens: orchestratorConfig.maxTokens,
  };

  const response = await callLLM(params);

  await prisma.agentLog.create({
    data: {
      ticketId: ticket.id,
      agentRole: AgentRole.ORCHESTRATOR,
      agentConfigId: orchestratorConfig.id,
      action: AgentAction.PLAN,
      inputPrompt: params.systemPrompt + "\n\n" + params.userPrompt,
      output: response.content,
      tokenCount: response.tokenCount.total,
      latencyMs: response.latencyMs,
    },
  });

  return parseJsonResponse<OrchestratorPlan>(response.content);
}

export async function callWorkerForExecution(
  subTask: PlanSubTask,
  workerConfig: AgentConfig,
  apiKey: string,
  parentContext?: string,
  dependencyOutputs?: Array<{ subTaskId: string; output: string }>
): Promise<string> {
  const userPrompt = WORKER_EXECUTE_USER_PROMPT(
    {
      title: subTask.title,
      description: subTask.description,
      type: subTask.type,
      acceptanceCriteria: subTask.acceptanceCriteria || "",
    },
    parentContext,
    dependencyOutputs
  );

  const params: LLMCallParams = {
    provider: workerConfig.provider,
    model: workerConfig.model,
    apiKey,
    systemPrompt: WORKER_EXECUTE_SYSTEM_PROMPT,
    userPrompt,
    temperature: workerConfig.temperature,
    maxTokens: workerConfig.maxTokens,
  };

  const response = await callLLM(params);

  await prisma.agentLog.create({
    data: {
      ticketId: subTask.id,
      agentRole: AgentRole.WORKER,
      agentConfigId: workerConfig.id,
      action: AgentAction.EXECUTE,
      inputPrompt: params.systemPrompt + "\n\n" + params.userPrompt,
      output: response.content,
      tokenCount: response.tokenCount.total,
      latencyMs: response.latencyMs,
    },
  });

  return response.content;
}

export async function callOrchestratorForVerification(
  subTask: PlanSubTask,
  workerOutput: string,
  orchestratorConfig: AgentConfig,
  apiKey: string,
  parentContext?: string
): Promise<VerifyResult> {
  const userPrompt = ORCHESTRATOR_VERIFY_USER_PROMPT(
    {
      title: subTask.title,
      description: subTask.description,
      acceptanceCriteria: subTask.acceptanceCriteria || "",
      type: subTask.type,
    },
    workerOutput,
    parentContext
  );

  const params: LLMCallParams = {
    provider: orchestratorConfig.provider,
    model: orchestratorConfig.model,
    apiKey,
    systemPrompt: ORCHESTRATOR_VERIFY_SYSTEM_PROMPT,
    userPrompt,
    temperature: orchestratorConfig.temperature,
    maxTokens: orchestratorConfig.maxTokens,
  };

  const response = await callLLM(params);

  await prisma.agentLog.create({
    data: {
      ticketId: subTask.id,
      agentRole: AgentRole.ORCHESTRATOR,
      agentConfigId: orchestratorConfig.id,
      action: AgentAction.VERIFY,
      inputPrompt: params.systemPrompt + "\n\n" + params.userPrompt,
      output: response.content,
      tokenCount: response.tokenCount.total,
      latencyMs: response.latencyMs,
    },
  });

  return parseJsonResponse<VerifyResult>(response.content);
}

export class OrchestrationService {
  async startPipeline(ticketId: string, orchestratorConfigId: string) {
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: { project: true, column: true },
    });
    if (!ticket) throw new Error("TICKET_NOT_FOUND");

    const orchestratorConfig = await getAgentConfig(orchestratorConfigId);
    if (orchestratorConfig.role !== AgentRole.ORCHESTRATOR) {
      throw new Error("NOT_ORCHESTRATOR_CONFIG");
    }

    const apiKey = await getApiKey(ticket.project.orgId, orchestratorConfig.provider);

    const pipeline = await prisma.pipeline.upsert({
      where: { ticketId },
      create: {
        ticketId,
        orchestratorConfigId,
        status: PipelineStatus.PLANNING,
      },
      update: {
        orchestratorConfigId,
        status: PipelineStatus.PLANNING,
        error: null,
      },
    });

    await prisma.pipelineEvent.create({
      data: { pipelineId: pipeline.id, type: "pipeline:started", payload: {} },
    });

    this.executePlan(pipeline.id, ticket, orchestratorConfig, apiKey).catch(async (err) => {
      await prisma.pipeline.update({
        where: { id: pipeline.id },
        data: { status: PipelineStatus.FAILED, error: err.message },
      });
      await prisma.pipelineEvent.create({
        data: { pipelineId: pipeline.id, type: "pipeline:failed", payload: { error: err.message } },
      });
    });

    return { pipelineId: pipeline.id };
  }

  private async executePlan(
      pipelineId: string,
      ticket: TicketWithRelations,
      orchestratorConfig: AgentConfig,
      apiKey: string
    ) {
    try {
      const plan = await callOrchestratorForPlan(ticket, orchestratorConfig, apiKey);

      await prisma.pipeline.update({
        where: { id: pipelineId },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: { plan: JSON.parse(JSON.stringify(plan)) as any },
      });

      const createdSubTasks: SubTaskWithTicketId[] = [];
      for (let i = 0; i < plan.subTasks.length; i++) {
        const st = plan.subTasks[i];
        const column = await prisma.boardColumn.findFirst({
          where: { board: { projectId: ticket.project.id }, type: "PLANNING" },
        });

        const subTask = await prisma.ticket.create({
          data: {
            projectId: ticket.project.id,
            parentId: ticket.id,
            columnId: column?.id,
            title: st.title,
            description: st.description,
            type: st.type,
            priority: st.priority,
            acceptanceCriteria: st.acceptanceCriteria,
            creatorId: ticket.creatorId,
            position: i,
          },
        });
        createdSubTasks.push({ ...st, ticketId: subTask.id });
      }

      await prisma.pipeline.update({
        where: { id: pipelineId },
        data: {
          totalSubTasks: createdSubTasks.length,
          status: PipelineStatus.EXECUTING,
        },
      });

      await prisma.pipelineEvent.create({
        data: {
          pipelineId,
          type: "plan:created",
          payload: { subTasks: createdSubTasks.map((s) => ({ id: s.ticketId, title: s.title })) },
        },
      });

      await this.dispatchSubTasks(pipelineId, ticket, createdSubTasks, orchestratorConfig, apiKey);
    } catch (err) {
      await prisma.pipeline.update({
        where: { id: pipelineId },
        data: { status: PipelineStatus.FAILED, error: (err as Error).message },
      });
      throw err;
    }
  }

  private async dispatchSubTasks(
      pipelineId: string,
      parentTicket: TicketWithRelations,
      subTasks: SubTaskWithTicketId[],
      orchestratorConfig: AgentConfig,
      apiKey: string
    ) {
    const completed = new Set<string>();
    const remaining = new Map(subTasks.map((s) => [s.ticketId, s]));

    while (remaining.size > 0) {
      let progress = false;

      for (const [ticketId, subTask] of remaining) {
        const depsMet = subTask.dependencies.every((d) => completed.has(d));
        if (!depsMet) continue;

        const workerConfig = await prisma.agentConfig.findFirst({
          where: { orgId: parentTicket.project.orgId, role: AgentRole.WORKER },
          orderBy: { createdAt: "desc" },
        });
        if (!workerConfig) throw new Error("NO_WORKER_CONFIG");

        const workerApiKey = await getApiKey(parentTicket.project.orgId, workerConfig.provider);

        await prisma.ticket.update({
          where: { id: ticketId },
          data: { status: "IN_PROGRESS" },
        });

        await prisma.pipelineEvent.create({
          data: { pipelineId, type: "subtask:dispatched", payload: { subTaskId: ticketId } },
        });

        const dependencyOutputs = subTask.dependencies
          .map((d) => {
            const dep = subTasks.find((s) => s.id === d);
            if (!dep) return null;
            return { subTaskId: d, output: "" };
          })
          .filter(Boolean) as Array<{ subTaskId: string; output: string }>;

        try {
          const output = await callWorkerForExecution(
            { ...subTask, id: ticketId },
            workerConfig,
            workerApiKey,
            parentTicket.description,
            dependencyOutputs
          );

          const verification = await callOrchestratorForVerification(
            { ...subTask, id: ticketId },
            output,
            orchestratorConfig,
            apiKey,
            parentTicket.description
          );

          if (verification.decision === "APPROVED") {
            const reviewColumn = await prisma.boardColumn.findFirst({
              where: { board: { projectId: parentTicket.project.id }, type: "REVIEW" },
            });
            await prisma.ticket.update({
              where: { id: ticketId },
              data: { columnId: reviewColumn?.id, status: "REVIEW" },
            });

            await prisma.pipeline.update({
              where: { id: pipelineId },
              data: { completedSubTasks: { increment: 1 } },
            });

            await prisma.pipelineEvent.create({
              data: { pipelineId, type: "subtask:approved", payload: { subTaskId: ticketId } },
            });
          } else if (verification.decision === "REJECTED") {
            await prisma.pipelineEvent.create({
              data: {
                pipelineId,
                type: "subtask:rejected",
                payload: { subTaskId: ticketId, feedback: verification.feedback },
              },
            });
          } else if (verification.decision === "ESCALATE") {
            const attentionColumn = await prisma.boardColumn.findFirst({
              where: { board: { projectId: parentTicket.project.id }, type: "NEEDS_HUMAN_ATTENTION" },
            });
            await prisma.ticket.update({
              where: { id: ticketId },
              data: { columnId: attentionColumn?.id, status: "NEEDS_HUMAN_ATTENTION" },
            });

            await prisma.pipelineEvent.create({
              data: { pipelineId, type: "subtask:escalated", payload: { subTaskId: ticketId, reason: verification.reason } },
            });
          }

          completed.add(subTask.id);
          remaining.delete(ticketId);
          progress = true;
        } catch (err) {
          await prisma.pipeline.update({
            where: { id: pipelineId },
            data: { failedSubTasks: { increment: 1 } },
          });
          throw err;
        }
      }

      if (!progress) {
        throw new Error("Unable to progress: circular dependency or all remaining sub-tasks blocked");
      }
    }

    await prisma.pipeline.update({
      where: { id: pipelineId },
      data: { status: PipelineStatus.REVIEW },
    });

    await prisma.pipelineEvent.create({
      data: { pipelineId, type: "pipeline:review", payload: {} },
    });
  }

  async cancelPipeline(pipelineId: string) {
    await prisma.pipeline.update({
      where: { id: pipelineId },
      data: { status: PipelineStatus.CANCELLED },
    });
    await prisma.pipelineEvent.create({
      data: { pipelineId, type: "pipeline:cancelled", payload: {} },
    });
  }

  async approveSubTask(subTaskId: string) {
    const subTask = await prisma.ticket.findUnique({ where: { id: subTaskId } });
    if (!subTask) throw new Error("SUBTASK_NOT_FOUND");

    const reviewColumn = await prisma.boardColumn.findFirst({
      where: { board: { projectId: subTask.projectId }, type: "REVIEW" },
    });
    return prisma.ticket.update({
      where: { id: subTaskId },
      data: { columnId: reviewColumn?.id, status: "REVIEW" },
    });
  }

  async rejectSubTask(subTaskId: string, feedback: string) {
    const subTask = await prisma.ticket.findUnique({ where: { id: subTaskId } });
    if (!subTask) throw new Error("SUBTASK_NOT_FOUND");
    return subTask;
  }
}

export const orchestrationService = new OrchestrationService();