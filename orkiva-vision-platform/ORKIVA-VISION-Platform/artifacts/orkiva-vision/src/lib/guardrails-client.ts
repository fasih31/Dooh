import { apiUrl } from './api-url';
import { getWorkspaceRequestHeaders } from './workspace-context';

/**
 * Client for the ORKIVA AI guardrails (Safety and guardrails). Four layers,
 * each only ever stricter than the one above: ORKIVA, the Vision team,
 * the organisation's admin, and the person's own switches.
 */

export type Level = 'off' | 'warn' | 'block';
export type Kind = 'protect' | 'permit' | 'level' | 'max' | 'list';
export type LayerName = 'orkiva' | 'product' | 'company' | 'user';
export type EditableLayer = 'product' | 'company';

export type Policy = {
  enabled: boolean; aiAllowed: boolean; externalModels: boolean;
  promptInjection: Level; obfuscation: Level; secrets: Level;
  outputCheck: boolean; logBlocked: boolean; minorsMode: boolean;
  maxInputChars: number; maxOutputChars: number; perMinute: number; perDay: number;
  blockedTopics: string[]; blockedTerms: string[];
  categories: Record<string, Level>;
  pii: Record<string, boolean>;
};

/** A layer's own values: any subset of the policy. */
export type LayerValues = Partial<Omit<Policy, 'categories' | 'pii'>> & { categories?: Record<string, Level>; pii?: Record<string, boolean> };

export type SwitchDefinition = { id: string; label: { en: string; ar: string } };

export type LayerView = {
  layer: 'product' | 'company' | 'user';
  values: LayerValues;
  switches?: Record<string, boolean>;
  parent: Policy;
  parentSources: Record<string, LayerName>;
  effective: Policy;
  sources: Record<string, LayerName>;
  updatedBy: { id: string; name: string } | null;
  updatedAt: string | null;
  fields: { shape: Record<string, Kind>; levels: Level[]; categories: string[]; pii: string[] };
  organizationName?: string;
  switchDefinitions?: SwitchDefinition[];
  access?: { product: boolean; company: boolean; log: boolean };
};

export type BlockedRequest = { id: string; at: string; feature: string | null; direction: 'input' | 'output'; action: 'block' | 'warn'; code: string | null; categories: string[]; organizationId?: string | null };

/** A save that would loosen a setting fixed above: which settings, and which layer fixed each. */
export class GuardrailLooseningError extends Error {
  constructor(message: string, readonly loosened: string[], readonly setBy: Record<string, LayerName>) { super(message); }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...getWorkspaceRequestHeaders() };
  if (init?.method && init.method !== 'GET') headers['idempotency-key'] = crypto.randomUUID();
  const response = await fetch(apiUrl(path), { ...init, headers });
  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (response.status === 422 && body?.['code'] === 'GUARDRAIL_LOOSENING') {
    throw new GuardrailLooseningError(String(body['message'] ?? ''), (body['loosened'] as string[] | undefined) ?? [], (body['setBy'] as Record<string, LayerName> | undefined) ?? {});
  }
  if (!response.ok) throw new Error(typeof body?.['error'] === 'string' ? body['error'] : `Request failed with HTTP ${response.status}`);
  return body as T;
}

export const getGuardrails = (layer: EditableLayer | 'me') => call<LayerView>(`/api/ai/guardrails/${layer}`);
export const saveGuardrails = (layer: EditableLayer, values: LayerValues) => call<LayerView>(`/api/ai/guardrails/${layer}`, { method: 'PUT', body: JSON.stringify({ values }) });
export const saveMySwitches = (switches: Record<string, boolean>) => call<LayerView>('/api/ai/guardrails/me', { method: 'PUT', body: JSON.stringify({ switches }) });
export const getBlockedRequests = () => call<{ entries: BlockedRequest[] }>('/api/ai/guardrails/log');
