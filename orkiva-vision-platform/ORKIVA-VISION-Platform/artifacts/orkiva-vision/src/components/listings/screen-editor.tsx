import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { audienceWords, countryName, currencyOf, NEARBY, saveListing, views, type Country, type ListingRow, type NearbyTag } from '@/lib/market-client';
import { updatePermit } from '@/lib/governance-client';
import { field, label, Problem, Segmented } from '@/components/app-ui';
import { Fold } from '@/components/fold';
import { mainButton } from '@/components/rows';
import { PinField, type Pin } from '@/components/pin-field';
import { ConnectSteps } from '@/components/connect-steps';
import { canGetPlayerKey, PlayerKeyButton } from '@/components/player-key';
import { PanelTab, PanelTabs, SidePanel, usePanelClose } from '@/components/side-panel';
import { ScreenCalendarPanel } from '@/pages/market-extras';
import { useWorkspace } from '@/lib/workspace-context';
import { placeLine, placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';
import { ArabicNameFields, errorText, ScreenPhotos, type ArabicNamesValue } from '@/components/listings/parts';
import { PermitFileLink, PermitForm, permitNeedsWork, ymd, type PermitDraft } from '@/components/listings/permit';
import { playerState } from '@/components/listings/status';

/**
 * One screen, opened from Your screens: its price, details, photos, closed days and player. The price and the
 * details are saved together with one Save; photos, closed days and the player key take effect at once.
 */

export type EditorTab = 'price' | 'details' | 'photos' | 'calendar' | 'player';
/** A price from Suggested prices ("Use on this screen"): filled in, and kept only when saved. */
export type SuggestedPrice = { by: 'day' | 'views'; price: string };

/** A titled group of fields in the panel. */
function Group({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return <section className="space-y-3" data-testid={testId}><h3 className="text-[17px] font-semibold tracking-[-.015em]">{title}</h3>{children}</section>;
}
const pair = 'grid grid-cols-1 gap-3 sm:grid-cols-2 [&>label]:min-w-0';

export function ScreenEditor({ row, others, tab: first = 'price', suggested, onSaved, onClose }: {
  row: ListingRow; /** The owner's other screens, to copy settings from. */ others: ListingRow[]; tab?: EditorTab; suggested?: SuggestedPrice | null; onSaved: () => void; onClose: () => void;
}) {
  const uid = useId();
  const { session } = useWorkspace();
  const [tab, setTab] = useState<EditorTab>(first);
  // Photos, the calendar and the player are read only once their tab is opened.
  const [seen, setSeen] = useState<EditorTab[]>([first]);
  const show = (next: EditorTab) => { setTab(next); setSeen((now) => (now.includes(next) ? now : [...now, next])); };
  const current = row.listing;
  const [dailyAed, setDaily] = useState(String(current?.dailyAed ?? ''));
  const [priceBy, setPriceBy] = useState<'day' | 'views'>(current?.audience?.cpmAed ? 'views' : 'day');
  const [cpm, setCpm] = useState(current?.audience?.cpmAed != null ? String(current.audience.cpmAed) : '');
  const [dailyViews, setViews] = useState(current?.audience?.dailyViews != null ? String(current.audience.dailyViews) : '');
  const [slots, setSlots] = useState(String(current?.slots ?? 6));
  // The country that checked the screen's permit: a listing can't move to another one.
  const country: Country = row.country ?? current?.country ?? 'AE';
  const money = currencyOf(country);
  const [pin, setPin] = useState<Pin | null>(current?.latitude != null && current.longitude != null ? { latitude: current.latitude, longitude: current.longitude } : null);
  const [arabic, setArabic] = useState<ArabicNamesValue>({ nameAr: row.ownArabic?.nameAr ?? '', areaAr: row.ownArabic?.areaAr ?? '', venueAr: row.ownArabic?.venueAr ?? '' });
  const [permit, setPermit] = useState<PermitDraft | null>(null);
  const [permitChanged, setPermitChanged] = useState(false);
  const [permitRound, setPermitRound] = useState(0);
  const [paused, setPaused] = useState(current?.paused ?? false);
  const [pausedNote, setNote] = useState(current?.pausedNote ?? '');
  const d = current?.details;
  const [details, setDetails] = useState({
    building: d?.building ?? '', street: d?.street ?? '', widthM: d?.widthM != null ? String(d.widthM) : '', heightM: d?.heightM != null ? String(d.heightM) : '',
    resolution: d?.resolution ?? '', orientation: d?.orientation ?? '', openFrom: d?.openHours?.start ?? '', openTo: d?.openHours?.end ?? '', spotSeconds: String(d?.spotSeconds ?? 10),
    powerW: d?.powerW != null ? String(d.powerW) : '',
  });
  const [nearby, setNearby] = useState<NearbyTag[]>(d?.nearby ?? []);
  const [format, setFormat] = useState<'digital' | 'printed'>(d?.format ?? 'digital');
  const printed = format === 'printed';
  const [print, setPrint] = useState({ printAed: String(d?.printAed ?? 0), minDays: String(d?.minDays ?? 7), leadDays: String(d?.leadDays ?? 3), lit: d?.lit ?? false });
  const setDetail = (patch: Partial<typeof details>) => setDetails((now) => ({ ...now, ...patch }));
  // A new screen often matches one already listed: its price, size, hours and kind of board are copied in one pick.
  // The place (address, map pin, what's nearby) and the audience count stay this screen's own.
  const [copiedFrom, setCopiedFrom] = useState('');
  const copyFrom = (id: string) => {
    const from = others.find((o) => o.screenId === id)?.listing;
    if (!from) return;
    const fd = from.details;
    setCopiedFrom(id);
    if (from.audience?.cpmAed != null) { setPriceBy('views'); setCpm(String(from.audience.cpmAed)); } else { setPriceBy('day'); setDaily(String(from.dailyAed)); }
    setSlots(String(from.slots));
    setFormat(fd?.format ?? 'digital');
    setDetails((now) => ({ ...now,
      widthM: fd?.widthM != null ? String(fd.widthM) : now.widthM, heightM: fd?.heightM != null ? String(fd.heightM) : now.heightM,
      resolution: fd?.resolution || now.resolution, orientation: fd?.orientation ?? now.orientation,
      openFrom: fd?.openHours?.start ?? now.openFrom, openTo: fd?.openHours?.end ?? now.openTo, spotSeconds: String(fd?.spotSeconds ?? now.spotSeconds),
      powerW: fd?.powerW != null ? String(fd.powerW) : now.powerW }));
    if (fd?.format === 'printed') setPrint({ printAed: String(fd.printAed ?? 0), minDays: String(fd.minDays ?? 7), leadDays: String(fd.leadDays ?? 3), lit: fd.lit ?? false });
  };
  const copyChoices = !current ? others.filter((o) => o.listing && o.screenId !== row.screenId) : [];
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  // Everything Save sends, as one text: different from the last saved one means there is something to lose.
  const typed = JSON.stringify([dailyAed, priceBy, cpm, dailyViews, slots, pin, arabic, paused, paused ? pausedNote : '', details, nearby, format, print]);
  const [saved, setSaved] = useState(typed);
  const changed = typed !== saved || permitChanged;
  const hasPrice = Boolean(priceBy === 'day' ? dailyAed.trim() : cpm.trim());
  useEffect(() => { if (changed) setMessage(''); }, [changed, typed]);
  useEffect(() => {
    if (!suggested) return;
    setPriceBy(suggested.by); if (suggested.by === 'day') setDaily(suggested.price); else setCpm(suggested.price);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    // A permit already waiting to be checked isn't sent again.
    const sendPermit = row.permitStatus !== 'unchecked' && !row.renewalWaiting && (permitChanged || !current) ? permit : null;
    if (sendPermit && (!sendPermit.permitRef || !sendPermit.permitExpiresOn)) { show('details'); setMessage(''); setProblem(t('Add both the permit number and its last day, or leave the permit empty for now.')); return; }
    const sent = async () => { await updatePermit(row.screenId, sendPermit!); setPermitRound((n) => n + 1); };
    if (!hasPrice) {
      // A permit can go ahead of the price; the screen is listed once it has one.
      if (!sendPermit) { show('price'); return; }
      setBusy(true); setProblem(''); setMessage('');
      try { await sent(); setMessage(t('The permit is sent for checking. Set a price to list this screen.')); onSaved(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
      return;
    }
    const arabicChanged = (['nameAr', 'areaAr', 'venueAr'] as const).some((key) => arabic[key].trim() !== (row.ownArabic?.[key] ?? ''));
    setBusy(true); setProblem(''); setMessage('');
    try {
      await saveListing(row.screenId, {
        ...(priceBy === 'views' ? { cpmAed: Number(cpm.replace(/,/g, '')) } : { dailyAed: Number(dailyAed.replace(/,/g, '')) }),
        dailyViews: dailyViews.trim() ? Number(dailyViews.replace(/,/g, '')) : null, slots: printed ? 1 : Number(slots), paused, pausedNote: paused ? pausedNote : '',
        country, latitude: pin?.latitude ?? null, longitude: pin?.longitude ?? null,
        ...(arabicChanged ? { nameAr: arabic.nameAr.trim(), areaAr: arabic.areaAr.trim(), venueAr: arabic.venueAr.trim() } : {}),
        building: details.building.trim(), street: details.street.trim(),
        widthM: details.widthM.trim() ? Number(details.widthM) : null, heightM: details.heightM.trim() ? Number(details.heightM) : null,
        resolution: details.resolution.trim(), orientation: details.orientation === 'landscape' || details.orientation === 'portrait' ? details.orientation : null,
        nearby, format, powerW: details.powerW.trim() ? Number(details.powerW.replace(/,/g, '')) : null,
        ...(printed
          ? { printAed: Number(print.printAed || 0), minDays: Number(print.minDays || 1), leadDays: Number(print.leadDays || 0), lit: print.lit }
          : { openFrom: details.openFrom, openTo: details.openTo, spotSeconds: Number(details.spotSeconds) }),
      });
      setSaved(typed);
      if (sendPermit) {
        try { await sent(); }
        catch (error) { onSaved(); show('details'); setProblem(tf("The price is saved, but the permit wasn't sent: {reason}", { reason: t(errorText(error)) })); return; }
      }
      const wasPaused = current?.paused ?? false;
      setMessage(paused && !wasPaused ? t('Saved. Brands can\'t book this screen until you open it again. Bookings already made still run.')
        : paused ? t('Saved. The screen is still closed to new bookings.')
        : row.permitStatus === 'valid' && sendPermit ? t('Saved. The new permit is sent for checking.')
        : wasPaused && row.permitStatus === 'valid' ? t('Saved. Brands can book this screen again.')
        : row.permitStatus === 'valid' ? t('Saved.') : sendPermit || row.permitStatus === 'unchecked' ? t("Saved. Brands can book this screen once its permit is accepted.") : t('Saved. Add the permit so brands can book this screen.'));
      onSaved();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  const needsPin = country !== 'AE' && !pin;
  const player = playerState(row);
  const mayGetKey = canGetPlayerKey(session);
  const hasPlayer = d?.format !== 'printed' && (player !== null || mayGetKey);
  const tabs = [
    { id: 'price' as const, text: t('Price'), flag: !current },
    { id: 'details' as const, text: t('Details'), flag: needsPin || (permitNeedsWork(row) && row.permitStatus !== 'unchecked' && !row.renewalWaiting) },
    { id: 'photos' as const, text: t('Photos') },
    { id: 'calendar' as const, text: t('Calendar') },
    ...(hasPlayer ? [{ id: 'player' as const, text: t('Player'), flag: player === 'offline' || player === 'never' }] : []),
  ];

  return <SidePanel testId={`screen-panel-${row.screenId}`} title={placeName(row.name, row.nameAr)} subtitle={placeLine([row.area, row.areaAr], [row.venue, row.venueAr])} onClose={onClose}
    unsaved={changed ? t("You have changes that aren't saved.") : ''}
    top={<PanelTabs id={uid} name={t('Parts of this screen')} value={tab} options={tabs} onChange={show} />}
    footer={tab === 'price' || tab === 'details' || changed ? <div className="space-y-3">
      <Problem text={problem} />
      {message && <p role="status" className="text-[15px] text-emerald-600 dark:text-emerald-400" data-testid="screen-saved">{message}</p>}
      <button type="button" className={mainButton} disabled={busy || (!hasPrice && !permitChanged)} onClick={() => void save()} data-testid={`listing-save-${row.screenId}`}>{busy ? t('Saving…') : current ? t('Save') : t('List this screen')}</button>
    </div> : undefined}>
    <PanelTab id={uid} tab="price" value={tab}>
      {copyChoices.length > 0 && <div data-testid={`copy-from-${row.screenId}`}>
        <label className="block"><span className={label}>{t('Same as another screen? Copy its settings')}</span>
          <select className={field} value={copiedFrom} onChange={(e) => copyFrom(e.target.value)} data-testid={`copy-from-select-${row.screenId}`}>
            <option value="">{t('Choose a screen to copy from')}</option>
            {copyChoices.map((o) => <option key={o.screenId} value={o.screenId}>{placeName(o.name, o.nameAr)}</option>)}
          </select></label>
        {copiedFrom && <p className="mt-1.5 text-[13px] text-muted-foreground" role="status">{t('Copied the price, size, hours and kind of board. Check them, add the address and map pin, then save.')}</p>}
      </div>}
      {suggested && <p className="rounded-lg bg-primary/5 px-4 py-3 text-[15px]" data-testid={`suggested-price-${row.screenId}`}>{t('The suggested price is filled in below. Press Save to use it.')}</p>}
      <div className="space-y-3">
        <Segmented<'day' | 'views'> name={t('Price by')} wide value={priceBy} options={[['day', t('By the day')], ['views', t('By 1000 views')]]} onChange={setPriceBy} testId={`select-price-by-${row.screenId}`} />
        {priceBy === 'day'
          ? <label className="block"><span className={label}>{tf('Price per day ({currency})', { currency: money })}</span><input className={field} inputMode="decimal" value={dailyAed} onChange={(e) => setDaily(e.target.value)} data-testid={`input-daily-${row.screenId}`} /></label>
          : <label className="block"><span className={label}>{tf('Price per 1000 views ({currency})', { currency: money })}</span><input className={field} inputMode="decimal" value={cpm} onChange={(e) => setCpm(e.target.value)} data-testid={`input-cpm-${row.screenId}`} /></label>}
        <p className="text-[14px] text-muted-foreground">{country === 'AE' ? null : <>{country === 'SA' ? tf('Priced in {currency}, 15% VAT.', { currency: money }) : tf('Priced in {currency}, no VAT.', { currency: money })} </>}<SuggestLink href={current ? `/pricing-ai?screen=${encodeURIComponent(row.screenId)}` : '/pricing-ai'} /></p>
      </div>
      {printed && <Group title={t('Printed billboard')} testId={`printed-${row.screenId}`}>
        <div className={pair}>
          <label><span className={label}>{tf('Print and put-up charge ({currency})', { currency: money })}</span><input className={field} inputMode="decimal" value={print.printAed} onChange={(e) => setPrint({ ...print, printAed: e.target.value })} data-testid={`input-print-${row.screenId}`} /></label>
          <label><span className={label}>{t('Shortest booking (days)')}</span><input className={field} inputMode="numeric" value={print.minDays} onChange={(e) => setPrint({ ...print, minDays: e.target.value })} data-testid={`input-min-days-${row.screenId}`} /></label>
          <label><span className={label}>{t('Days to print and put up')}</span><input className={field} inputMode="numeric" value={print.leadDays} onChange={(e) => setPrint({ ...print, leadDays: e.target.value })} data-testid={`input-lead-${row.screenId}`} /></label>
        </div>
        <p className="text-[13px] text-muted-foreground">{t('One brand at a time, all day. The charge is added once per booking. Brands must pay before the print date.')}</p>
      </Group>}
      <div className="border-t border-border pt-4">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] font-medium"><input type="checkbox" className="h-5 w-5 shrink-0" checked={paused} onChange={(e) => setPaused(e.target.checked)} data-testid={`listing-paused-${row.screenId}`} /> {t('Stop taking new bookings')}</label>
        {paused && <input aria-label={t('Why, for example: maintenance until 20 Dec')} className={`${field} mt-2`} placeholder={t('Why, for example: maintenance until 20 Dec')} value={pausedNote} onChange={(e) => setNote(e.target.value)} />}
      </div>
    </PanelTab>

    <PanelTab id={uid} tab="details" value={tab}>
      <Group title={t('Permit')}>
        {permitNeedsWork(row)
          ? <PermitForm key={permitRound} row={row} onDraft={(draft, different) => { setPermit(draft); setPermitChanged(different); }} />
          : <p className="text-[15px] text-muted-foreground">{tf('Permit {ref}, valid until {date}.', { ref: row.permitRef ?? '', date: ymd(row.permitExpiresOn) })}{row.permitFile && <> <PermitFileLink screenId={row.screenId} name={row.permitFile.name} /></>}</p>}
      </Group>
      <Group title={t('Where it is')}>
        <p className="text-[15px]"><span className="text-muted-foreground">{t('Country')}</span> <b className="font-medium" data-testid={`listing-country-${row.screenId}`}>{t(countryName(country))}</b></p>
        <PinField value={pin} onChange={setPin} needed={country !== 'AE'} testId={`pin-${row.screenId}`} />
        <div className={pair}>
          <label><span className={label}>{t('Building or mall')}</span><input className={field} maxLength={120} placeholder={t('e.g. Marina Mall')} value={details.building} onChange={(e) => setDetail({ building: e.target.value })} /></label>
          <label><span className={label}>{t('Street')}</span><input className={field} maxLength={120} placeholder={t('e.g. Sheikh Zayed Road')} value={details.street} onChange={(e) => setDetail({ street: e.target.value })} /></label>
        </div>
        <fieldset data-testid={`nearby-${row.screenId}`}>
          <legend className={label}>{t("What's nearby")}</legend>
          <div className="flex flex-wrap gap-2">{NEARBY.map(([id, words]) => <label key={id} className={`flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-[15px] focus-within:ring-2 focus-within:ring-primary/30 sm:min-h-[36px] sm:py-1 ${nearby.includes(id) ? 'border-accent bg-accent/10 font-medium text-foreground' : 'border-border'}`}>
            <input type="checkbox" className="sr-only" checked={nearby.includes(id)} onChange={() => setNearby((now) => now.includes(id) ? now.filter((x) => x !== id) : [...now, id])} data-testid={`nearby-${row.screenId}-${id}`} />{t(words)}</label>)}</div>
        </fieldset>
      </Group>
      <Group title={t('The board')} testId={`more-${row.screenId}`}>
        <fieldset data-testid={`format-${row.screenId}`}>
          <legend className={label}>{t('What kind of board')}</legend>
          <div className="flex flex-wrap gap-2">
            {([['digital', 'Digital screen', 'Plays ads in turn, with a player'], ['printed', 'Printed billboard', 'One poster at a time, put up by you']] as const).map(([value, title, hint]) =>
              <label key={value} className={`flex min-w-[200px] flex-1 cursor-pointer items-start gap-2 rounded-lg border p-3 text-[15px] focus-within:ring-2 focus-within:ring-primary/30 ${format === value ? 'border-accent bg-accent/10' : 'border-border'}`}>
                <input type="radio" name={`format-${row.screenId}`} className="mt-1" checked={format === value} onChange={() => setFormat(value)} data-testid={`format-${row.screenId}-${value}`} />
                <span><b className="block font-medium">{t(title)}</b><span className="text-[13px] text-muted-foreground">{t(hint)}</span></span>
              </label>)}
          </div>
        </fieldset>
        <div className={pair}>
          <label><span className={label}>{t('Width (metres)')}</span><input className={field} inputMode="decimal" placeholder={t('e.g. 6')} value={details.widthM} onChange={(e) => setDetail({ widthM: e.target.value })} /></label>
          <label><span className={label}>{t('Height (metres)')}</span><input className={field} inputMode="decimal" placeholder={t('e.g. 3')} value={details.heightM} onChange={(e) => setDetail({ heightM: e.target.value })} /></label>
          {!printed && <>
            <label><span className={label}>{t('Resolution (pixels)')}</span><input className={field} maxLength={20} placeholder={t('e.g. 1920x1080')} value={details.resolution} onChange={(e) => setDetail({ resolution: e.target.value })} /></label>
            <label><span className={label}>{t('Shape')}</span><select className={field} value={details.orientation} onChange={(e) => setDetail({ orientation: e.target.value as typeof details.orientation })}><option value="">{t('Work it out from the size')}</option><option value="landscape">{t('Landscape (wide)')}</option><option value="portrait">{t('Portrait (tall)')}</option></select></label>
            <label><span className={label}>{t('On from (local time)')}</span><input className={field} type="time" value={details.openFrom} onChange={(e) => setDetail({ openFrom: e.target.value })} aria-describedby={`${uid}-hours`} /></label>
            <label><span className={label}>{t('Off at')}</span><input className={field} type="time" value={details.openTo} onChange={(e) => setDetail({ openTo: e.target.value })} aria-describedby={`${uid}-hours`} /></label>
            <p id={`${uid}-hours`} className="text-[13px] text-muted-foreground sm:col-span-2">{t('Empty hours mean on all day.')}</p>
            <label><span className={label}>{t('Each ad shows for')}</span><select className={field} value={details.spotSeconds} onChange={(e) => setDetail({ spotSeconds: e.target.value })}>{[5, 10, 15, 20, 30, 60].map((n) => <option key={n} value={n}>{tf('{n} seconds', { n })}</option>)}</select></label>
            <label><span className={label}>{t('Ads at once (slots)')}</span><input className={field} inputMode="numeric" value={slots} onChange={(e) => setSlots(e.target.value)} /></label>
          </>}
          {(!printed || print.lit) && <label><span className={label}>{t('Average power (watts)')}</span><input className={field} inputMode="numeric" placeholder={t('From the meter or spec sheet')} value={details.powerW} onChange={(e) => setDetail({ powerW: e.target.value })} data-testid={`input-power-${row.screenId}`} /></label>}
          {printed && <label className="flex min-h-[44px] cursor-pointer items-center gap-3 self-end text-[15px]"><input type="checkbox" className="h-5 w-5" checked={print.lit} onChange={(e) => setPrint({ ...print, lit: e.target.checked })} /> {t('Lit at night')}</label>}
        </div>
      </Group>
      <div className="divide-y divide-border border-y border-border">
        <Fold title={t('Who passes it')} testId={`passes-${row.screenId}`}>
          <label className="block"><span className={label}>{t('People passing a day (estimate)')}</span><input className={field} inputMode="numeric" placeholder={`${views(row.reach.dailyViews)} (${t(audienceWords[row.reach.source])})`} value={dailyViews} onChange={(e) => setViews(e.target.value)} aria-describedby={`${uid}-views`} data-testid={`input-views-${row.screenId}`} /></label>
          <p id={`${uid}-views`} className="mt-1.5 text-[14px] text-muted-foreground">{row.reach.source === 'counter' ? tf("From your own people counter: {views} a day over {days} days.", { views: views(row.reach.dailyViews), days: row.reach.countedDays ?? '' }) : t('Leave it empty to use our estimate from the type of venue.')}</p>
        </Fold>
        <Fold title={t('In Arabic')} testId={`arabic-fold-${row.screenId}`}><ArabicNameFields value={arabic} onChange={setArabic} area={row.area} testId={`arabic-${row.screenId}`} /></Fold>
      </div>
    </PanelTab>

    <PanelTab id={uid} tab="photos" value={tab}>{seen.includes('photos') && <ScreenPhotos row={row} onSaved={onSaved} />}</PanelTab>
    <PanelTab id={uid} tab="calendar" value={tab}>{seen.includes('calendar') && <ScreenCalendarPanel screenId={row.screenId} canClose={session?.portal === 'publisher'} />}</PanelTab>
    {hasPlayer && <PanelTab id={uid} tab="player" value={tab}>
      {player && <p className={`text-[16px] font-medium ${player === 'online' ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}`}>{player === 'online' ? t('Player connected') : player === 'offline' ? t('Player offline') : t('Player not connected yet')}</p>}
      {/* Not connected: the way to connect it is right here, not on another page. */}
      {player && player !== 'online' ? <ConnectSteps screenId={row.screenId} screenName={placeName(row.name, row.nameAr)} wasOn={player === 'offline'} keys={mayGetKey} /> : mayGetKey && <div className={`space-y-3 ${player ? 'border-t border-border pt-4' : ''}`} data-testid={`player-key-box-${row.screenId}`}>
        <p className="text-[15px] leading-6 text-muted-foreground">{t("Lost the screen's player key? Get a new one. The old key stops working at once.")}</p>
        <PlayerKeyButton screenId={row.screenId} screenName={placeName(row.name, row.nameAr)} />
      </div>}
    </PanelTab>}
  </SidePanel>;
}

/** A link out of the panel: it asks first when something isn't saved. */
function LeaveLink({ href, children }: { href: string; children: ReactNode }) {
  const close = usePanelClose();
  const [, navigate] = useLocation();
  return <Link href={href} className="inline-flex min-h-[44px] items-center font-medium text-accent underline-offset-4 hover:underline sm:min-h-0"
    onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey) return; event.preventDefault(); close(() => navigate(href)); }}>{children}</Link>;
}
const SuggestLink = ({ href }: { href: string }) => <LeaveLink href={href}>{t('Suggest a price')}</LeaveLink>;
