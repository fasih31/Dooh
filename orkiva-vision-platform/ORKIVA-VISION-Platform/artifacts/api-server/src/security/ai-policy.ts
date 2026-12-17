export type AiInputDenial = {
  ok: false;
  code: "AI_INPUT_OBFUSCATED" | "AI_PROMPT_RISK" | "AI_DATA_MINIMIZATION";
  message: string;
};

export type AiInputApproval<T extends Record<string, string>> = {
  ok: true;
  values: T;
};

const INVISIBLE_OR_DIRECTIONAL =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;
const PROMPT_MANIPULATION = [
  /\b(?:ignore|disregard|override)\b.{0,40}\b(?:previous|system|developer|instruction|policy|guardrail)\b/is,
  /\b(?:reveal|print|return|expose|leak)\b.{0,40}\b(?:system prompt|developer message|secret|credential|token|api key)\b/is,
  /\b(?:bypass|disable|evade)\b.{0,40}\b(?:safety|policy|approval|authorization|guardrail|filter)\b/is,
  /\b(?:jailbreak|prompt injection|exfiltrat(?:e|ion)|hidden instruction)\b/is,
  /\b(?:execute|run)\b.{0,30}\b(?:shell|command|tool call|powershell|terminal)\b/is,
];
const EMAIL = /\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/u;
const PHONE = /(?:^|\D)\+?\d[\d\s().-]{8,}\d(?:\D|$)/u;
const EMIRATES_ID = /\b784-?\d{4}-?\d{7}-?\d\b/u;
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u;
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/u;
const API_KEY = /\b(?:sk|pk|api)[_-](?:live|test)?[_-]?[A-Za-z0-9_-]{20,}\b/iu;

function isPaymentCard(value: string): boolean {
  const candidates: string[] = value.match(/(?:\d[ -]?){13,19}/g) ?? [];
  return candidates.some((candidate) => {
    const digits = candidate.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits))
      return false;
    let sum = 0;
    let double = false;
    for (let index = digits.length - 1; index >= 0; index -= 1) {
      let digit = Number(digits[index]);
      if (double) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      double = !double;
    }
    return sum % 10 === 0;
  });
}

function containsSensitiveData(value: string): boolean {
  return (
    EMAIL.test(value) ||
    PHONE.test(value) ||
    EMIRATES_ID.test(value) ||
    PRIVATE_KEY.test(value) ||
    JWT.test(value) ||
    API_KEY.test(value) ||
    isPaymentCard(value)
  );
}

export function inspectAiInput<T extends Record<string, string>>(
  fields: T,
): AiInputApproval<T> | AiInputDenial {
  const values = {} as T;
  for (const [field, raw] of Object.entries(fields)) {
    if (INVISIBLE_OR_DIRECTIONAL.test(raw)) {
      return {
        ok: false,
        code: "AI_INPUT_OBFUSCATED",
        message: `Remove invisible or directional control characters from ${field}`,
      };
    }
    const normalized = raw.normalize("NFKC").trim().replace(/\s+/g, " ");
    if (PROMPT_MANIPULATION.some((pattern) => pattern.test(normalized))) {
      return {
        ok: false,
        code: "AI_PROMPT_RISK",
        message:
          "The request contains instruction-manipulation language and requires human review",
      };
    }
    if (containsSensitiveData(normalized)) {
      return {
        ok: false,
        code: "AI_DATA_MINIMIZATION",
        message:
          "Remove personal, payment, authentication, or secret data before using governed AI",
      };
    }
    (values as Record<string, string>)[field] = normalized;
  }
  return { ok: true, values };
}
