import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  health() {
    return {
      status: 'ok',
      service: 'orkiva-grid-api',
      aiMode: process.env.AI_MODE ?? 'local',
      timestamp: new Date().toISOString(),
    };
  }
}
