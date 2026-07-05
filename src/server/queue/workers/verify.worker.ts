// src/server/queue/workers/verify.worker.ts
import { Worker } from "bullmq";
import { redisConnection } from "../connection";
import { 
  getApiKey,
  callOrchestratorForVerification 
} from "@/server/services/orchestration.service";
import { prisma } from "@/server/lib/prisma";
import { AgentRole, AgentAction } from "@prisma/client";
import { PlanSubTask, AgentConfig, VerifyResult } from "@/server/services/orchestration.service";

export const verifyWorker = new Worker<{ pipelineId: string; subTaskId: string }>(
  "verify",
  async (job) => {
    const { pipelineId, subTaskId } = job.data;
    
    const subTask = await prisma.ticket.findUnique({
      where: { id: subTaskId },
      include: { project: true, parent: { include: { project: true } } },
    });
    
    if (!subTask) throw new Error("Sub-task not found");
    
    const pipeline = await prisma.pipeline.findUnique({
      where: { id: pipelineId },
      include: { ticket: { include: { project: true } } },
    });
    
    if (!pipeline) throw new Error("Pipeline not found");
    
    const orchestratorConfig = await prisma.agentConfig.findUnique({
      where: { id: pipeline.orchestratorConfigId },
    });
    
    if (!orchestratorConfig) throw new Error("Orchestrator config not found");
    
    // Get the worker output from AgentLog
    const agentLog = await prisma.agentLog.findFirst({
      where: { ticketId: subTaskId, action: "EXECUTE", status: "COMPLETED" },
      orderBy: { createdAt: "desc" },
    });
    
    if (!agentLog) throw new Error("No worker output found");
    
    const parentTicket = subTask.parent;
    if (!parentTicket) throw new Error("Parent ticket not found");
    
    const apiKey = await getApiKey(parentTicket.project.orgId, orchestratorConfig.provider);
    
    const verification = await callOrchestratorForVerification(
      {
        id: subTask.id,
        title: subTask.title,
        description: subTask.description,
        type: subTask.type as PlanSubTask["type"],
        priority: subTask.priority as PlanSubTask["priority"],
        acceptanceCriteria: subTask.acceptanceCriteria || "",
        dependencies: [],
        assignedAgentRole: "WORKER",
      },
      agentLog.output,
      {
        id: orchestratorConfig.id,
        provider: orchestratorConfig.provider,
        model: orchestratorConfig.model,
        temperature: orchestratorConfig.temperature,
        maxTokens: orchestratorConfig.maxTokens,
      } as AgentConfig,
      apiKey,
      parentTicket.description
    ) as VerifyResult;
    
    // Log verification
    await prisma.agentLog.create({
      data: {
        ticketId: subTask.id,
        pipelineId,
        agentRole: AgentRole.ORCHESTRATOR,
        agentConfigId: orchestratorConfig.id,
        action: AgentAction.VERIFY,
        inputPrompt: "verify",
        output: JSON.stringify(verification),
        tokenCount: 0,
        latencyMs: 0,
      },
    });
    
    if (verification.decision === "APPROVED") {
      const reviewColumn = await prisma.boardColumn.findFirst({
        where: { board: { projectId: parentTicket.projectId }, type: "REVIEW" },
      });
      await prisma.ticket.update({
        where: { id: subTaskId },
        data: { columnId: reviewColumn?.id, status: "REVIEW" },
      });
      
      await prisma.pipeline.update({
        where: { id: pipelineId },
        data: { completedSubTasks: { increment: 1 } },
      });
      
      await prisma.pipelineEvent.create({
        data: { pipelineId, type: "subtask:approved", payload: { subTaskId } },
      });
    } else if (verification.decision === "REJECTED") {
      // Retry logic - re-queue execute with feedback
      await prisma.pipelineEvent.create({
        data: {
          pipelineId,
          type: "subtask:rejected",
          payload: { subTaskId, feedback: verification.feedback },
        },
      });
    } else if (verification.decision === "ESCALATE") {
      const attentionColumn = await prisma.boardColumn.findFirst({
        where: { board: { projectId: parentTicket.projectId }, type: "NEEDS_HUMAN_ATTENTION" },
      });
      await prisma.ticket.update({
        where: { id: subTaskId },
        data: { columnId: attentionColumn?.id, status: "NEEDS_HUMAN_ATTENTION" },
      });
      
      await prisma.pipelineEvent.create({
        data: { pipelineId, type: "subtask:escalated", payload: { subTaskId, reason: verification.reason } },
      });
    }
    
    return verification;
  },
  { connection: redisConnection, concurrency: 3 }
);

verifyWorker.on("completed", (job) => {
  console.log(`Verify job ${job.id} completed`);
});

verifyWorker.on("failed", (job, err) => {
  console.error(`Verify job ${job?.id} failed:`, err);
});