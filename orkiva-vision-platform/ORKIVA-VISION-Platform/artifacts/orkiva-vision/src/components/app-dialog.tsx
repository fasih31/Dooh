import { useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialog } from '@/lib/use-dialog';
import { t } from '@/lib/site-lang';

/** A small window over the page with a title and a close button. Leave out onClose where the person has to choose. */
export function AppDialog({ title, line, onClose, children, testId, alert }: { title: ReactNode; line?: ReactNode; onClose?: () => void; children: ReactNode; testId?: string; alert?: boolean }) {
  const uid = useId();
  const panel = useDialog<HTMLDivElement>(true, onClose ?? null);
  return <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/35 p-3 backdrop-blur-[2px] sm:p-4" onClick={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
    <div ref={panel} tabIndex={-1} role={alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={`${uid}-title`} aria-describedby={line ? `${uid}-line` : undefined} data-testid={testId}
      className="max-h-[calc(100dvh-1.5rem)] w-full max-w-[520px] overflow-y-auto rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-xl outline-none sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 pt-1">
          <h2 id={`${uid}-title`} className="break-words text-[20px] font-semibold leading-7 tracking-[-.02em]">{title}</h2>
          {line && <p id={`${uid}-line`} className="mt-1 text-[14px] leading-6 text-muted-foreground">{line}</p>}
        </div>
        {onClose && <button type="button" onClick={onClose} className="-me-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('Close')}><X size={17} aria-hidden /></button>}
      </div>
      {children}
    </div>
  </div>;
}
