import {
  bindAndVerifyText,
  maskUnverifiedInText,
} from "./binderAndVerifier.js";

const HAS_DIGIT_OR_PLACEHOLDER = /[0-9٠-٩۰-۹]|\[\[n:/;
const SENTENCE_BOUNDARY = /([.!?؟\n])/;

/**
 * Streaming gate (Architecture §4 #5):
 * - Sentences without digits or placeholders stream immediately.
 * - Any sentence with digits or [[n:...]] is held until sentence completion,
 *   then bound & verified/masked BEFORE emission so unverified numbers never reach the client.
 */
export const createStreamingTrustGate = ({
  registry,
  locale = "en",
  onEmit,
}) => {
  let buffer = "";

  const emitSafeSegment = (segment) => {
    if (!segment) return;
    if (!HAS_DIGIT_OR_PLACEHOLDER.test(segment)) {
      onEmit(segment);
      return;
    }

    const analysis = bindAndVerifyText({ text: segment, registry, locale });
    if (analysis.totalUnverified === 0) {
      onEmit(analysis.boundText);
    } else {
      const { maskedText } = maskUnverifiedInText({ analysis, locale });
      onEmit(maskedText);
    }
  };

  const push = (chunk) => {
    if (!chunk) return;
    buffer += chunk;

    // If buffer has no digits/placeholders and no partial placeholder opening, flush immediately
    if (
      !HAS_DIGIT_OR_PLACEHOLDER.test(buffer) &&
      !buffer.includes("[")
    ) {
      const toEmit = buffer;
      buffer = "";
      onEmit(toEmit);
      return;
    }

    // Hold numeric/placeholder content until sentence boundary
    let match;
    while ((match = SENTENCE_BOUNDARY.exec(buffer)) !== null) {
      const cut = match.index + match[0].length;
      const sentence = buffer.slice(0, cut);
      buffer = buffer.slice(cut);
      emitSafeSegment(sentence);
    }
  };

  const flush = () => {
    if (buffer.length > 0) {
      const remaining = buffer;
      buffer = "";
      emitSafeSegment(remaining);
    }
  };

  return { push, flush };
};

export default createStreamingTrustGate;
