// src/server/trpc/routers/pipeline.ts
import { z } from "zod";
import { memberProcedure, orgProcedure, router } from "../router";
import { prisma } from "@/server/lib/prisma";
import { PipelineStatus } from "@prisma/client";

const completedStatuses: PipelineStatus[] = [PipelineStatus.DONE, PipelineStatus.FAILED, PipelineStatus.CANCELLED];

export const pipelineRouter = router({
  start: memberProcedure
    .input(z.object({ ticketId: z.string(), orchestratorConfigId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const ticket = await prisma.ticket.findFirst({
        where: { id: input.ticketId, project: { orgId: ctx.orgId } },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");

      const config = await prisma.agentConfig.findFirst({
        where: { id: input.orchestratorConfigId, orgId: ctx.orgId, role: "ORCHESTRATOR" },
      });
      if (!config) throw new Error("ORCHESTRATOR_CONFIG_NOT_FOUND");

      const existing = await prisma.pipeline.findUnique({ where: { ticketId: input.ticketId } });
      if (existing && !completedStatuses.includes(existing.status)) {
        throw new Error("PIPELINE_ALREADY_RUNNING");
      }

      const pipeline = await prisma.pipeline.upsert({
        where: { ticketId: input.ticketId },
        create: { ticketId: input.ticketId, orchestratorConfigId: input.orchestratorConfigId, status: PipelineStatus.PLANNING },
        update: { orchestratorConfigId: input.orchestratorConfigId, status: PipelineStatus.PLANNING, error: null },
      });

      return { pipelineId: pipeline.id };
    }),

  get: orgProcedure
    .input(z.object({ pipelineId: z.string() }))
    .query(async ({ input, ctx }) => {
      return prisma.pipeline.findFirst({
        where: { id: input.pipelineId, ticket: { project: { orgId: ctx.orgId } } },
        include: { agentLogs: { orderBy: { createdAt: "asc" } }, pipelineEvents: { orderBy: { createdAt: "asc" } } },
      });
    }),

  getByTicket: orgProcedure
    .input(z.object({ ticketId: z.string() }))
    .query(async ({ input, ctx }) => {
      return prisma.pipeline.findFirst({
        where: { ticketId: input.ticketId, ticket: { project: { orgId: ctx.orgId } } },
        include: { agentLogs: { orderBy: { createdAt: "asc" } }, pipelineEvents: { orderBy: { createdAt: "asc" } } },
      });
    }),

  cancel: memberProcedure
    .input(z.object({ pipelineId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const pipeline = await prisma.pipeline.findFirst({
        where: { id: input.pipelineId, ticket: { project: { orgId: ctx.orgId } } },
      });
      if (!pipeline) throw new Error("PIPELINE_NOT_FOUND");
      if (completedStatuses.includes(pipeline.status)) {
        throw new Error("PIPELINE_ALREADY_COMPLETED");
      }

      await prisma.pipeline.update({
        where: { id: input.pipelineId },
        data: { status: PipelineStatus.CANCELLED },
      });

      return { success: true };
    }),

  approveSubTask: memberProcedure
    .input(z.object({ subTaskId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const subTask = await prisma.ticket.findFirst({
        where: { id: input.subTaskId, project: { orgId: ctx.orgId } },
      });
      if (!subTask) throw new Error("SUBTASK_NOT_FOUND");
      const reviewColumn = await prisma.boardColumn.findFirst({
        where: { board: { projectId: subTask.projectId }, type: "REVIEW" },
      });
      return prisma.ticket.update({
        where: { id: input.subTaskId },
        data: { columnId: reviewColumn?.id },
      });
    }),

  rejectSubTask: memberProcedure
    .input(z.object({ subTaskId: z.string(), feedback: z.string().min(1) }))
    .mutation(async ({ input, ctx }) => {
      const subTask = await prisma.ticket.findFirst({
        where: { id: input.subTaskId, project: { orgId: ctx.orgId } },
      });
      if (!subTask) throw new Error("SUBTASK_NOT_FOUND");
      return subTask;
    }),

  approvePlan: memberProcedure
    .input(z.object({ pipelineId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const pipeline = await prisma.pipeline.findFirst({
        where: { id: input.pipelineId, ticket: { project: { orgId: ctx.orgId } } },
      });
      if (!pipeline) throw new Error("PIPELINE_NOT_FOUND");
      return pipeline;
    }),

  modifyPlan: memberProcedure
    .input(z.object({ pipelineId: z.string(), modifications: z.any() }))
    .mutation(async ({ input, ctx }) => {
      const pipeline = await prisma.pipeline.findFirst({
        where: { id: input.pipelineId, ticket: { project: { orgId: ctx.orgId } } },
      });
      if (!pipeline) throw new Error("PIPELINE_NOT_FOUND");
      return pipeline;
    }),

  retrySubTask: memberProcedure
    .input(z.object({ subTaskId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const subTask = await prisma.ticket.findFirst({
        where: { id: input.subTaskId, project: { orgId: ctx.orgId } },
      });
      if (!subTask) throw new Error("SUBTASK_NOT_FOUND");
      return { success: true };
    }),
});