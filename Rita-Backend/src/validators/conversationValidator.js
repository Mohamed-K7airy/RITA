import { z } from "zod";
import { LOCALES } from "../config/taxonomy.js";

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export const conversationIdParamsSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, "Invalid businessId"),
  id: z.string().regex(OBJECT_ID_REGEX, "Invalid conversation id"),
});

export const createConversationSchema = z
  .object({
    title: z.string().trim().max(140).optional(),
    locale: z.enum(LOCALES).optional(),
  })
  .strict();

export const sendMessageSchema = z
  .object({
    content: z.string().trim().min(1, "Message content is required").max(20000),
    clientMessageId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const messageIdParamsSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, "Invalid businessId"),
  id: z.string().regex(OBJECT_ID_REGEX, "Invalid conversation id"),
  messageId: z.string().regex(OBJECT_ID_REGEX, "Invalid message id"),
});

export const editMessageSchema = z
  .object({
    content: z.string().trim().min(1, "Message content is required").max(20000),
  })
  .strict();
