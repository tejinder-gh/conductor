// src/server/auth/rbac.ts
import { OrgRole } from "@prisma/client";

export const ROLE_HIERARCHY: Record<OrgRole, number> = {
  VIEWER: 0,
  MEMBER: 1,
  ADMIN: 2,
};

export function hasPermission(
  userRole: OrgRole,
  requiredRole: OrgRole
): boolean {
  return ROLE_HIERARCHY[userRole] >= ROLE_HIERARCHY[requiredRole];
}

export function canManageOrg(userRole: OrgRole): boolean {
  return userRole === "ADMIN";
}

export function canManageProject(userRole: OrgRole): boolean {
  return userRole === "ADMIN" || userRole === "MEMBER";
}

export function canCreateTicket(userRole: OrgRole): boolean {
  return userRole === "ADMIN" || userRole === "MEMBER";
}

export function canEditTicket(userRole: OrgRole): boolean {
  return userRole === "ADMIN" || userRole === "MEMBER";
}

export function canDeleteTicket(userRole: OrgRole): boolean {
  return userRole === "ADMIN";
}

export function canManageAgentConfig(userRole: OrgRole): boolean {
  return userRole === "ADMIN";
}

export function canManageApiKeys(userRole: OrgRole): boolean {
  return userRole === "ADMIN";
}

export function canStartPipeline(userRole: OrgRole): boolean {
  return userRole === "ADMIN" || userRole === "MEMBER";
}

export function canViewPipeline(userRole: OrgRole): boolean {
  return userRole === "ADMIN" || userRole === "MEMBER" || userRole === "VIEWER";
}