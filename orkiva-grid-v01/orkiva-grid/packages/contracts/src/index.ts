export type AssetStatus = 'LIVE' | 'DEGRADED' | 'OFFLINE' | 'PENDING';
export type AssetClass = 'DIGITAL_SCREEN' | 'LED_BILLBOARD' | 'KIOSK' | 'MOBILITY' | 'PROJECTION' | 'AR_SURFACE';
export type CampaignObjective = 'AWARENESS' | 'STORE_VISITS' | 'APP_INSTALLS' | 'LEADS' | 'SALES' | 'EVENT_REGISTRATIONS';

export interface AdvertisingAsset {
  id: string;
  passportId: string;
  name: string;
  venue: string;
  district: string;
  city: string;
  country: string;
  latitude: number;
  longitude: number;
  assetClass: AssetClass;
  status: AssetStatus;
  orientation: 'LANDSCAPE' | 'PORTRAIT' | 'SQUARE';
  widthPx: number;
  heightPx: number;
  uptimePct: number;
  aiMatch: number;
  trustScore: number;
  audienceConfidence: number;
  visibilityScore: number;
  priceFromAed: number;
  peakWindow: string;
  tags: string[];
}

export interface CampaignPlanRequest {
  prompt: string;
  objective: CampaignObjective;
  budgetAed: number;
  geography: string[];
  startDate?: string;
  endDate?: string;
}

export interface CampaignPlan {
  id: string;
  summary: string;
  confidence: number;
  recommendedAssetIds: string[];
  allocation: Array<{ bucket: string; pct: number; amountAed: number }>;
  estimatedReach: { min: number; max: number };
  estimatedFrequency: number;
  estimatedOutcome: { label: string; min: number; max: number };
  rationale: string[];
  creativeDirections: Array<{ context: string; message: string }>;
  approvalsRequired: string[];
}
