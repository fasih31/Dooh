import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { COUNTRIES, countryName, currencyOf, saveListing, type Country } from '@/lib/market-client';
import { registerScreen, type PermitUpload } from '@/lib/governance-client';
import { useReviewRights } from '@/lib/approval-authority';
import { field, label, Problem, quiet } from '@/components/app-ui';
import { Fold } from '@/components/fold';
import { ChoiceGrid, mainButton } from '@/components/rows';
import { placeKind } from '@/lib/kinds';
import { PinField, type Pin } from '@/components/pin-field';
import { PlayElsewhereNote, PlayHereButton } from '@/components/play-here';
import { SidePanel, usePanelClose } from '@/components/side-panel';
import { citiesOf, useCountries } from '@/lib/countries';
import { placeName } from '@/lib/place-names';
import { lh, siteLang, t, tf } from '@/lib/site-lang';
import { ArabicNameFields, emptyArabic, errorText, type ArabicNamesValue } from '@/components/listings/parts';
import { PermitFilePicker } from '@/components/listings/permit';

/**
 * The usual places for a screen, by the names ORKIVA already knows in both languages (place-names-ar.json), so the
 * audience estimate and the Arabic name are right without typing. "Another place" opens a field for the owner's words.
 */
const PLACES = ['Mall', 'Roadside', 'Metro station', 'Airport', 'Office tower', 'Hotel', 'Restaurant', 'Supermarket', 'Hospital', 'University', 'Gym', 'Cinema', 'Kids play area', 'Beach walk'] as const;
const OTHER = 'other';
/** Three short steps instead of one long form. */
const STEPS = ['Where is it?', 'Name and price', 'Permit'] as const;
const LAST_COUNTRY = 'orkiva.add-screen.country';
const lastCountry = () => { try { return window.localStorage.getItem(LAST_COUNTRY); } catch { return null; } };
const keepCountry = (code: string) => { try { window.localStorage.setItem(LAST_COUNTRY, code); } catch { /* Not kept, and nothing else changes. */ } };

