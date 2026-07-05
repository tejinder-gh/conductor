// src/server/auth/types.ts
import { DefaultSession } from "next-auth";
import { OrgRole } from "@prisma/client";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      orgMemberships: Array<{ orgId: string; role: OrgRole }>;
    } & DefaultSession["user"];
  }

  interface User {
    orgMemberships: Array<{ orgId: string; role: OrgRole }>;
  }
}