import { Controller, Get, Param } from '@nestjs/common';

@Controller('campaigns')
export class CampaignsController {
  @Get(':id')
  get(@Param('id') id: string) {
    return {
      id,
      name: 'Marina Burger Launch',
      status: 'LIVE',
      objective: 'STORE_VISITS',
      budgetAed: 20000,
      spentAed: 12480,
      kpis: { impressions: 812540, reach: 278120, frequency: 2.9, estimatedStoreVisits: 3245 },
      performance: [
        { day: '14 May', impressions: 420, outcomes: 90 }, { day: '15 May', impressions: 510, outcomes: 105 },
        { day: '16 May', impressions: 470, outcomes: 98 }, { day: '17 May', impressions: 620, outcomes: 140 },
        { day: '18 May', impressions: 560, outcomes: 132 }, { day: '19 May', impressions: 690, outcomes: 170 },
      ],
      autopilot: { mode: 'ASSISTED', lastAction: 'Shifted 6% from low-performing mall inventory into café inventory', approvalState: 'APPROVED' },
    };
  }
}