/** "Add a screen", in the same panel as an existing one. It ends with the player key, shown once. */
export function AddScreen({ onAdded, onOpen, onAgain, onClose }: { onAdded: () => void; /** Opens the new screen, to set its price or the rest. */ onOpen: (screenId: string) => void; onAgain: () => void; onClose: () => void }) {
  const { mode } = useReviewRights();
  // Only countries that take new screens, and their cities and areas that are on (Admin settings, Countries).
  const places = useCountries();
  const [form, setForm] = useState({ name: '', area: '', venue: '', permitRef: '', permitExpiresOn: '', price: '', country: (places.find((place) => place.code === lastCountry())?.code ?? places[0]?.code ?? 'AE') as Country });
  const [step, setStep] = useState(0);
  // The place is one of the pictures, or typed after "Another place".
  const [otherPlace, setOtherPlace] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  const movedAt = useRef(0);
  const go = (next: number) => { movedAt.current = Date.now(); setProblem(''); setStep(next); window.setTimeout(() => { top.current?.focus(); top.current?.scrollIntoView({ block: 'nearest' }); }, 0); };
  const [pin, setPin] = useState<Pin | null>(null);
  const currency = currencyOf(form.country);
  const areaChoices = citiesOf(form.country).flatMap((c) => [...c.areas.map((a) => (siteLang() === 'ar' ? a.nameAr : a.nameEn)), siteLang() === 'ar' ? c.nameAr : c.nameEn]);
  const [arabic, setArabic] = useState<ArabicNamesValue>(emptyArabic);
  const [file, setFile] = useState<PermitUpload | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [added, setAdded] = useState<{ id: string; name: string; deviceKey: string; priced: boolean; why?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // A quick second press on Next never lands on the step after it.
    if (Date.now() - movedAt.current < 400) return;
    // Enter or the main button goes on to the next step; only the last one adds the screen.
    if (step < STEPS.length - 1) { go(step + 1); return; }
    setBusy(true); setProblem('');
    try {
      const result = await registerScreen({
        name: form.name.trim(), area: form.area.trim(), venue: form.venue.trim() || undefined, country: form.country,
        ...(arabic.nameAr.trim() ? { nameAr: arabic.nameAr.trim() } : {}), ...(arabic.areaAr.trim() ? { areaAr: arabic.areaAr.trim() } : {}), ...(arabic.venueAr.trim() ? { venueAr: arabic.venueAr.trim() } : {}),
        permitRef: form.permitRef.trim() || undefined, permitExpiresOn: form.permitExpiresOn || undefined,
        ...(file ? { permitFile: file } : {}),
      });
      // The screen exists and its key is shown once, so a price that didn't save never hides the key.
      let priced = false; let why: string | undefined;
      if (form.price.trim()) {
        try { await saveListing(result.screen.id, { dailyAed: Number(form.price.replace(/,/g, '')), country: form.country, ...(pin ?? {}) }); priced = true; } catch (error) { why = errorText(error); }
      }
      setAdded({ id: result.screen.id, name: result.screen.name, deviceKey: result.deviceKey, priced, why });
      setForm({ name: '', area: '', venue: '', permitRef: '', permitExpiresOn: '', price: '', country: form.country });
      setPin(null);
      setArabic(emptyArabic());
      setFile(null);
      keepCountry(form.country);
      onAdded();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const filled = Boolean(form.name || form.area || form.price || form.permitRef || form.permitExpiresOn || form.venue || pin || file || arabic.nameAr || arabic.areaAr || arabic.venueAr);

  if (added) return <SidePanel testId="add-screen-panel" title={t('Screen added')} subtitle={added.name} onClose={onClose}
    unsaved={copied ? '' : t("The player key is shown only now. Copy it before you close.")}>
    <div className="space-y-4" data-testid="screen-added">
      {added.why && <Problem text={tf("The price wasn't saved: {reason}", { reason: t(added.why) })} />}
      <div>
        <h3 className="text-[16px] font-semibold">{t('Player key')}</h3>
        <p className="mt-1 text-[15px] text-muted-foreground">{t("The screen's player signs in with this key. It is shown once, so copy it now.")}</p>
      </div>
      <code dir="ltr" className="block select-all break-all rounded-lg bg-muted px-3 py-2 text-[15px]">{added.deviceKey}</code>
      <div className="flex flex-wrap gap-2">
        <PlayHereButton deviceKey={added.deviceKey} testId="screen-added-play-here" />
        <button type="button" className={quiet} onClick={() => { void navigator.clipboard?.writeText(added.deviceKey).then(() => setCopied(true)); }} data-testid="screen-added-copy">{copied ? t('Copied') : t('Copy key')}</button>
      </div>
      <PlayElsewhereNote />
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Next onPick={() => onOpen(added.id)} testId="screen-added-open">{added.priced ? t('Add photos and details') : t('Set its price')}</Next>
        <Next onPick={onAgain}>{t('Add another screen')}</Next>
      </div>
    </div>
  </SidePanel>;

  const chosen = PLACES.find((place) => place === form.venue) ?? null;
  const last = step === STEPS.length - 1;
  return <SidePanel testId="add-screen-panel" title={t('Add a screen')} subtitle={tf('Step {n} of {all}', { n: step + 1, all: STEPS.length })} onClose={onClose} unsaved={filled ? t("This screen isn't added yet.") : ''}
    footer={<div className="flex items-center gap-2">
      {step > 0 && <button type="button" className={`${quiet} !min-h-[50px] shrink-0`} disabled={busy} onClick={() => go(step - 1)} data-testid="add-screen-back">{t('Back')}</button>}
      <button type="submit" form="add-screen" className={`${mainButton} min-w-0 flex-1 sm:flex-none`} disabled={busy} data-testid={last ? 'add-screen-send' : 'add-screen-next'}>{busy ? t('Adding…') : last ? t('Add screen') : t('Next')}</button>
    </div>}>
    <form id="add-screen" className="space-y-6" onSubmit={submit} data-testid="add-screen">
      <div>
        <div aria-hidden className="mb-4 flex gap-1.5">{STEPS.map((name, n) => <span key={name} className={`h-1 flex-1 rounded-full ${n <= step ? 'bg-accent' : 'bg-muted'}`} />)}</div>
        <h3 ref={top} tabIndex={-1} className="text-[20px] font-semibold leading-7 tracking-[-.02em] outline-none">{t(STEPS[step]!)}</h3>
        {last && <p className="mt-1 text-[15px] leading-6 text-muted-foreground">{mode === 'orkiva' ? t('ORKIVA Verification checks it. You can add it later.') : tf('The government reviewer for {country} checks it. You can add it later.', { country: t(countryName(form.country)) })}</p>}
      </div>
      {step === 0 && <>
        {COUNTRIES.length > 1 && <label className="block"><span className={label}>{t('Country')}</span><select className={field} value={form.country} onChange={(e) => set({ country: e.target.value as Country })} data-testid="add-screen-country">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}</select></label>}
        <label className="block"><span className={label}>{t('Area')}</span><input className={field} required minLength={2} list="add-screen-areas" placeholder={t('e.g. Dubai Marina')} value={form.area} onChange={(e) => set({ area: e.target.value })} data-testid="add-screen-area" /><datalist id="add-screen-areas">{[...new Set(areaChoices)].map((name) => <option key={name} value={name} />)}</datalist></label>
        <ChoiceGrid name={t('What kind of place? (optional)')} testId="add-screen-place" chosen={otherPlace ? OTHER : chosen}
          options={[...PLACES.map((place) => ({ id: place as string, text: placeName(place), kind: placeKind(place) })), { id: OTHER, text: t('Another place'), kind: placeKind() }]}
          onPick={(id) => { if (id === OTHER) { setOtherPlace(!otherPlace); set({ venue: '' }); } else { setOtherPlace(false); set({ venue: form.venue === id ? '' : id }); } }} />
        {otherPlace && <label className="block"><span className={label}>{t('Venue (optional)')}</span><input className={field} autoFocus placeholder={t('Mall, roadside, lobby…')} value={form.venue} onChange={(e) => set({ venue: e.target.value })} data-testid="add-screen-venue" /></label>}
      </>}
      {step === 1 && <>
        <label className="block"><span className={label}>{t('Screen name')}</span><input className={field} required minLength={2} placeholder={t('e.g. Marina Walk north')} value={form.name} onChange={(e) => set({ name: e.target.value })} data-testid="add-screen-name" /></label>
        <label className="block"><span className={label}>{tf('Price per day ({currency})', { currency })}</span><input className={field} inputMode="decimal" placeholder={t('e.g. 500')} value={form.price} onChange={(e) => set({ price: e.target.value })} data-testid="add-screen-price" /></label>
        <PinField value={pin} onChange={setPin} needed={form.country !== 'AE'} testId="add-screen-pin" />
        <Fold title={t('Name it in Arabic too')} className="border-t border-border pt-2" testId="add-screen-arabic"><ArabicNameFields value={arabic} onChange={setArabic} area={form.area} testId="add-screen-ar" /></Fold>
      </>}
      {last && <>
        <PermitFilePicker value={file} onChange={setFile} onProblem={setProblem} onRead={(found) => set({ ...(found.permitRef ? { permitRef: found.permitRef } : {}), ...(found.expiresOn ? { permitExpiresOn: found.expiresOn } : {}) })} testId="add-screen-permit-file" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>label]:min-w-0">
          <label><span className={label}>{t('Permit number')}</span><input className={field} value={form.permitRef} onChange={(e) => set({ permitRef: e.target.value })} data-testid="add-screen-permit" /></label>
          <label><span className={label}>{t('Permit expiry')}</span><input className={field} type="date" value={form.permitExpiresOn} onChange={(e) => set({ permitExpiresOn: e.target.value })} data-testid="add-screen-permit-date" /></label>
        </div>
        <p className="text-[14px] text-muted-foreground" data-testid="add-screen-policies">{t('What applies:')} <a href={lh('/legal/publisher-terms')} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 sm:min-h-0">{t('Publisher Terms')}</a></p>
      </>}
      <Problem text={problem} />
    </form>
  </SidePanel>;
}

/** What to do next, asked first when the key isn't copied yet. */
function Next({ onPick, children, testId }: { onPick: () => void; children: ReactNode; testId?: string }) {
  const close = usePanelClose();
  return <button type="button" className={quiet} onClick={() => close(onPick)} data-testid={testId}>{children}</button>;
}
