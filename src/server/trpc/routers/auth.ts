// src/server/trpc/routers/auth.ts
import { z } from "zod";
import bcrypt from "bcryptjs";
import { orgProcedure, router } from "../router";
import { prisma } from "@/server/lib/prisma";

export const authRouter = router({
  register: orgProcedure
    .input(z.object({ email: z.string().email(), password: z.string().min(8), name: z.string().optional() }))
    .mutation(async ({ input }) => {
      const existing = await prisma.user.findUnique({ where: { email: input.email } });
      if (existing) throw new Error("EMAIL_ALREADY_EXISTS");

      const passwordHash = await bcrypt.hash(input.password, 12);
      const user = await prisma.user.create({
        data: { email: input.email, name: input.name, passwordHash },
      });

      const org = await prisma.organization.create({
        data: { name: `${input.name || "User"}'s Org`, slug: `${input.email.split("@")[0]}-org` },
      });

      await prisma.orgMember.create({
        data: { orgId: org.id, userId: user.id, role: "ADMIN" },
      });

      return { userId: user.id, orgId: org.id };
    }),

  me: orgProcedure.query(async ({ ctx }) => {
    if (!ctx.user) return null;
    return {
      id: ctx.user.id,
      email: ctx.user.email,
      name: ctx.user.name,
      orgs: ctx.user.orgMemberships?.map((m) => ({ orgId: m.orgId, role: m.role })) || [],
    };
  }),
});