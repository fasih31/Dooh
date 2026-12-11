import { Injectable, NotFoundException } from '@nestjs/common';
import { ASSETS } from './seed';

@Injectable()
export class MarketplaceService {
  list(query?: { district?: string; objective?: string; minMatch?: number }) {
    return ASSETS.filter((asset) => {
      if (query?.district && !asset.district.toLowerCase().includes(query.district.toLowerCase())) return false;
      if (query?.minMatch !== undefined && asset.aiMatch < query.minMatch) return false;
      return true;
    });
  }

  get(id: string) {
    const asset = ASSETS.find((item) => item.id === id || item.passportId === id);
    if (!asset) throw new NotFoundException('Advertising asset not found');
    return {
      ...asset,
      audience: [
        { segment: '18–35', share: 72 },
        { segment: '35–50', share: 20 },
        { segment: '50+', share: 8 },
      ],
      evidence: {
        playback: { state: 'VERIFIED', confidence: 0.998 },
        screenHealth: { state: 'VERIFIED', confidence: 0.992 },
        estimatedExposure: { state: 'MODELED', confidence: 0.87 },
      },
      aiExplanation: [
        'Strong overlap with the current target audience.',
        'High verified uptime and visibility score.',
        'Peak exposure aligns with evening conversion windows.',
      ],
    };
  }
}
