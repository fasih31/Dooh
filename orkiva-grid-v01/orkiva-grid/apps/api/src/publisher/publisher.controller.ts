import { Controller, Get } from '@nestjs/common';

@Controller('publisher')
export class PublisherController {
  @Get('overview')
  overview() {
    return {
      revenueAed: 284310,
      occupancyPct: 71.4,
      liveAssets: 687,
      degradedAssets: 7,
      pendingApprovals: 12,
      forecastAed: 328000,
      aiInsights: [
        '23 assets are priced below comparable inventory by 8–19%.',
        'Dubai Marina evening demand is forecast to rise next weekend.',
        '4 devices show telemetry patterns associated with elevated failure risk.',
      ],
    };
  }
}
