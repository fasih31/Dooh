import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { AiService } from './ai.service';

@Controller('ai')
export class AiController {
  constructor(private readonly service: AiService) {}

  @Post('plans')
  createPlan(@Body() body: { prompt?: string; objective?: string; budgetAed?: number; geography?: string[] }) {
    const prompt = body.prompt?.trim() || 'Promote my business around Dubai Marina';
    if (prompt.length > 2_000) throw new BadRequestException('prompt must be 2,000 characters or fewer');

    const objective = body.objective ?? 'STORE_VISITS';
    const objectives = new Set(['AWARENESS', 'STORE_VISITS', 'APP_INSTALLS', 'LEADS', 'SALES', 'EVENT_REGISTRATIONS']);
    if (!objectives.has(objective)) throw new BadRequestException('objective is not supported');

    const budgetAed = Number(body.budgetAed ?? 20_000);
    if (!Number.isFinite(budgetAed) || budgetAed < 1_000 || budgetAed > 10_000_000) {
      throw new BadRequestException('budgetAed must be between AED 1,000 and AED 10,000,000');
    }

    const geography = (body.geography ?? ['Dubai Marina'])
      .map((value) => value.trim())
      .filter(Boolean);
    if (!geography.length || geography.length > 10 || geography.some((value) => value.length > 120)) {
      throw new BadRequestException('geography must contain 1 to 10 valid places');
    }

    return this.service.createPlan({
      prompt,
      objective,
      budgetAed,
      geography,
    });
  }
}
