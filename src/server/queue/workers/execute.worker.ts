// src/server/queue/workers/execute.worker.ts
import { Worker } from "bullmq";
import { redisConnection } from "../connection";
import { 
  callWorkerForExecution, 
  getApiKey 
} from "@/server/services/orchestration.service";
import { prisma } from "@/server/lib/prisma";
import { AgentRole, AgentAction } from "@prisma/client";
import { PlanSubTask, AgentConfig } from "@/server/services/orchestration.service";

export const executeWorker = new Worker<{ pipelineId: string; subTaskId: string; workerConfigId: string }>(
  "execute",
  async (job) => {
    const { pipelineId, subTaskId, workerConfigId } = job.data;
    
    const subTask = await prisma.ticket.findUnique({
      where: { id: subTaskId },
      include: { project: true, parent: { include: { project: true } } },
    });
    
    if (!subTask) throw new Error("Sub-task not found");
    
    const workerConfig = await prisma.agentConfig.findUnique({
      where: { id: workerConfigId },
    });
    
    if (!workerConfig) throw new Error("Worker config not found");
    
    const pipeline = await prisma.pipeline.findUnique({
      where: { id: pipelineId },
      include: { ticket: { include: { project: true } } },
    });
    
    if (!pipeline) throw new Error("Pipeline not found");
    
    const parentTicket = subTask.parent;
    if (!parentTicket) throw new Error("Parent ticket not found");
    
    const workerApiKey = await getApiKey(parentTicket.project.orgId, workerConfig.provider);
    
    // Get dependency outputs
    const dependencies: string[] = []; // TODO: Parse from sub-task or plan
    const dependencyOutputs: Array<{ subTaskId: string; output: string }> = dependencies.map((d) => ({
      subTaskId: d,
      output: "", // TODO: Fetch from AgentLog
    }));
    
    const output = await callWorkerForExecution(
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
      {
        id: workerConfig.id,
        provider: workerConfig.provider,
        model: workerConfig.model,
        temperature: workerConfig.temperature,
        maxTokens: workerConfig.maxTokens,
      } as AgentConfig,
      workerApiKey,
      parentTicket.description,
      dependencyOutputs
    );
    
    // Store output in AgentLog
    await prisma.agentLog.create({
      data: {
        ticketId: subTask.id,
        pipelineId,
        agentRole: AgentRole.WORKER,
        agentConfigId: workerConfig.id,
        action: AgentAction.EXECUTE,
        inputPrompt: "execute",
        output,
        tokenCount: 0,
        latencyMs: 0,
      },
    });
    
    // Enqueue verify job
    const { verifyQueue } = await import("../queues");
    await verifyQueue.add("verify", { pipelineId, subTaskId });
    
    return { output };
  },
  { connection: redisConnection, concurrency: 5 }
);

executeWorker.on("completed", (job) => {
  console.log(`Execute job ${job.id} completed`);
});

executeWorker.on("failed", (job, err) => {
  console.error(`Execute job ${job?.id} failed:`, err);
});