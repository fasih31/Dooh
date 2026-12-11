import { getWorkspaceRequestHeaders } from './workspace-context';
import { apiUrl } from './api-url';

export type LiveSite = {
  id: string;
  name: string;
  venue: string;
  location: string;
  category: string;
  status: string;
  verified: boolean;
  score: number;
  cpm: number;
  latitude: number;
  longitude: number;
  availableSlots: number;
  nextWindow: string;
  availability: string;
  lastSignalAt: string;
};

export type LiveSitesResponse = {
  generatedAt: string;
  source: string;
  freshness: string;
  provider: { engine: string; style: string; productionBoundary: string };
  sites: LiveSite[];
};

export async function getLiveSites(): Promise<LiveSitesResponse> {
  const response = await fetch(apiUrl('/api/grid/sites/live'), { headers: getWorkspaceRequestHeaders() });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error ?? 'Live inventory is unavailable');
  return body as LiveSitesResponse;
}
