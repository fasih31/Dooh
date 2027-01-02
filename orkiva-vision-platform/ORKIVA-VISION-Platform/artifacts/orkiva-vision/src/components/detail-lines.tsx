import type { ReactNode } from 'react';

/** What a sheet says about one thing: a short grey name and its value on each line, one thin line between them. */
export function Details({ children, testId }: { children: ReactNode; testId?: string }) {
  return <dl className="divide-y divide-border" data-testid={testId}>{children}</dl>;
}

export function Detail({ name, children, testId }: { name: string; children: ReactNode; testId?: string }) {
  return <div className="grid grid-cols-[minmax(84px,30%)_minmax(0,1fr)] gap-4 py-3" data-testid={testId}>
    <dt className="text-[15px] leading-6 text-muted-foreground">{name}</dt>
    <dd className="min-w-0 text-[16px] leading-6 [overflow-wrap:anywhere]">{children}</dd>
  </div>;
}
