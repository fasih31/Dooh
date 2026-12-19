import Anthropic from "@anthropic-ai/sdk";
import { logger } from "../lib/logger";
import type { AiTrace } from "./types";
import { checkInput, checkOutput } from "./guardrails";
import { guardContextOf, logGuardrail, policyFor, SYSTEM_CONTEXT, takeAllowance, type GuardContext } from "./guard";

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
 * - Before any call the ORKIVA guardrails run (see guard.ts and guardrails.ts):
 *   the caller's effective policy (ORKIVA, Vision, their organisations, their own
 *   switches), a per-person rate limit, the input check on what the person typed,
 *   and "no outside AI" when a layer turns outside models off. The model's answer
 *   is checked again before it is parsed or used. Anything blocked falls back to
 *   the rules engine without reaching the model.
 */

export const AI_MODEL = process.env["ORKIVA_AI_MODEL"]?.trim() || "claude-opus-5-5";

export function aiConfigured(): boolean {
  if (process.env["ORKIVA_AI_DISABLED"] === "true") return false;
  // Off unless an operator explicitly opts in to an outside model.
  if (process.env["ORKIVA_AI_PROVIDER"]?.trim().toLowerCase() !== "anthropic") return false;
  return Boolean(process.env["ANTHROPIC_API_KEY"]?.trim() || process.env["ANTHROPIC_AUTH_TOKEN"]?.trim());
}

/** The one method the gateway uses, so tests can stand in a fake client. */
type MessagesClient = { beta: { messages: { create: Anthropic["beta"]["messages"]["create"] } } };
let client: MessagesClient | null = null;
function getClient(): MessagesClient {
  if (!client) client = new Anthropic({ timeout: 90_000, maxRetries: 1 });
  return client;
}

/** Tests only: replace the model client (null puts the real one back on next use). */
export function setAiClientForTests(next: MessagesClient | null): void {
  client = next;
}

export type ImageInput = { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string };

/**
 * Who is asking and which parts of the prompt came from a person. Without it the
 * ORKIVA and Vision layers apply and the whole prompt is checked as input.
 */
export type AiGuard = {
  /** The caller's organisation and user, from guardContextOf(session). */
  context?: GuardContext | null;
  /** What the person typed, or a document's text, exactly as it appears in the prompt. */
  userText?: string | readonly string[];
  /** The route already ran guardInput on userText, so an input warning is not logged twice. */
  inputChecked?: boolean;
  /** A few distinctive phrases of the system prompt; an answer repeating one is held back. */
  leakMarkers?: readonly string[];
};

export type JsonRequest = {
  feature: string;
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  images?: ImageInput[];
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  guard?: AiGuard;
};

/** The guard for a signed-in person's request. */
export function guardFor(session: Parameters<typeof guardContextOf>[0], userText?: string | readonly string[], options: Omit<AiGuard, "context" | "userText"> = {}): AiGuard {
  return { context: guardContextOf(session), ...(userText === undefined ? {} : { userText }), ...options };
}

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

/** The opening sentence of a system prompt: an answer that repeats it is leaking the prompt. */
function defaultLeakMarkers(system: string): string[] {
  const first = system.trim().split(/(?<=[.!?])\s/u)[0]?.slice(0, 120) ?? "";
  return first.length >= 30 ? [first] : [];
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
  const guard = request.guard ?? {};
  const context = guard.context ?? SYSTEM_CONTEXT;
  let prompt = request.prompt;
  let policy: Awaited<ReturnType<typeof policyFor>>["policy"];
  try {
    ({ policy } = await policyFor(context));
  } catch (error) {
    // Without a policy nothing goes out: the rules engine answers.
    logger.warn({ event: "ai.guardrail.unavailable", feature: request.feature, reason: error instanceof Error ? error.message : "unknown" }, "Guardrail policy could not be read; using rules");
    return { value: null, trace: rulesTrace(request.feature, "The safety settings could not be read; rules used.") };
  }
  if (!policy.aiAllowed) return { value: null, trace: rulesTrace(request.feature, "AI is switched off by the safety settings; rules used.") };
  if (!policy.externalModels) return { value: null, trace: rulesTrace(request.feature, "The safety settings keep this on ORKIVA's built-in engine, with no outside AI service.") };
  if (!takeAllowance(context, request.feature, policy)) return { value: null, trace: rulesTrace(request.feature, "Too many AI requests for now; rules used.") };
  const typed = guard.userText === undefined ? [request.prompt] : typeof guard.userText === "string" ? [guard.userText] : [...guard.userText];
  for (const piece of typed) {
    if (!piece || !piece.trim()) continue;
    const result = checkInput(piece, policy);
    if (result.action === "block") {
      await logGuardrail(context, request.feature, "input", result, policy);
      return { value: null, trace: rulesTrace(request.feature, "The safety check stopped this request before it reached the model; rules used.") };
    }
    if (result.action === "warn" && !guard.inputChecked) await logGuardrail(context, request.feature, "input", result, policy);
    if (result.action === "redact" && result.text !== piece) prompt = prompt.split(piece).join(result.text);
  }
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  for (const image of request.images ?? []) {
    content.push({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } });
  }
  content.push({ type: "text", text: redactPersonalDetails(prompt) });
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
    const raw = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    // The answer is checked before anything parses, shows or acts on it.
    const checked = checkOutput(raw, policy, { leakMarkers: guard.leakMarkers ?? defaultLeakMarkers(request.system) });
    if (checked.action === "block" || checked.action === "warn") await logGuardrail(context, request.feature, "output", checked, policy);
    if (checked.action === "block") return { value: null, trace: rulesTrace(request.feature, "The model's answer did not pass the safety check; rules used.") };
    const value = JSON.parse(checked.text) as T;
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
