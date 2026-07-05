// src/server/trpc/routers/agent.ts
import { z } from "zod";
import { adminProcedure, orgProcedure, router } from "../router";
import { prisma } from "@/server/lib/prisma";
import { AgentRole, LlmProvider } from "@prisma/client";

export const agentRouter = router({
  listConfigs: orgProcedure.query(async ({ ctx }) => {
    const orgId = ctx.orgId!;
    return prisma.agentConfig.findMany({ where: { orgId }, orderBy: { role: "asc" } });
  }),

  getConfig: orgProcedure
    .input(z.object({ configId: z.string() }))
    .query(async ({ input, ctx }) => {
      const orgId = ctx.orgId!;
      const config = await prisma.agentConfig.findFirst({ where: { id: input.configId, orgId } });
      if (!config) throw new Error("CONFIG_NOT_FOUND");
      return config;
    }),

  createConfig: adminProcedure
    .input(
      z.object({
        orgId: z.string(),
        name: z.string().min(1),
        role: z.nativeEnum(AgentRole),
        provider: z.nativeEnum(LlmProvider),
        model: z.string().min(1),
        systemPrompt: z.string().min(1),
        temperature: z.number().min(0).max(2).default(0.7),
        maxTokens: z.number().min(1).max(32768).default(4096),
        maxRetries: z.number().min(0).max(10).default(3),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.orgId !== ctx.orgId) throw new Error("FORBIDDEN");
      return prisma.agentConfig.create({ data: input });
    }),

  updateConfig: adminProcedure
    .input(
      z.object({
        configId: z.string(),
        name: z.string().min(1).optional(),
        role: z.nativeEnum(AgentRole).optional(),
        provider: z.nativeEnum(LlmProvider).optional(),
        model: z.string().min(1).optional(),
        systemPrompt: z.string().min(1).optional(),
        temperature: z.number().min(0).max(2).optional(),
        maxTokens: z.number().min(1).max(32768).optional(),
        maxRetries: z.number().min(0).max(10).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const orgId = ctx.orgId!;
      const { configId, ...data } = input;
      const config = await prisma.agentConfig.findFirst({ where: { id: configId, orgId } });
      if (!config) throw new Error("CONFIG_NOT_FOUND");
      return prisma.agentConfig.update({ where: { id: configId }, data });
    }),

  deleteConfig: adminProcedure
    .input(z.object({ configId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const orgId = ctx.orgId!;
      const config = await prisma.agentConfig.findFirst({ where: { id: input.configId, orgId } });
      if (!config) throw new Error("CONFIG_NOT_FOUND");
      await prisma.agentConfig.delete({ where: { id: input.configId } });
      return { success: true };
    }),

  saveTemplate: adminProcedure
    .input(z.object({ configId: z.string(), templateName: z.string().min(1) }))
    .mutation(async ({ input, ctx }) => {
      const orgId = ctx.orgId!;
      const config = await prisma.agentConfig.findFirst({ where: { id: input.configId, orgId } });
      if (!config) throw new Error("CONFIG_NOT_FOUND");
      return prisma.agentConfig.create({
        data: {
          orgId,
          name: input.templateName,
          role: config.role,
          provider: config.provider,
          model: config.model,
          systemPrompt: config.systemPrompt,
          temperature: config.temperature,
          maxTokens: config.maxTokens,
          maxRetries: config.maxRetries,
          isTemplate: true,
        },
      });
    }),
});