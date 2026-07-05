// src/server/trpc/routers/board.ts
import { z } from "zod";
import { memberProcedure, orgProcedure, router } from "../router";
import { prisma } from "@/server/lib/prisma";

export const boardRouter = router({
  get: orgProcedure
    .input(z.object({ projectId: z.string() }))
    .query(async ({ input, ctx }) => {
      const project = await prisma.project.findFirst({
        where: { id: input.projectId, orgId: ctx.orgId },
        include: {
          board: {
            include: {
              columns: {
                orderBy: { position: "asc" },
                include: {
                  tickets: {
                    orderBy: { position: "asc" },
                    include: { assignee: { select: { id: true, name: true, email: true, image: true } } },
                  },
                },
              },
            },
          },
        },
      });
      if (!project) throw new Error("PROJECT_NOT_FOUND");
      return project.board;
    }),

  addColumn: memberProcedure
    .input(z.object({ boardId: z.string(), name: z.string().min(1), position: z.number().int().min(0) }))
    .mutation(async ({ input, ctx }) => {
      const board = await prisma.board.findFirst({
        where: { id: input.boardId, project: { orgId: ctx.orgId } },
      });
      if (!board) throw new Error("BOARD_NOT_FOUND");

      // Shift existing columns
      await prisma.boardColumn.updateMany({
        where: { boardId: input.boardId, position: { gte: input.position } },
        data: { position: { increment: 1 } },
      });

      return prisma.boardColumn.create({
        data: { boardId: input.boardId, name: input.name, position: input.position, type: "CUSTOM" },
      });
    }),

  updateColumn: memberProcedure
    .input(z.object({ columnId: z.string(), name: z.string().min(1).optional(), position: z.number().int().min(0).optional() }))
    .mutation(async ({ input, ctx }) => {
      const column = await prisma.boardColumn.findFirst({
        where: { id: input.columnId, board: { project: { orgId: ctx.orgId } } },
      });
      if (!column) throw new Error("COLUMN_NOT_FOUND");

      if (input.position !== undefined && input.position !== column.position) {
        const boardId = column.boardId;
        if (input.position > column.position) {
          // Moving down - shift up
          await prisma.boardColumn.updateMany({
            where: { boardId, position: { gt: column.position, lte: input.position } },
            data: { position: { decrement: 1 } },
          });
        } else {
          // Moving up - shift down
          await prisma.boardColumn.updateMany({
            where: { boardId, position: { gte: input.position, lt: column.position } },
            data: { position: { increment: 1 } },
          });
        }
      }

      return prisma.boardColumn.update({
        where: { id: input.columnId },
        data: { name: input.name, position: input.position },
      });
    }),

  removeColumn: memberProcedure
    .input(z.object({ columnId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const column = await prisma.boardColumn.findFirst({
        where: { id: input.columnId, board: { project: { orgId: ctx.orgId } } },
        include: { tickets: true },
      });
      if (!column) throw new Error("COLUMN_NOT_FOUND");

      // Move tickets to first BACKLOG column
      const backlogColumn = await prisma.boardColumn.findFirst({
        where: { boardId: column.boardId, type: "BACKLOG" },
      });
      if (backlogColumn && column.tickets.length > 0) {
        await prisma.ticket.updateMany({
          where: { columnId: input.columnId },
          data: { columnId: backlogColumn.id, status: "BACKLOG" },
        });
      }

      // Delete column and shift positions
      await prisma.boardColumn.delete({ where: { id: input.columnId } });
      await prisma.boardColumn.updateMany({
        where: { boardId: column.boardId, position: { gt: column.position } },
        data: { position: { decrement: 1 } },
      });

      return { success: true };
    }),

  moveTicket: memberProcedure
    .input(z.object({ ticketId: z.string(), toColumnId: z.string(), toPosition: z.number().int().min(0) }))
    .mutation(async ({ input, ctx }) => {
      const ticket = await prisma.ticket.findFirst({
        where: { id: input.ticketId, project: { orgId: ctx.orgId } },
      });
      if (!ticket) throw new Error("TICKET_NOT_FOUND");

      const toColumn = await prisma.boardColumn.findFirst({
        where: { id: input.toColumnId, board: { project: { orgId: ctx.orgId } } },
      });
      if (!toColumn) throw new Error("TARGET_COLUMN_NOT_FOUND");

      // Shift tickets in target column
      await prisma.ticket.updateMany({
        where: { columnId: input.toColumnId, position: { gte: input.toPosition } },
        data: { position: { increment: 1 } },
      });

      // Update ticket
      const updated = await prisma.ticket.update({
        where: { id: input.ticketId },
        data: { columnId: input.toColumnId, position: input.toPosition, status: toColumn.type },
      });

      return updated;
    }),
});