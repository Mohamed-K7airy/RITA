import env from "../config/env.js";
import logger from "../utils/logger.js";

// Extensible email service interface. Real delivery (SMTP/Resend/SES) is deferred in MVP (Q7).
const sentEmails = [];

const dispatch = async (envelope) => {
  if (env.EMAIL_ADAPTER === "mock" || env.NODE_ENV === "test") {
    sentEmails.push({ ...envelope, sentAt: new Date() });
    return { delivered: false, mode: "mock" };
  }

  logger.info(
    { template: envelope.template, to: envelope.to },
    "Email delivery deferred (noop adapter)",
  );
  return { delivered: false, mode: "noop" };
};

export const emailService = {
  sendActivationEmail: ({ to, fullName, activationUrl }) =>
    dispatch({
      template: "activation",
      to,
      payload: { fullName, activationUrl },
    }),

  sendPasswordResetEmail: ({ to, fullName, resetUrl }) =>
    dispatch({
      template: "password_reset",
      to,
      payload: { fullName, resetUrl },
    }),

  sendInvitationEmail: ({ to, organizationName, role, inviteUrl }) =>
    dispatch({
      template: "invitation",
      to,
      payload: { organizationName, role, inviteUrl },
    }),

  getSentEmails: () => [...sentEmails],
  clearSentEmails: () => {
    sentEmails.length = 0;
  },
};

export default emailService;
