// src/server/queue/queues.ts
import { Queue } from "bullmq";
import { redisConnection } from "./connection";

export const planQueue = new Queue("plan", { connection: redisConnection });
export const executeQueue = new Queue("execute", { connection: redisConnection });
export const verifyQueue = new Queue("verify", { connection: redisConnection });

export type PlanJobData = { pipelineId: string };
export type ExecuteJobData = { pipelineId: string; subTaskId: string; workerConfigId: string };
export type VerifyJobData = { pipelineId: string; subTaskId: string };

planQueue.on("error", (err) => console.error("Plan queue error:", err));
executeQueue.on("error", (err) => console.error("Execute queue error:", err));
verifyQueue.on("error", (err) => console.error("Verify queue error:", err));