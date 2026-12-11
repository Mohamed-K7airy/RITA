import { z } from "zod";
import { INVITABLE_ROLES } from "../utils/userRoles.js";

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid ObjectId format");

export const invitationIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const createInvitationSchema = z
  .object({
    email: z.string().trim().email("Valid email is required").max(254),
    role: z.enum(INVITABLE_ROLES),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(32, "Valid invitation token is required").max(256),
  })
  .strict();
