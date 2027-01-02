import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { MoreHorizontal } from 'lucide-react';

export type RowMenuItem = { id: string; text: string; danger?: boolean; onPick: () => void; testId?: string };

/** The less used actions of one row, behind a button. Arrow keys move, Esc closes and returns to the button. */
export function RowMenu({ label, items, testId }: { label: string; items: RowMenuItem[]; testId?: string }) {
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const options = () => [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  useEffect(() => {
    if (!open) return undefined;
    options()[0]?.focus();
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const close = () => { setOpen(false); opener.current?.focus(); };
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Tab') { setOpen(false); return; }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    const all = options();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    all[(next + all.length) % all.length]?.focus();
  };
  if (!items.length) return null;
  return <div ref={box} className="relative shrink-0">
    <button ref={opener} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? uid : undefined} aria-label={label} data-testid={testId}
      className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted"
      onClick={() => setOpen(!open)} onKeyDown={(event) => { if (!open && event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); } }}><MoreHorizontal size={18} aria-hidden /></button>
    {open && <div id={uid} role="menu" aria-label={label} onKeyDown={keys} className="absolute end-0 top-full z-20 mt-1 w-max min-w-[200px] max-w-[min(280px,calc(100vw-48px))] rounded-xl border border-border bg-card p-1 shadow-lg">
      {items.map((item) => <button key={item.id} type="button" role="menuitem" tabIndex={-1} data-testid={item.testId}
        className={`flex min-h-[44px] w-full items-center rounded-lg px-3 py-2 text-start text-[14px] hover:bg-muted focus:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${item.danger ? 'text-destructive' : ''}`}
        onClick={() => { close(); item.onPick(); }}>{item.text}</button>)}
    </div>}
  </div>;
}
