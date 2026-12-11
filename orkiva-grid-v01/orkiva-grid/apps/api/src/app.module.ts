import { Module } from '@nestjs/common';
import { HealthController } from './common/health.controller';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { AiModule } from './ai/ai.module';
import { CampaignsModule } from './campaigns/campaigns.module';
import { PublisherModule } from './publisher/publisher.module';

@Module({
  imports: [MarketplaceModule, AiModule, CampaignsModule, PublisherModule],
  controllers: [HealthController],
})
export class AppModule {}
