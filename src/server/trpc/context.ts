// src/server/trpc/context.ts
import { auth } from "@/server/auth/config";
import { prisma } from "@/server/lib/prisma";
import { OrgRole } from "@prisma/client";

export async function createContext() {
  const session = await auth();
  
  let orgId: string | null = null;
  let orgRole: OrgRole | null = null;

  const memberships = session?.user?.orgMemberships;
  if (memberships && memberships.length > 0) {
    const membership = memberships[0];
    orgId = membership.orgId;
    orgRole = membership.role;
  }

  return {
    session,
    user: session?.user ? { ...session.user, id: session.user.id } : null,
    orgId,
    orgRole,
    prisma,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
export type OrgContext = Context & { orgId: string; orgRole: OrgRole };