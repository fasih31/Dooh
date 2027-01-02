import { useState } from 'react';
import { CheckCircle2, Mail, TriangleAlert } from 'lucide-react';
import { emailStatus, sendTestEmail, type EmailStatus, type EmailTestAnswer } from '@/lib/account-client';
import { when } from '@/lib/market-client';
import { useWorkspace } from '@/lib/workspace-context';
import { card, Loading, primary, Problem, Stat, useLoad } from '@/components/app-ui';
import { t, tf } from '@/lib/site-lang';

/**
 * The team's Email card: whether the server has a mail server set, what waits in the
 * outbox, and a test email to the signed-in person's own address. The server never
 * sends the mail user name or password to this page.
 */

const errorText = (problem: unknown) => (problem instanceof Error ? t(problem.message) : t('Something went wrong'));

function StatusLine({ data }: { data: EmailStatus }) {
  if (!data.configured) {
    return <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[14px] leading-6 text-amber-800 dark:text-amber-200" data-testid="email-status-off">
      <TriangleAlert size={16} className="mt-1 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <b className="block">{t('Email is off: add the settings on your server')}</b>
        <span>{t('Add your mail provider\'s server, port, user name, password and sender address on your hosting page. Until then, no email goes out. Codes and links are dropped after 1 hour, other emails after 7 days.')}</span>
      </div>
    </div>;
  }
  return <div className="space-y-2" data-testid="email-status-on">
    <div className="flex items-center gap-2 text-[15px] font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={16} aria-hidden="true" /> {t('Email is on')}</div>
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[13px] min-[480px]:grid-cols-3">
      <div className="min-w-0"><dt className="text-muted-foreground">{t('Mail server')}</dt><dd className="break-all font-semibold" dir="ltr" data-no-translate>{data.host}</dd></div>
      <div className="min-w-0"><dt className="text-muted-foreground">{t('Port')}</dt><dd className="font-semibold tabular-nums" dir="ltr">{data.port}</dd></div>
      <div className="min-w-0"><dt className="text-muted-foreground">{t('Sends from')}</dt><dd className="break-all font-semibold" dir="ltr" data-no-translate>{data.from}</dd></div>
    </dl>
    {(data.port === 465 || data.port === 587) && <p className="text-[13px] leading-5 text-muted-foreground">{t("On Render's free plan, ports 465 and 587 are blocked. If this server runs there, use your mail provider's port 2525.")}</p>}
  </div>;
}

function TestResult({ answer }: { answer: EmailTestAnswer }) {
  if (answer.ok) return <p role="status" className="flex items-start gap-2 text-[14px] leading-6 text-emerald-700 dark:text-emerald-300" data-testid="email-test-ok"><CheckCircle2 size={16} className="mt-1 shrink-0" aria-hidden="true" /><span>{t(answer.message)}</span></p>;
  return <div role="alert" className="space-y-1 rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-[14px] leading-6 text-destructive" data-testid="email-test-failed">
    <b className="block">{t('The test email was not sent.')}</b>
    <span className="block">{t(answer.hint)}</span>
    <span className="block break-words text-[13px] opacity-80">{tf('What the mail server said: {error}', { error: answer.error })}</span>
  </div>;
}

export function EmailSettings({ testId = 'email-settings' }: { testId?: string }) {
  const { session } = useWorkspace();
  const status = useLoad<EmailStatus>(() => emailStatus());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [answer, setAnswer] = useState<EmailTestAnswer | null>(null);
  const data = status.data;

  const test = async () => {
    setBusy(true); setProblem(''); setAnswer(null);
    try {
      setAnswer(await sendTestEmail());
      await status.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  return <section className={`${card} space-y-4`} data-testid={testId} aria-labelledby={`${testId}-title`}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 id={`${testId}-title`} className="flex items-center gap-2 text-[17px] font-semibold tracking-[-.02em]"><Mail size={16} className="text-accent" aria-hidden="true" /> {t('Email')}</h2>
      {data?.lastSentAt && <span className="text-[12px] text-muted-foreground">{tf('Last email sent {when}', { when: when(data.lastSentAt) })}</span>}
    </div>
    <Problem text={status.error} onRetry={status.refresh} />
    {!data ? (status.error ? null : <Loading />) : <>
      <StatusLine data={data} />
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-3">
        <Stat name={t('Waiting to send')} value={data.queued} tone={data.queued ? 'warn' : undefined} />
        <Stat name={t('Emails sent')} value={data.sent} tone={data.sent ? 'good' : undefined} />
        <Stat name={t('Emails not sent')} value={data.failed} tone={data.failed ? 'bad' : undefined} />
      </div>
      {data.testAddresses > 0 && <p className="text-[13px] leading-5 text-muted-foreground" data-testid="email-test-addresses">{tf('{n} emails to test addresses were kept back. They are never sent.', { n: data.testAddresses })}</p>}
      {data.lastError && <div className="rounded-lg bg-muted/40 p-3 text-[13px] leading-5" data-testid="email-last-problem">
        <b className="block">{t('Last problem')}</b>
        <span className="break-words text-muted-foreground">{data.lastError}</span>
      </div>}
      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={primary} disabled={busy || !data.configured} onClick={() => void test()} data-testid="button-email-test">
            {busy ? t('Sending…') : t('Send me a test email')}
          </button>
          {session?.email && <span className="min-w-0 text-[13px] text-muted-foreground">{tf('It goes to {email}, the address you signed in with.', { email: session.email })}</span>}
        </div>
        <Problem text={problem} />
        {answer && <TestResult answer={answer} />}
      </div>
    </>}
  </section>;
}
