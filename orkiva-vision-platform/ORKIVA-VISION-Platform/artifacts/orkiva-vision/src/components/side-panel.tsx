import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { button, quiet } from '@/components/app-ui';
import { t } from '@/lib/site-lang';

/**
 * Something opened from a list: at the side on wide screens, the whole screen on a phone. The list
 * stays where it was underneath, Esc and the phone's Back close it, and focus returns to what opened it.
 */
type Close = (after?: () => void) => void;
const PanelContext = createContext<Close>((after) => after?.());
/** Closes the panel this is in, asking first when something isn't saved. `after` runs once it has closed. */
export const usePanelClose = () => useContext(PanelContext);

export function SidePanel({ title, subtitle, unsaved, onClose, top, footer, children, testId }: {
  title: string; subtitle?: ReactNode;
  /** The question asked before closing. Empty when nothing would be lost. */
  unsaved?: string;
  onClose: () => void;
  /** Tabs, kept in view while the rest scrolls. */
  top?: ReactNode;
  /** The panel's own buttons, kept in view at the bottom. */
  footer?: ReactNode; children: ReactNode; testId: string;
}) {
  const uid = useId();
  // Names this opening in the browser's history. A random one, so a mark left from before a refresh never matches.
  const [step] = useState(() => `${Date.now()}-${Math.random()}`);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const gone = useRef(false);
  const warn = useRef(unsaved); warn.current = unsaved;
  const done = useRef(onClose); done.current = onClose;
  const [asking, setAsking] = useState<{ after?: () => void } | null>(null);

  const finish = (after?: () => void) => {
    gone.current = true;
    done.current();
    if (after) after();
    else if (window.history.state?.panel === step) window.history.back();
  };
  const close: Close = (after) => { if (warn.current) setAsking({ after }); else finish(after); };

  useLayoutEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    const root = document.documentElement;
    const before = root.style.overflow;
    if (!element.open) element.showModal();
    heading.current?.focus({ preventScroll: true });
    root.style.overflow = 'hidden';
    return () => {
      gone.current = true;
      root.style.overflow = before;
      if (element.open) element.close?.();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    // Its own step in the browser's history, so Back closes the panel and not the page.
    const mark = { ...(window.history.state ?? {}), panel: step };
    window.history.pushState(mark, '');
    const back = () => {
      if (gone.current || window.history.state?.panel === step) return;
      if (warn.current) { window.history.pushState(mark, ''); setAsking({}); return; }
      gone.current = true;
      done.current();
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [step]);

  useEffect(() => {
    if (!unsaved) { setAsking(null); return undefined; }
    const leave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [unsaved]);

  return <PanelContext.Provider value={close}>
    <dialog ref={dialog} aria-labelledby={`${uid}-title`} data-testid={testId}
      // A file picker closed without a choice also says "cancel", from inside: only the panel's own counts.
      onCancel={(event) => { if (event.target !== event.currentTarget) return; event.preventDefault(); close(); }}
      // Some browsers close on a second Esc without asking: open it again, so the question is still asked.
      onClose={(event) => { if (event.target !== event.currentTarget || gone.current) return; if (warn.current) event.currentTarget.showModal(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className="my-0 me-0 ms-auto h-dvh max-h-none w-full max-w-none flex-col overflow-hidden bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/45 open:flex sm:max-w-[620px] sm:border-s sm:border-border motion-safe:open:animate-in motion-safe:open:fade-in motion-safe:open:duration-150">
      <header className="shrink-0 border-b border-border px-4 pt-[max(12px,env(safe-area-inset-top))] sm:px-6">
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="min-w-0 pt-2">
            <h2 ref={heading} tabIndex={-1} id={`${uid}-title`} className="break-words text-[17px] font-semibold leading-6 tracking-[-.015em] outline-none">{title}</h2>
            {subtitle && <div className="mt-0.5 break-words text-[14px] text-muted-foreground">{subtitle}</div>}
          </div>
          <button type="button" className="-me-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('Close')} onClick={() => close()} data-testid={`${testId}-close`}><X size={18} aria-hidden /></button>
        </div>
        {top}
      </header>
      {/* Relative, so the unseen boxes behind our own ticks and file buttons scroll with it and never add a second scroll bar. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-6">{children}</div>
      {asking
        ? <div role="alertdialog" aria-labelledby={`${uid}-ask`} className="shrink-0 border-t border-border bg-amber-500/10 px-4 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:px-6" data-testid={`${testId}-unsaved`}>
          <p id={`${uid}-ask`} className="text-[14px] font-medium leading-6">{unsaved}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" autoFocus className={quiet} onClick={() => setAsking(null)} data-testid={`${testId}-keep`}>{t('Keep editing')}</button>
            <button type="button" className={`${button} bg-destructive text-destructive-foreground`} onClick={() => finish(asking.after)} data-testid={`${testId}-discard`}>{t('Close without saving')}</button>
          </div>
        </div>
        : footer && <footer className="shrink-0 border-t border-border px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-6">{footer}</footer>}
    </dialog>
  </PanelContext.Provider>;
}

/** The panel's tabs. Arrow keys move between them; a dot marks one that needs something done. */
export function PanelTabs<T extends string>({ id, name, value, options, onChange }: {
  id: string; name: string; value: T; options: ReadonlyArray<{ id: T; text: string; flag?: boolean }>; onChange: (value: T) => void;
}) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = options.findIndex((option) => option.id === value);
    const rtl = document.documentElement.dir === 'rtl';
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
      : event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? (at + 1) % options.length
      : event.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? (at - 1 + options.length) % options.length : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(options[next]!.id);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return <div role="tablist" aria-label={name} className="-mb-px flex flex-wrap gap-x-1" onKeyDown={move}>
    {options.map((option) => <button key={option.id} type="button" role="tab" id={`${id}-tab-${option.id}`} aria-controls={`${id}-panel-${option.id}`} aria-selected={option.id === value} tabIndex={option.id === value ? 0 : -1}
      onClick={() => onChange(option.id)} data-testid={`panel-tab-${option.id}`}
      className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 px-2 text-[13px] font-medium transition-colors sm:px-3 sm:text-[14px] ${option.id === value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
      {option.text}{option.flag && <span className="h-1.5 w-1.5 rounded-full bg-amber-500"><span className="sr-only">{t('Needs something from you')}</span></span>}
    </button>)}
  </div>;
}

/** What one tab shows. It stays in place while another is open, so nothing typed is lost. */
export function PanelTab({ id, tab, value, children }: { id: string; tab: string; value: string; children: ReactNode }) {
  return <div role="tabpanel" id={`${id}-panel-${tab}`} aria-labelledby={`${id}-tab-${tab}`} hidden={tab !== value} className="space-y-6">{children}</div>;
}
