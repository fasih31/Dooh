import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { demoSignInHref, isSandboxBuild } from '@/lib/demo-link';
import { useWorkspace } from '@/lib/workspace-context';
import { appLang, pathIn, t } from '@/lib/site-lang';

/**
 * The self-serve demo only: one ad passes through four people (the brand, the reviewer, the brand again to
 * pay, and the screen owner), so a visitor can change who they are from any page and follow it to the screen.
 */
const ROLES = [
  { id: 'advertiser', label: 'Advertiser', home: '/app/advertiser' },
  { id: 'agency', label: 'Agency', home: '/app/agency' },
  { id: 'publisher', label: 'Screen owner', home: '/app/publisher' },
  { id: 'compliance', label: 'Government reviewer', home: '/app/regulator' },
  { id: 'admin', label: 'ORKIVA team', home: '/app/admin' },
] as const;
export type DemoRole = (typeof ROLES)[number]['id'];

/** Signs out of this sample person and opens the next one. */
export function useDemoRole() {
  const { logout } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const open = (id: DemoRole) => {
    const role = ROLES.find((item) => item.id === id);
    if (!role || busy) return;
    setBusy(true);
    void logout().finally(() => window.location.assign(pathIn(appLang(), demoSignInHref(role.id, role.home))));
  };
  return { open, busy };
}

export function DemoRoleBar() {
  const { session } = useWorkspace();
  const { open, busy } = useDemoRole();
  if (!isSandboxBuild || !session) return null;
  const now = ROLES.find((role) => role.home === session.homePath)?.id ?? '';
  return <div className="mx-auto mb-6 flex w-full max-w-[1040px] flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/70 px-3 py-2 text-[14px]" data-testid="demo-role-bar">
    <label className="flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1 xl:flex-1 xl:basis-0">
      <span className="text-muted-foreground">{t('Demo. You are the')}</span>
      <select value={now} disabled={busy} onChange={(event) => open(event.target.value as DemoRole)} data-testid="demo-role-select"
        className="min-h-[40px] pointer-coarse:min-h-[44px] rounded-lg border border-border bg-card px-3 text-[14px] font-semibold text-foreground">
        {!now && <option value="">{t(session.role)}</option>}
        {ROLES.map((role) => <option key={role.id} value={role.id}>{t(role.label)}</option>)}
      </select>
      {busy && <Loader2 size={15} className="animate-spin" aria-label={t('Loading')} />}
    </label>
    <span className="text-[13px] text-muted-foreground">{t('Sample data. Nothing real is sent or charged.')}</span>
  </div>;
}

/** The demo's next person for an ad: what happens next, and one button that opens it. */
export function DemoNextStep({ text, role, action }: { text: string; role: DemoRole; action: string }) {
  const { open, busy } = useDemoRole();
  if (!isSandboxBuild) return null;
  return <div className="flex flex-col gap-3 rounded-xl bg-muted/70 p-3 text-[14px] sm:flex-row sm:items-center sm:justify-between" data-testid="demo-next-step">
    <span>{text}</span>
    <button type="button" disabled={busy} onClick={() => open(role)} className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-[14px] font-medium hover:bg-background">
      {busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{action}</button>
  </div>;
}
