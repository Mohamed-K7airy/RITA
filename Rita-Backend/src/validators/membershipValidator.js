import { z } from "zod";
import { INVITABLE_ROLES } from "../utils/userRoles.js";
import { MEMBERSHIP_STATUSES } from "../config/taxonomy.js";

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid ObjectId format");

export const memberIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const changeMemberRoleSchema = z
  .object({
    role: z.enum(INVITABLE_ROLES),
  })
  .strict();

export const updateMemberStatusSchema = z
  .object({
    status: z.enum(MEMBERSHIP_STATUSES),
  })
  .strict();
