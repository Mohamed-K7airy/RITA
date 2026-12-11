import {
  bindAndVerifyText,
  maskUnverifiedInText,
} from "./binderAndVerifier.js";

const checkRecommendationNumbers = (recommendation, registry, locale) => {
  if (!recommendation || typeof recommendation !== "object") {
    return { valid: true, unverified: [] };
  }
  const textBlob = JSON.stringify(recommendation);
  const check = bindAndVerifyText({ text: textBlob, registry, locale });
  return {
    valid: check.totalUnverified === 0,
    unverified: [...check.unverifiedNumbers, ...check.unknownPlaceholders],
  };
};

/**
 * Enforces the bounded unverified-number repair & masking policy (Architecture §4 / Q1):
 * - 0 unverified -> state: 'verified'
 * - >0 unverified -> up to maxRepairs (default 1, hard cap 2) targeted repair calls
 * - Still unverified -> mask every unverified number with [غير موثق] / [unverified], state: 'partial'
 * - If structured primary recommendation has unverified numbers -> block recommendation, state: 'unverified'
 */
export const verifyAndEnforceTrust = async ({
  initialText,
  structuredRecommendation = null,
  registry,
  locale = "en",
  maxRepairs = 1,
  repairFn = null,
}) => {
  const boundedMaxRepairs = Math.min(Math.max(Number(maxRepairs) || 0, 0), 2);

  let currentText = initialText;
  let currentRec = structuredRecommendation;
  let repairAttempts = 0;

  let analysis = bindAndVerifyText({ text: currentText, registry, locale });
  let recCheck = checkRecommendationNumbers(currentRec, registry, locale);

  while (
    (analysis.totalUnverified > 0 || !recCheck.valid) &&
    repairAttempts < boundedMaxRepairs &&
    typeof repairFn === "function"
  ) {
    repairAttempts += 1;
    const rejected = [
      ...new Set([
        ...analysis.unverifiedNumbers,
        ...analysis.unknownPlaceholders,
        ...recCheck.unverified,
      ]),
    ];

    const repaired = await repairFn({
      rejectedNumbers: rejected,
      previousText: currentText,
      attempt: repairAttempts,
    });

    if (typeof repaired === "string") {
      currentText = repaired;
    } else if (repaired && typeof repaired === "object") {
      currentText = repaired.text ?? currentText;
      if (repaired.structuredRecommendation !== undefined) {
        currentRec = repaired.structuredRecommendation;
      }
    }

    analysis = bindAndVerifyText({ text: currentText, registry, locale });
    recCheck = checkRecommendationNumbers(currentRec, registry, locale);
  }

  // Case 1: Completely verified
  if (analysis.totalUnverified === 0 && recCheck.valid) {
    return {
      content: analysis.boundText,
      bindings: analysis.usedBindings,
      recommendation: currentRec,
      missingDataPrompt: false,
      trust: {
        state: "verified",
        verified: analysis.verifiedCount,
        unverified: 0,
        masked: 0,
        repairAttempts,
      },
    };
  }

  // Mask any remaining unverified numbers in prose
  const { maskedText, maskedCount } = maskUnverifiedInText({
    analysis,
    locale,
  });

  // Case 2: Primary structured recommendation itself contains unverified numbers -> block it completely
  if (!recCheck.valid) {
    const blockedMessage =
      locale === "ar"
        ? "تعذّر اعتماد التوصية الأساسية لوجود أرقام غير موثقة. يرجى تزويد البيانات الناقصة أو تشغيل الحساب المالي أولًا."
        : "The primary recommendation was withheld because it contained unverified numbers. Please provide the missing data or run a verified computation first.";

    return {
      content: blockedMessage,
      bindings: [],
      recommendation: null,
      missingDataPrompt: true,
      trust: {
        state: "unverified",
        verified: analysis.verifiedCount,
        unverified: analysis.totalUnverified + recCheck.unverified.length,
        masked: maskedCount,
        repairAttempts,
      },
    };
  }

  // Case 3: Prose had unverified numbers -> masked safely, state: 'partial'
  return {
    content: maskedText,
    bindings: analysis.usedBindings,
    recommendation: currentRec,
    missingDataPrompt: false,
    trust: {
      state: "partial",
      verified: analysis.verifiedCount,
      unverified: analysis.totalUnverified,
      masked: maskedCount,
      repairAttempts,
    },
  };
};

export default verifyAndEnforceTrust;
