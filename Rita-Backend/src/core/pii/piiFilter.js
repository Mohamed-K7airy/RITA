const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const IBAN_REGEX = /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g;
const CARD_REGEX = /\b(?:\d[ -]*?){13,19}\b/g;
// Egyptian 14-digit National ID or international / MENA mobile numbers
const PHONE_REGEX =
  /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,4}(?:[\s.-]?\d{2,4})?\b/g;

const escapeRegex = (str) =>
  String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const looksLikePhone = (match) => {
  const digits = match.replace(/\D/g, "");
  // Require at least 9 digits so regular monetary figures or dates are not falsely redacted
  if (digits.length < 9 || digits.length > 15) return false;
  // Exclude ISO dates like 2026-06-10
  if (/^\d{4}-\d{2}-\d{2}$/.test(match.trim())) return false;
  return true;
};

/**
 * Pure PII redaction filter applied before any text leaves Node.js for an LLM provider.
 */
export const filterPii = (text, { knownNames = [] } = {}) => {
  if (typeof text !== "string" || text.length === 0) {
    return { sanitizedText: text ?? "", piiDetected: false, redactions: [] };
  }

  let sanitized = text;
  const counts = new Map();

  const bump = (type) => counts.set(type, (counts.get(type) || 0) + 1);

  sanitized = sanitized.replace(EMAIL_REGEX, () => {
    bump("email");
    return "[REDACTED_EMAIL]";
  });

  sanitized = sanitized.replace(IBAN_REGEX, () => {
    bump("iban");
    return "[REDACTED_IBAN]";
  });

  sanitized = sanitized.replace(CARD_REGEX, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19) {
      bump("card_or_id");
      return "[REDACTED_ID]";
    }
    return match;
  });

  sanitized = sanitized.replace(PHONE_REGEX, (match) => {
    if (looksLikePhone(match)) {
      bump("phone");
      return "[REDACTED_PHONE]";
    }
    return match;
  });

  for (const name of knownNames) {
    const trimmed = String(name || "").trim();
    if (trimmed.length < 3) continue;
    const rx = new RegExp(escapeRegex(trimmed), "gi");
    sanitized = sanitized.replace(rx, () => {
      bump("name");
      return "[REDACTED_NAME]";
    });
  }

  const redactions = Array.from(counts.entries()).map(([type, count]) => ({
    type,
    count,
  }));

  return {
    sanitizedText: sanitized,
    piiDetected: redactions.length > 0,
    redactions,
  };
};

export default filterPii;
