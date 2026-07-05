// src/server/trpc/routers/org.ts
import { z } from "zod";
import { adminProcedure, memberProcedure, orgProcedure, router } from "../router";
import { prisma } from "@/server/lib/prisma";
import { OrgRole } from "@prisma/client";

export const orgRouter = router({
  list: orgProcedure.query(async ({ ctx }) => {
    return prisma.organization.findMany({
      where: { members: { some: { userId: ctx.user!.id } } },
    });
  }),

  get: orgProcedure
    .input(z.object({ orgId: z.string() }))
    .query(async ({ input, ctx }) => {
      const org = await prisma.organization.findFirst({
        where: { id: input.orgId, members: { some: { userId: ctx.user!.id } } },
      });
      if (!org) throw new Error("ORG_NOT_FOUND");
      return org;
    }),

  update: adminProcedure
    .input(z.object({ orgId: z.string(), name: z.string().min(1) }))
    .mutation(async ({ input, ctx }) => {
      return prisma.organization.update({
        where: { id: input.orgId },
        data: { name: input.name },
      });
    }),

  listMembers: orgProcedure
    .input(z.object({ orgId: z.string() }))
    .query(async ({ input, ctx }) => {
      return prisma.orgMember.findMany({
        where: { orgId: input.orgId },
        include: { user: { select: { id: true, email: true, name: true, image: true } } },
      });
    }),

  invite: adminProcedure
    .input(z.object({ orgId: z.string(), email: z.string().email(), role: z.nativeEnum(OrgRole).default("MEMBER") }))
    .mutation(async ({ input, ctx }) => {
      const user = await prisma.user.findUnique({ where: { email: input.email } });
      if (user) {
        const existing = await prisma.orgMember.findUnique({
          where: { orgId_userId: { orgId: input.orgId, userId: user.id } },
        });
        if (existing) throw new Error("ALREADY_MEMBER");
        await prisma.orgMember.create({ data: { orgId: input.orgId, userId: user.id, role: input.role } });
        return { orgId: input.orgId };
      }
      // Create invitation (simplified - in production send email)
      const token = crypto.randomUUID();
      await prisma.orgInvitation.create({
        data: { orgId: input.orgId, email: input.email, role: input.role, token, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
      });
      return { orgId: input.orgId };
    }),

  acceptInvite: orgProcedure
    .input(z.object({ token: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const invite = await prisma.orgInvitation.findUnique({ where: { token: input.token } });
      if (!invite || invite.expiresAt < new Date()) throw new Error("INVALID_OR_EXPIRED_INVITE");
      if (invite.acceptedAt) throw new Error("ALREADY_ACCEPTED");

      await prisma.orgMember.create({ data: { orgId: invite.orgId, userId: ctx.user!.id, role: invite.role } });
      await prisma.orgInvitation.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
      return { orgId: invite.orgId };
    }),

  removeMember: adminProcedure
    .input(z.object({ orgId: z.string(), userId: z.string() }))
    .mutation(async ({ input }) => {
      await prisma.orgMember.delete({ where: { orgId_userId: { orgId: input.orgId, userId: input.userId } } });
      return { success: true };
    }),
});