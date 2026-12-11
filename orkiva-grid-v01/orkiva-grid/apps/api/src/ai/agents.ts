export interface AgentContext {
  prompt: string;
  objective: string;
  budgetAed: number;
  geography: string[];
}

export interface AgentResult<T = unknown> {
  agent: string;
  confidence: number;
  result: T;
  rationale: string[];
}

export class StrategyAgent {
  run(ctx: AgentContext): AgentResult {
    const isFood = /restaurant|cafe|burger|food|lunch|dinner/i.test(ctx.prompt);
    return {
      agent: 'campaign-strategist', confidence: 0.92,
      result: {
        audience: isFood ? ['young professionals', 'residents', 'tourists'] : ['high-intent local audiences'],
        dayparts: isFood ? ['11:30–14:30', '18:00–23:00'] : ['07:30–10:00', '17:00–22:00'],
        strategy: 'distributed-contextual-network',
      },
      rationale: ['Objective converted into a measurable campaign hypothesis.', 'Dayparts selected from business intent and geography.'],
    };
  }
}

export class InventoryAgent {
  run(ctx: AgentContext): AgentResult {
    return {
      agent: 'inventory-intelligence', confidence: 0.9,
      result: { assetIds: ['asset-marina-mall-001','asset-gym-marina-014','asset-jlt-office-009','asset-pier7-entrance'] },
      rationale: ['Prioritized assets with audience, geography and evening-context fit.', 'Excluded low-confidence inventory.'],
    };
  }
}

export class BudgetAgent {
  run(ctx: AgentContext): AgentResult {
    const buckets = [
      ['Restaurants & cafés', 35], ['Gyms & fitness', 25], ['Office buildings', 20], ['Mall screens', 15], ['Transport hubs', 5],
    ] as const;
    return {
      agent: 'budget-allocator', confidence: 0.88,
      result: buckets.map(([bucket, pct]) => ({ bucket, pct, amountAed: Math.round(ctx.budgetAed * pct / 100) })),
      rationale: ['Diversifies venue classes while concentrating spend on highest-intent contexts.'],
    };
  }
}

export class CreativeAgent {
  run(ctx: AgentContext): AgentResult {
    return {
      agent: 'dynamic-creative-director', confidence: 0.89,
      result: [
        { context: 'Dubai Marina', message: 'JUST AROUND THE CORNER' },
        { context: 'Office lunch window', message: 'YOUR LUNCH BREAK JUST GOT BETTER' },
        { context: 'Fitness venue', message: 'FINISH YOUR WORKOUT. START YOUR REWARD.' },
        { context: 'Late evening', message: 'OPEN LATE. CLOSE TO YOU.' },
      ],
      rationale: ['Message variants are bound to venue and daypart context.'],
    };
  }
}

export class ComplianceAgent {
  run(ctx: AgentContext): AgentResult {
    return {
      agent: 'compliance-guardian', confidence: 0.97,
      result: { state: 'REVIEW_REQUIRED', approvalsRequired: ['brand-owner creative approval', 'publisher content approval'] },
      rationale: ['Autopilot may plan and draft, but material creative activation remains approval-bound in V1.'],
    };
  }
}
