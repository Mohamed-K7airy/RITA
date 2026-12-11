import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  conversationIdParamsSchema,
  createConversationSchema,
  sendMessageSchema,
} from "../validators/conversationValidator.js";
import controller from "../controllers/controllerConversations.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.CONVERSATION_READ), controller.listConversations)
  .post(
    requirePermission(P.CONVERSATION_CREATE),
    validate({ body: createConversationSchema }),
    controller.createConversation,
  );

router
  .route("/:id")
  .get(
    requirePermission(P.CONVERSATION_READ),
    validate({ params: conversationIdParamsSchema }),
    controller.getConversation,
  )
  .delete(
    requirePermission(P.CONVERSATION_DELETE),
    validate({ params: conversationIdParamsSchema }),
    controller.deleteConversation,
  );

router.post(
  "/:id/messages",
  requirePermission(P.CONVERSATION_SEND),
  validate({ params: conversationIdParamsSchema, body: sendMessageSchema }),
  controller.sendMessage,
);

export default router;
