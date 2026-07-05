// src/server/trpc/router.ts
import { initTRPC } from "@trpc/server";
import { Context, OrgContext } from "./context";
import { ZodError } from "zod";
import { OrgRole } from "@prisma/client";

const t = initTRPC.context<Context>().create({
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        zodError: error.cause instanceof ZodError ? error.cause.flatten() : null,
      },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

const isAuthed = t.middleware(({ ctx, next }) => {
  if (!ctx.user) {
    throw new Error("UNAUTHORIZED");
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});

const enforceOrg = t.middleware(({ ctx, next }) => {
  if (!ctx.orgId) {
    throw new Error("FORBIDDEN: No organization context");
  }
  return next({ ctx: ctx as OrgContext });
});

const enforceRole = (...roles: OrgRole[]) =>
  t.middleware(({ ctx, next }) => {
    const orgCtx = ctx as OrgContext;
    if (!orgCtx.orgRole || !roles.includes(orgCtx.orgRole)) {
      throw new Error("FORBIDDEN: Insufficient permissions");
    }
    return next({ ctx: orgCtx });
  });

export const protectedProcedure = t.procedure.use(isAuthed);
export const orgProcedure = protectedProcedure.use(enforceOrg);

export const adminProcedure = orgProcedure.use(enforceRole("ADMIN"));
export const memberProcedure = orgProcedure.use(enforceRole("ADMIN", "MEMBER"));
export const viewerProcedure = orgProcedure.use(enforceRole("ADMIN", "MEMBER", "VIEWER"));