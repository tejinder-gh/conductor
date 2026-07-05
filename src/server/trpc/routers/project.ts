// src/server/trpc/routers/project.ts
import { z } from "zod";
import { adminProcedure, memberProcedure, orgProcedure, router } from "../router";
import { prisma } from "@/server/lib/prisma";

export const projectRouter = router({
  list: orgProcedure.query(async ({ ctx }) => {
    return prisma.project.findMany({
      where: { orgId: ctx.orgId },
      orderBy: { createdAt: "desc" },
    });
  }),

  create: memberProcedure
    .input(z.object({ orgId: z.string(), name: z.string().min(1), description: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      if (input.orgId !== ctx.orgId) throw new Error("FORBIDDEN");
      if (!ctx.orgId) throw new Error("FORBIDDEN");
      const project = await prisma.project.create({
        data: { orgId: input.orgId, name: input.name, description: input.description },
      });

      // Create default board with columns
      await prisma.board.create({
        data: {
          projectId: project.id,
          name: "Main Board",
          columns: {
            create: [
              { name: "Backlog", position: 0, type: "BACKLOG", isDefault: true },
              { name: "Planning", position: 1, type: "PLANNING", isDefault: true },
              { name: "In Progress", position: 2, type: "IN_PROGRESS", isDefault: true },
              { name: "Review", position: 3, type: "REVIEW", isDefault: true },
              { name: "Needs Human Attention", position: 4, type: "NEEDS_HUMAN_ATTENTION", isDefault: true },
              { name: "Done", position: 5, type: "DONE", isDefault: true },
            ],
          },
        },
      });

      return project;
    }),

  get: orgProcedure
    .input(z.object({ projectId: z.string() }))
    .query(async ({ input, ctx }) => {
      return prisma.project.findFirst({
        where: { id: input.projectId, orgId: ctx.orgId },
        include: { board: { include: { columns: { orderBy: { position: "asc" } } } } },
      });
    }),

  update: memberProcedure
    .input(z.object({ projectId: z.string(), name: z.string().min(1), description: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      const orgId = ctx.orgId!;
      return prisma.project.update({
        where: { id: input.projectId, orgId },
        data: { name: input.name, description: input.description },
      });
    }),

  delete: adminProcedure
    .input(z.object({ projectId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const orgId = ctx.orgId!;
      await prisma.project.delete({ where: { id: input.projectId, orgId } });
      return { success: true };
    }),
});