import Anthropic from "@anthropic-ai/sdk";
import { logger } from "../lib/logger";
import type { AiTrace } from "./types";

/**
 * The one place ORKIVA talks to a language model.
 *
 * - Models only read and write words. They never set a price, pick a booking,
 *   approve spend or change a screen: callers validate every answer and fall
 *   back to deterministic rules when the model is unavailable or unsure.
 * - Each call returns an AiTrace (feature, model, mode, reason) that the
 *   caller stores with its result, so every AI answer can be audited.
 * - By default nothing is sent anywhere: every feature runs on ORKIVA's
 *   built-in engine, using only the platform's own data and what the person
 *   types. An outside model is used only when an operator opts in with
 *   ORKIVA_AI_PROVIDER=anthropic and an API key.
 */

export const AI_MODEL = process.env["ORKIVA_AI_MODEL"]?.trim() || "claude-opus-5-5";

export function aiConfigured(): boolean {
  if (process.env["ORKIVA_AI_DISABLED"] === "true") return false;
  // Off unless an operator explicitly opts in to an outside model.
  if (process.env["ORKIVA_AI_PROVIDER"]?.trim().toLowerCase() !== "anthropic") return false;
  return Boolean(process.env["ANTHROPIC_API_KEY"]?.trim() || process.env["ANTHROPIC_AUTH_TOKEN"]?.trim());
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) client = new Anthropic({ timeout: 90_000, maxRetries: 1 });
  return client;
}

export type ImageInput = { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string };

export type JsonRequest = {
  feature: string;
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  images?: ImageInput[];
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
};

/**
 * Personal contact details never leave ORKIVA in an AI request (UAE PDPL data
 * minimisation, and the national AI security policy on protecting the data a
 * model sees). Email addresses and phone numbers in a brief are replaced
 * before the request is sent; the model never needs them to plan an ad.
 */
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu;
const PHONE = /(?<![\w.])(?:(?:\+|00)\d[\d\s-]{7,16}\d|0\d{1,2}[\s-]?\d{3}[\s-]?\d{4})(?![\w])/gu;
export function redactPersonalDetails(text: string): string {
  return text.replace(EMAIL, "[email removed]").replace(PHONE, "[phone removed]");
}

export function rulesTrace(feature: string, reason: string, confidence = 70): AiTrace {
  return { feature, mode: "rules", model: null, confidence, reason, generatedAt: new Date().toISOString() };
}

/**
 * Ask the model for one JSON object that matches `schema`. Returns null (with
 * the reason in the trace) on any failure, so callers always have a fallback.
 */
export async function askForJson<T>(request: JsonRequest): Promise<{ value: T | null; trace: AiTrace }> {
  if (!aiConfigured()) return { value: null, trace: rulesTrace(request.feature, "ORKIVA's built-in engine, using only the platform's own data.") };
  const started = Date.now();
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  for (const image of request.images ?? []) {
    content.push({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } });
  }
  content.push({ type: "text", text: redactPersonalDetails(request.prompt) });
  try {
    const response = await getClient().beta.messages.create({
      model: AI_MODEL,
      max_tokens: request.maxTokens ?? 8_000,
      betas: ["server-side-fallback-2026-07-01"],
      // If the main model declines, the API retries on Anthropic's recommended fallback model.
      fallbacks: "default",
      output_config: { effort: request.effort ?? "low", format: { type: "json_schema", schema: request.schema } },
      system: request.system,
      messages: [{ role: "user", content }],
    });
    const durationMs = Date.now() - started;
    logger.info({ event: "ai.call", feature: request.feature, model: response.model, stopReason: response.stop_reason, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens, durationMs }, "AI call finished");
    if (response.stop_reason === "refusal") return { value: null, trace: rulesTrace(request.feature, "The model declined this request; rules used.") };
    if (response.stop_reason === "max_tokens") return { value: null, trace: rulesTrace(request.feature, "The model's answer was cut off; rules used.") };
    const text = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    const value = JSON.parse(text) as T;
    return { value, trace: { feature: request.feature, mode: "claude", model: response.model, confidence: 85, reason: "Read by the model, then checked by ORKIVA rules.", generatedAt: new Date().toISOString() } };
  } catch (error) {
    const reason =
      error instanceof Anthropic.AuthenticationError ? "The AI key was rejected"
      : error instanceof Anthropic.RateLimitError ? "The AI service is busy"
      : error instanceof Anthropic.APIConnectionError ? "The AI service could not be reached"
      : error instanceof Anthropic.APIError ? `The AI service returned an error (${error.status ?? "unknown"})`
      : error instanceof SyntaxError ? "The model's answer was not valid JSON"
      : "The AI call failed";
    logger.warn({ event: "ai.call.failed", feature: request.feature, reason, durationMs: Date.now() - started }, "AI call failed; using rules");
    return { value: null, trace: rulesTrace(request.feature, `${reason}; rules used.`) };
  }
}
