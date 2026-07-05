// src/server/trpc/routers/ticket.ts
import { z } from "zod";
import { memberProcedure, orgProcedure, router } from "../router";
import { prisma } from "@/server/lib/prisma";
import { TicketType, Priority } from "@prisma/client";

export const ticketRouter = router({
  list: orgProcedure
    .input(
      z.object({
        projectId: z.string(),
        filters: z
          .object({
            assigneeId: z.string().optional(),
            labels: z.array(z.string()).optional(),
            type: z.nativeEnum(TicketType).optional(),
            priority: z.nativeEnum(Priority).optional(),
            columnId: z.string().optional(),
          })
          .optional(),
      })
    )
    .query(async ({ input, ctx }) => {
      const where: Record<string, unknown> = { projectId: input.projectId, parentId: null };
      if (input.filters) {
        if (input.filters.assigneeId) where.assigneeId = input.filters.assigneeId;
        if (input.filters.labels?.length) where.labels = { hasSome: input.filters.labels };
        if (input.filters.type) where.type = input.filters.type;
        if (input.filters.priority) where.priority = input.filters.priority;
        if (input.filters.columnId) where.columnId = input.filters.columnId;
      }
      return prisma.ticket.findMany({
        where,
        orderBy: [{ columnId: "asc" }, { position: "asc" }],
        include: { assignee: { select: { id: true, name: true, email: true, image: true } } },
      });
    }),

  get: orgProcedure
    .input(z.object({ ticketId: z.string() }))
    .query(async ({ input, ctx }) => {
      const ticket = await prisma.ticket.findFirst({
        where: { id: input.ticketId, project: { orgId: ctx.orgId } },
        include: {
          assignee: { select: { id: true, name: true, email: true, image: true } },
          creator: { select: { id: true, name: true, email: true, image: true } },
          column: true,
          subTasks: {
            orderBy: { position: "asc" },
            include: { assignee: { select: { id: true, name: true, email: true, image: true } } },
          },
          agentLogs: { orderBy: { createdAt: "desc" } },
          attachments: { orderBy: { createdAt: "desc" } },
        },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");
      return ticket;
    }),

  create: memberProcedure
    .input(
      z.object({
        projectId: z.string(),
        title: z.string().min(1),
        description: z.string(),
        type: z.nativeEnum(TicketType).default("TASK"),
        priority: z.nativeEnum(Priority).default("MEDIUM"),
        labels: z.array(z.string()).default([]),
        acceptanceCriteria: z.string().optional(),
        assigneeId: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.projectId !== ctx.orgId) throw new Error("FORBIDDEN");
      const column = await prisma.boardColumn.findFirst({
        where: { board: { projectId: input.projectId }, type: "BACKLOG" },
      });
      if (!column) throw new Error("BACKLOG_COLUMN_NOT_FOUND");

      const count = await prisma.ticket.count({ where: { columnId: column.id } });
      return prisma.ticket.create({
        data: {
          projectId: input.projectId,
          columnId: column.id,
          title: input.title,
          description: input.description,
          type: input.type,
          priority: input.priority,
          labels: input.labels,
          acceptanceCriteria: input.acceptanceCriteria,
          assigneeId: input.assigneeId,
          creatorId: ctx.user!.id,
          position: count,
        },
      });
    }),

  update: memberProcedure
    .input(
      z.object({
        ticketId: z.string(),
        title: z.string().min(1).optional(),
        description: z.string().optional(),
        type: z.nativeEnum(TicketType).optional(),
        priority: z.nativeEnum(Priority).optional(),
        labels: z.array(z.string()).optional(),
        acceptanceCriteria: z.string().optional(),
        assigneeId: z.string().nullable().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const { ticketId, ...data } = input;
      const ticket = await prisma.ticket.findFirst({
        where: { id: ticketId, project: { orgId: ctx.orgId } },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");
      return prisma.ticket.update({ where: { id: ticketId }, data });
    }),

  delete: memberProcedure
    .input(z.object({ ticketId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const ticket = await prisma.ticket.findFirst({
        where: { id: input.ticketId, project: { orgId: ctx.orgId } },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");
      await prisma.ticket.delete({ where: { id: input.ticketId } });
      return { success: true };
    }),

  assign: memberProcedure
    .input(z.object({ ticketId: z.string(), assigneeId: z.string().nullable() }))
    .mutation(async ({ input, ctx }) => {
      const ticket = await prisma.ticket.findFirst({
        where: { id: input.ticketId, project: { orgId: ctx.orgId } },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");
      return prisma.ticket.update({ where: { id: input.ticketId }, data: { assigneeId: input.assigneeId } });
    }),

  addLabel: memberProcedure
    .input(z.object({ ticketId: z.string(), label: z.string().min(1) }))
    .mutation(async ({ input, ctx }) => {
      const ticket = await prisma.ticket.findFirst({
        where: { id: input.ticketId, project: { orgId: ctx.orgId } },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");
      if (ticket.labels.includes(input.label)) return ticket;
      return prisma.ticket.update({
        where: { id: input.ticketId },
        data: { labels: [...ticket.labels, input.label] },
      });
    }),

  removeLabel: memberProcedure
    .input(z.object({ ticketId: z.string(), label: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const ticket = await prisma.ticket.findFirst({
        where: { id: input.ticketId, project: { orgId: ctx.orgId } },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");
      return prisma.ticket.update({
        where: { id: input.ticketId },
        data: { labels: ticket.labels.filter((l) => l !== input.label) },
      });
    }),
});