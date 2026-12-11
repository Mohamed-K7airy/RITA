import { PERMISSIONS, ROLE_PERMISSIONS } from "../config/permissions.js";

export const ORG_ROLES = Object.freeze({
  OWNER: "owner",
  ADMIN: "admin",
  ANALYST: "analyst",
  VIEWER: "viewer",
});

export const ORG_ROLE_VALUES = Object.freeze(Object.values(ORG_ROLES));
export const INVITABLE_ROLES = Object.freeze([
  ORG_ROLES.ADMIN,
  ORG_ROLES.ANALYST,
  ORG_ROLES.VIEWER,
]);

export const PLATFORM_ROLES = Object.freeze({
  USER: "user",
  REVIEWER: "reviewer",
  PLATFORM_ADMIN: "platform_admin",
});

export const PLATFORM_ROLE_VALUES = Object.freeze(
  Object.values(PLATFORM_ROLES),
);

export const ROLE_LEVEL = Object.freeze({
  [ORG_ROLES.OWNER]: 100,
  [ORG_ROLES.ADMIN]: 70,
  [ORG_ROLES.ANALYST]: 40,
  [ORG_ROLES.VIEWER]: 10,
});

export const getPermissions = (role) => {
  const set = ROLE_PERMISSIONS[role];
  return set ? Array.from(set) : [];
};

export const hasPermission = (role, permission) => {
  const set = ROLE_PERMISSIONS[role];
  return Boolean(set && set.has(permission));
};

export const canManageRole = (actorRole, targetRole) => {
  const actorLevel = ROLE_LEVEL[actorRole];
  const targetLevel = ROLE_LEVEL[targetRole];
  if (actorLevel === undefined || targetLevel === undefined) return false;
  return actorLevel > targetLevel;
};

export { PERMISSIONS };
export default ORG_ROLES;
