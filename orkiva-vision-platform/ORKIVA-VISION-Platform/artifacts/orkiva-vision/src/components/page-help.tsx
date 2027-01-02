import { GetHelpLink } from '@/components/get-help';
import type { TicketCategory } from '@/lib/market-client';

/** "Get help" beside a page's title (Page's `actions`): quiet words, never another button. */
export function PageHelp({ topic }: { topic: TicketCategory }) {
  return <GetHelpLink topic={topic} className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-[14px] font-medium text-muted-foreground hover:text-foreground sm:min-h-[38px]" />;
}
