// src/server/queue/workers/plan.worker.ts
import { Worker } from "bullmq";
import { redisConnection } from "../connection";
import { orchestrationService } from "@/server/services/orchestration.service";
import { prisma } from "@/server/lib/prisma";
import { PipelineStatus } from "@prisma/client";

export const planWorker = new Worker<{ pipelineId: string }>(
  "plan",
  async (job) => {
    const { pipelineId } = job.data;
    
    const pipeline = await prisma.pipeline.findUnique({
      where: { id: pipelineId },
      include: { ticket: { include: { project: true, column: true } } },
    });
    
    if (!pipeline) throw new Error("Pipeline not found");
    
    const orchestratorConfig = await prisma.agentConfig.findUnique({
      where: { id: pipeline.orchestratorConfigId },
    });
    
    if (!orchestratorConfig) throw new Error("Orchestrator config not found");
    
    await orchestrationService["executePlan"](
      pipelineId,
      pipeline.ticket,
      {
        id: orchestratorConfig.id,
        provider: orchestratorConfig.provider,
        model: orchestratorConfig.model,
        temperature: orchestratorConfig.temperature,
        maxTokens: orchestratorConfig.maxTokens,
      },
      // API key will be fetched inside executePlan
      ""
    );
  },
  { connection: redisConnection }
);

planWorker.on("completed", (job) => {
  console.log(`Plan job ${job.id} completed`);
});

planWorker.on("failed", (job, err) => {
  console.error(`Plan job ${job?.id} failed:`, err);
});