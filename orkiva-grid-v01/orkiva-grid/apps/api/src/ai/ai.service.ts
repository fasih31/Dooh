import { Injectable } from '@nestjs/common';
import { BudgetAgent, ComplianceAgent, CreativeAgent, InventoryAgent, StrategyAgent } from './agents';

@Injectable()
export class AiService {
  private readonly strategy = new StrategyAgent();
  private readonly inventory = new InventoryAgent();
  private readonly budget = new BudgetAgent();
  private readonly creative = new CreativeAgent();
  private readonly compliance = new ComplianceAgent();

  createPlan(input: { prompt: string; objective: string; budgetAed: number; geography: string[] }) {
    const strategy = this.strategy.run(input);
    const inventory = this.inventory.run(input);
    const budget = this.budget.run(input);
    const creative = this.creative.run(input);
    const compliance = this.compliance.run(input);
    const confidence = Math.round(((strategy.confidence + inventory.confidence + budget.confidence + creative.confidence + compliance.confidence) / 5) * 100) / 100;

    return {
      id: `plan_${Date.now()}`,
      mode: process.env.AI_MODE ?? 'local',
      summary: `AI-optimized ${input.objective.toLowerCase().replaceAll('_', ' ')} plan for ${input.geography.join(', ')}`,
      confidence,
      recommendedAssetIds: (inventory.result as any).assetIds,
      allocation: budget.result,
      estimatedReach: { min: Math.round(input.budgetAed * 14), max: Math.round(input.budgetAed * 17) },
      estimatedFrequency: 3.2,
      estimatedOutcome: { label: input.objective === 'STORE_VISITS' ? 'store visits' : 'qualified outcomes', min: Math.round(input.budgetAed * 0.14), max: Math.round(input.budgetAed * 0.18) },
      rationale: [...strategy.rationale, ...inventory.rationale, ...budget.rationale],
      creativeDirections: creative.result,
      approvalsRequired: (compliance.result as any).approvalsRequired,
      agentRuns: [strategy, inventory, budget, creative, compliance],
      governance: {
        canAutoBuy: false,
        canAutoPublishCreative: false,
        budgetChangeLimitPct: 10,
        humanApprovalAboveAed: 5000,
      },
    };
  }
}
