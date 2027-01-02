import { type ReactNode } from 'react';
import { NumberTile } from '@/components/rows';
import { PlayerKeyButton } from '@/components/player-key';
import { t } from '@/lib/site-lang';

/**
 * The steps to connect one screen, shown wherever an owner finds it isn't connected. The address is written out,
 * because it has to be typed on the screen itself, not opened on the phone in the owner's hand.
 */
export function ConnectSteps({ screenId, screenName, wasOn, keys }: { screenId: string; screenName: string; wasOn: boolean; keys: boolean }) {
  const address = `${window.location.host}/screen-player`;
  const steps: ReactNode[] = [
    ...(wasOn ? [t('Check that the screen has power and internet, then reload the player.')] : []),
    <>{t("On the screen's own browser, open this address:")} <a href="/screen-player" target="_blank" rel="noreferrer" dir="ltr" className="inline-block min-h-[44px] content-center font-semibold text-accent [overflow-wrap:anywhere] hover:underline sm:min-h-0">{address}</a></>,
    t("Enter this screen's player key there."),
  ];
  return <div className="space-y-4" data-testid="connect-help">
    <ol className="space-y-3">{steps.map((text, i) => <li key={i} className="flex items-center gap-3 text-[16px] leading-6"><NumberTile n={i + 1} /><span className="min-w-0 flex-1">{text}</span></li>)}</ol>
    {keys && <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-4 text-[15px]"><span className="text-muted-foreground">{t('Lost the key?')}</span><PlayerKeyButton screenId={screenId} screenName={screenName} /></div>}
  </div>;
}
