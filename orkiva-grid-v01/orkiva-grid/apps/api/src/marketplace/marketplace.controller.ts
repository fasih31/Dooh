import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { MarketplaceService } from './marketplace.service';

@Controller('marketplace/assets')
export class MarketplaceController {
  constructor(private readonly service: MarketplaceService) {}

  @Get()
  list(@Query('district') district?: string, @Query('minMatch') minMatch?: string) {
    const normalizedDistrict = district?.trim() || undefined;
    const normalizedMinMatch = this.parseMinMatch(minMatch);
    const items = this.service.list({ district: normalizedDistrict, minMatch: normalizedMinMatch });

    return { items, total: items.length };
  }

  private parseMinMatch(value?: string) {
    if (value === undefined || value === '') return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      throw new BadRequestException('minMatch must be a number between 0 and 100');
    }
    return parsed;
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.service.get(id);
  }
}
