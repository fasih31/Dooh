import { useState } from 'react';
import { CheckCircle2, CircleX, Clock3, Mail, Send } from 'lucide-react';
import { emailStatus, sendTestEmail, type EmailStatus, type EmailTestAnswer } from '@/lib/account-client';
import { when } from '@/lib/market-client';
import { useWorkspace } from '@/lib/workspace-context';
import { Loading, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { Detail, Details } from '@/components/detail-lines';
import { Row, Rows, Sheet, Tile } from '@/components/rows';
import { t, tf } from '@/lib/site-lang';

/**
 * The team's Email card: whether the server has a mail server set, what waits in the
 * outbox, and a test email to the signed-in person's own address. The server never
 * sends the mail user name or password to this page. One row says whether email is on and opens its settings.
 */

const errorText = (problem: unknown) => (problem instanceof Error ? t(problem.message) : t('Something went wrong'));

/** How email is set on the server, or what to add while it is off. */
function MailSettings({ data }: { data: EmailStatus }) {
  if (!data.configured) return <p className="text-[16px] leading-6" data-testid="email-status-off">{t("Add your mail provider's server, port, user name, password and sender address on your hosting page. Until then, no email goes out.")}</p>;
  return <div className="space-y-4" data-testid="email-status-on">
    <Details>
      <Detail name={t('Sends from')}><span dir="ltr" data-no-translate>{data.from}</span></Detail>
      <Detail name={t('Mail server')}><span dir="ltr" data-no-translate>{data.host}</span></Detail>
      <Detail name={t('Port')}><span dir="ltr">{data.port}</span></Detail>
    </Details>
    {(data.port === 465 || data.port === 587) && <p className="text-[15px] leading-6 text-muted-foreground">{t("On Render's free plan, ports 465 and 587 are blocked. If this server runs there, use your mail provider's port 2525.")}</p>}
  </div>;
}

function TestResult({ answer }: { answer: EmailTestAnswer }) {
  if (answer.ok) return <p role="status" className="flex items-start gap-2 text-[15px] leading-6 text-emerald-700 dark:text-emerald-300" data-testid="email-test-ok"><CheckCircle2 size={16} className="mt-1 shrink-0" aria-hidden="true" /><span>{t(answer.message)}</span></p>;
  return <div role="alert" className="space-y-1 rounded-lg bg-destructive/10 p-4 text-[15px] leading-6 text-destructive" data-testid="email-test-failed">
    <b className="block">{t('The test email was not sent.')}</b>
    <span className="block">{t(answer.hint)}</span>
    <span className="block break-words text-[14px] opacity-80">{tf('What the mail server said: {error}', { error: answer.error })}</span>
  </div>;
}

export function EmailSettings({ testId = 'email-settings' }: { testId?: string }) {
  const { session } = useWorkspace();
  const status = useLoad<EmailStatus>(() => emailStatus());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [answer, setAnswer] = useState<EmailTestAnswer | null>(null);
  const [open, setOpen] = useState(false);
  const data = status.data;

  const test = async () => {
    setBusy(true); setProblem(''); setAnswer(null);
    try {
      setAnswer(await sendTestEmail());
      await status.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  return <Section title={t('Email')} hint={data?.lastSentAt ? tf('Last email sent {when}', { when: when(data.lastSentAt) }) : undefined} testId={testId}>
    <Problem text={status.error} onRetry={status.refresh} />
    {!data ? (status.error ? null : <Loading />) : <div className="space-y-4">
      <Rows label={t('Email')}>
        <Row testId="email-row" opens="dialog" onClick={() => setOpen(true)} lead={<Tile kind={{ icon: Mail, color: data.configured ? '#15803d' : '#a14a07' }} />} title={data.configured ? t('Email is on') : t('Email is off')} line={data.configured ? <bdi dir="ltr" data-no-translate>{data.from}</bdi> : t('Add the settings on your server')} />
        <Row lead={<Tile kind={{ icon: Clock3, color: '#475569' }} />} title={t('Waiting to send')} end={<span className={`text-[16px] font-semibold tabular-nums ${data.queued ? 'text-amber-700 dark:text-amber-400' : ''}`}>{data.queued}</span>} />
        <Row lead={<Tile kind={{ icon: Send, color: '#1d4ed8' }} />} title={t('Emails sent')} end={<span className="text-[16px] font-semibold tabular-nums">{data.sent}</span>} />
        <Row lead={<Tile kind={{ icon: CircleX, color: '#b91c1c' }} />} title={t('Emails not sent')} line={data.lastError ? <span data-testid="email-last-problem">{t('Last problem')}: {data.lastError}</span> : undefined} end={<span className={`text-[16px] font-semibold tabular-nums ${data.failed ? 'text-destructive' : ''}`}>{data.failed}</span>} />
      </Rows>
      {data.testAddresses > 0 && <p className="text-[14px] leading-5 text-muted-foreground" data-testid="email-test-addresses">{tf('{n} emails to test addresses were kept back. They are never sent.', { n: data.testAddresses })}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={`${quiet} max-sm:w-full`} disabled={busy || !data.configured} onClick={() => void test()} data-testid="button-email-test">{busy ? t('Sending…') : t('Send me a test email')}</button>
        {session?.email && <span className="min-w-0 break-words text-[14px] text-muted-foreground">{tf('It goes to {email}.', { email: session.email })}</span>}
      </div>
      <Problem text={problem} />
      {answer && <TestResult answer={answer} />}
      {open && <Sheet title={t('Email')} onClose={() => setOpen(false)}><MailSettings data={data} /></Sheet>}
    </div>}
  </Section>;
}
