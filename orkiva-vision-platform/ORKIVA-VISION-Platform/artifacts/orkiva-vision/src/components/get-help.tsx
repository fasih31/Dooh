import { Link } from 'wouter';
import { LifeBuoy } from 'lucide-react';
import { t } from '@/lib/site-lang';
import type { TicketCategory } from '@/lib/market-client';

/**
 * A "Get help" link for a page inside the app. It opens Help with a ticket
 * already about this topic, this page and, when given, this record (a bill,
 * an ad or a screen), so the ORKIVA team sees what the person was looking at.
 */
export function helpHref(topic: TicketCategory, ref?: string, from?: string): string {
  const query = new URLSearchParams({ topic });
  const page = from ?? (typeof window !== 'undefined' ? window.location.pathname : '');
  if (/^\/(?!\/)[\w\-/]*$/.test(page)) query.set('from', page.slice(0, 120));
  if (ref && /^[\w.-]{1,60}$/.test(ref)) query.set('ref', ref);
  return `/help?${query.toString()}`;
}

export function GetHelpLink({ topic, refId, label = 'Get help', className }: { topic: TicketCategory; refId?: string; label?: string; className?: string }) {
  return <Link href={helpHref(topic, refId)} className={className ?? 'inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline'} data-testid={`get-help-${topic}`}>
    <LifeBuoy size={14} aria-hidden /> {t(label)}
  </Link>;
}
