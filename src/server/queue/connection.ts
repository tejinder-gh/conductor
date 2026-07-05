// src/server/queue/connection.ts
import { createClient, RedisClientType } from "redis";

let redisClient: RedisClientType | null = null;

export async function connectRedis(): Promise<RedisClientType> {
  if (redisClient?.isOpen) return redisClient;
  
  const url = process.env.REDIS_URL || "redis://localhost:6379";
  
  redisClient = createClient({ url });
  
  redisClient.on("error", (err) => {
    console.error("Redis Client Error:", err);
  });
  
  redisClient.on("connect", () => {
    console.log("Redis connected");
  });
  
  redisClient.on("reconnecting", () => {
    console.log("Redis reconnecting...");
  });
  
  await redisClient.connect();
  
  return redisClient;
}

export function getRedisClient(): RedisClientType | null {
  return redisClient;
}

export const redisConnection = {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379"),
  password: process.env.REDIS_PASSWORD || undefined,
};

export async function disconnectRedis(): Promise<void> {
  if (redisClient?.isOpen) {
    await redisClient.quit();
    redisClient = null;
  }
}