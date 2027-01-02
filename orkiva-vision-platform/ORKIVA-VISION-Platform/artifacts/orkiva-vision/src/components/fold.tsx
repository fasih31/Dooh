import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** One line that opens what most people don't need. What is inside is drawn only once it is opened. */
export function Fold({ title, children, testId, startOpen = false, className = '' }: { title: ReactNode; children: ReactNode; testId?: string; startOpen?: boolean; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  return <div className={className} data-testid={testId}>
    <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg text-start text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="min-w-0">{title}</span>
      <ChevronDown size={16} className={`shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
    </button>
    {open && <div id={id} className="pb-2 pt-1">{children}</div>}
  </div>;
}
