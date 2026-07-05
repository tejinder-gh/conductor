// src/server/queue/worker.ts
import { planWorker } from "./workers/plan.worker";
import { executeWorker } from "./workers/execute.worker";
import { verifyWorker } from "./workers/verify.worker";
import { connectRedis } from "./connection";

async function startWorkers() {
  await connectRedis();
  console.log("Connected to Redis");
  console.log("Starting BullMQ workers...");
  
  // Workers are automatically started when imported
  // This file just ensures they're loaded
  
  console.log("Plan worker:", planWorker.name);
  console.log("Execute worker:", executeWorker.name);
  console.log("Verify worker:", verifyWorker.name);
  
  // Handle graceful shutdown
  process.on("SIGTERM", async () => {
    console.log("Shutting down workers...");
    await Promise.all([
      planWorker.close(),
      executeWorker.close(),
      verifyWorker.close(),
    ]);
    process.exit(0);
  });
  
  process.on("SIGINT", async () => {
    console.log("Shutting down workers...");
    await Promise.all([
      planWorker.close(),
      executeWorker.close(),
      verifyWorker.close(),
    ]);
    process.exit(0);
  });
}

startWorkers().catch((err) => {
  console.error("Failed to start workers:", err);
  process.exit(1);
});