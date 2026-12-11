import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, Copy, KeyRound, Loader2, MapPin, Monitor, Plus, ShieldCheck, Store, X } from "lucide-react";
import {
  getGetScreenAvailabilityQueryKey,
  getListVenuesQueryKey,
  useAddVenueScreen,
  useCreateVenue,
  useGetScreenAvailability,
  useIssuePlayerToken,
  useListVenues,
  useReviewVenue,
  useSetScreenListing,
  useUpdateScreenAvailability,
  type Venue,
  type VenueInputVenueType,
  type VenueScreen,
} from "@workspace/api-client-react";
import { Button, Card, EMPTY_JSON, Label, Notice, PageHeader, StatusPill, cn } from "@/components/growth-ui";
import { errorText, formatAed, formatNumber, formatWeek, useLanguage, useTr } from "@/lib/i18n";

const VENUE_TYPES: Array<{ id: VenueInputVenueType; en: string; ar: string }> = [
  { id: "gym", en: "Gym", ar: "نادي رياضي" },
  { id: "cafe", en: "Café", ar: "مقهى" },
  { id: "clinic", en: "Clinic", ar: "عيادة" },
  { id: "coworking", en: "Coworking space", ar: "مساحة عمل مشتركة" },
  { id: "salon", en: "Salon", ar: "صالون" },
  { id: "restaurant", en: "Restaurant", ar: "مطعم" },
  { id: "retail", en: "Shop", ar: "متجر" },
  { id: "hotel", en: "Hotel", ar: "فندق" },
  { id: "other", en: "Other", ar: "أخرى" },
];

export function LocalVenues() {
  const tr = useTr();
  const venues = useListVenues();
  const [showSignUp, setShowSignUp] = useState(false);
  const list = venues.data?.venues ?? [];
  const canReview = venues.data?.canReview ?? false;
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow={tr("Local venues / screens you own", "الأماكن المحلية / شاشاتك")}
        title={canReview ? tr("Review local venues", "مراجعة الأماكن المحلية") : tr("Earn from the screens in your venue", "اربح من الشاشات في مكانك")}
        intro={canReview
          ? tr("Approve gyms, cafés, clinics and coworking spaces before their screens go on sale.", "وافق على النوادي والمقاهي والعيادات ومساحات العمل قبل عرض شاشاتها للبيع.")
          : tr("Sign up your venue, describe each screen, connect its player and choose the weeks you want to sell. Buyers pay in AED and every play is proven with a signed receipt.", "سجّل مكانك، وصِف كل شاشة، واربط المشغل، واختر الأسابيع التي تريد بيعها. يدفع المعلنون بالدرهم ويُوثَّق كل عرض بإيصال موقّع.")}
        aside={!canReview && <Button onClick={() => setShowSignUp((open) => !open)} testId="button-venue-signup"><Plus size={14} />{tr("Sign up a venue", "سجّل مكانًا")}</Button>}
      />
      {showSignUp && <VenueSignUp onDone={() => setShowSignUp(false)} />}
      {venues.isLoading && <div className="flex items-center gap-2 text-[12px] text-muted-foreground"><Loader2 className="animate-spin" size={14} />{tr("Loading venues", "جارٍ تحميل الأماكن")}</div>}
      {venues.error && <Notice tone="error">{errorText(venues.error, tr("Venues could not be loaded", "تعذر تحميل الأماكن"))}</Notice>}
      {!venues.isLoading && list.length === 0 && !venues.error && (
        <Card><div className="text-[13px] text-muted-foreground">{tr("No venues yet. Sign up your first venue to start listing screens.", "لا توجد أماكن بعد. سجّل مكانك الأول لبدء عرض الشاشات.")}</div></Card>
      )}
      <div className="space-y-5">
        {list.map((venue) => <VenueCard key={venue.id} venue={venue} canReview={canReview} />)}
      </div>
    </div>
  );
}

function VenueSignUp({ onDone }: { onDone: () => void }) {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const create = useCreateVenue();
  const [form, setForm] = useState({ name: "", nameAr: "", venueType: "cafe" as VenueInputVenueType, area: "", address: "", contactName: "", contactPhone: "", weeklyVisitors: "500", preferredLanguage: language });
  const [error, setError] = useState("");
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await create.mutateAsync({ data: { ...form, nameAr: form.nameAr || undefined, weeklyVisitors: Number(form.weeklyVisitors.replace(/\D/g, "")) || 0 } });
      await queryClient.invalidateQueries({ queryKey: getListVenuesQueryKey() });
      onDone();
    } catch (failure) {
      setError(errorText(failure, tr("The venue could not be saved", "تعذر حفظ المكان")));
    }
  }
  return (
    <Card className="mb-6">
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2" data-testid="form-venue-signup">
        <div><Label htmlFor="venue-name">{tr("Venue name", "اسم المكان")}</Label><input id="venue-name" className="field" value={form.name} onChange={set("name")} required minLength={2} /></div>
        <div><Label htmlFor="venue-name-ar">{tr("Name in Arabic (optional)", "الاسم بالعربية (اختياري)")}</Label><input id="venue-name-ar" dir="rtl" lang="ar" className="field" value={form.nameAr} onChange={set("nameAr")} /></div>
        <div><Label htmlFor="venue-type">{tr("Type of venue", "نوع المكان")}</Label><select id="venue-type" className="field" value={form.venueType} onChange={set("venueType")}>{VENUE_TYPES.map((type) => <option key={type.id} value={type.id}>{tr(type.en, type.ar)}</option>)}</select></div>
        <div><Label htmlFor="venue-area">{tr("Area", "المنطقة")}</Label><input id="venue-area" className="field" value={form.area} onChange={set("area")} placeholder="Dubai Marina" required minLength={2} /></div>
        <div className="md:col-span-2"><Label htmlFor="venue-address">{tr("Address", "العنوان")}</Label><input id="venue-address" className="field" value={form.address} onChange={set("address")} required minLength={4} /></div>
        <div><Label htmlFor="venue-contact">{tr("Contact person", "الشخص المسؤول")}</Label><input id="venue-contact" className="field" value={form.contactName} onChange={set("contactName")} required minLength={2} /></div>
        <div><Label htmlFor="venue-phone">{tr("Mobile number", "رقم الجوال")}</Label><input id="venue-phone" className="field" dir="ltr" inputMode="tel" value={form.contactPhone} onChange={set("contactPhone")} placeholder="050 123 4567" required /></div>
        <div><Label htmlFor="venue-visitors">{tr("Visitors per week", "عدد الزوار أسبوعيًا")}</Label><input id="venue-visitors" className="field" inputMode="numeric" value={form.weeklyVisitors} onChange={set("weeklyVisitors")} /></div>
        <div><Label htmlFor="venue-language">{tr("Preferred language", "اللغة المفضلة")}</Label><select id="venue-language" className="field" value={form.preferredLanguage} onChange={set("preferredLanguage")}><option value="en">English</option><option value="ar">العربية</option></select></div>
        {error && <div className="md:col-span-2"><Notice tone="error">{error}</Notice></div>}
        <div className="flex gap-2 md:col-span-2"><Button type="submit" disabled={create.isPending} testId="button-venue-submit">{create.isPending ? <Loader2 className="animate-spin" size={14} /> : <Check size={14} />}{tr("Submit for review", "أرسل للمراجعة")}</Button><Button variant="secondary" onClick={onDone}>{tr("Cancel", "إلغاء")}</Button></div>
        <p className="text-[11px] text-muted-foreground md:col-span-2">{tr("ORKIVA checks each venue before its screens can be sold. You can add screens while you wait.", "تراجع أوركيفا كل مكان قبل بيع شاشاته. يمكنك إضافة الشاشات أثناء الانتظار.")}</p>
      </form>
    </Card>
  );
}

function VenueCard({ venue, canReview }: { venue: Venue; canReview: boolean }) {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const review = useReviewVenue();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const type = VENUE_TYPES.find((item) => item.id === venue.venueType);
  async function decide(decision: "approve" | "reject") {
    setError("");
    try {
      await review.mutateAsync({ id: venue.id, data: { decision, note: note || undefined } });
      await queryClient.invalidateQueries({ queryKey: getListVenuesQueryKey() });
    } catch (failure) {
      setError(errorText(failure, tr("The review could not be saved", "تعذر حفظ المراجعة")));
    }
  }
  return (
    <Card>
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
        <div className="flex gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-primary"><Store size={18} /></div>
          <div>
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-[16px] font-extrabold">{language === "ar" && venue.nameAr ? venue.nameAr : venue.name}</h2><StatusPill status={venue.status} label={venue.status === "pending_review" ? tr("waiting for review", "بانتظار المراجعة") : venue.status === "approved" ? tr("approved", "معتمد") : tr("not approved", "غير معتمد")} /></div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-muted-foreground"><span>{type ? tr(type.en, type.ar) : venue.venueType}</span><span className="inline-flex items-center gap-1"><MapPin size={11} />{venue.area}</span><span>{tr(`${formatNumber(venue.weeklyVisitors)} visitors a week`, `${formatNumber(venue.weeklyVisitors, "ar")} زائر أسبوعيًا`)}</span><span dir="ltr">{venue.contactPhoneMasked}</span></div>
            {venue.reviewNote && <div className="mt-2 text-[11px] text-muted-foreground">{tr("Review note", "ملاحظة المراجعة")}: {venue.reviewNote}</div>}
          </div>
        </div>
        {!canReview && venue.status !== "rejected" && <Button variant="secondary" onClick={() => setAdding((open) => !open)} testId={`button-add-screen-${venue.id}`}><Plus size={14} />{tr("Add a screen", "أضف شاشة")}</Button>}
      </div>
      {canReview && venue.status === "pending_review" && (
        <div className="mt-4 flex flex-col gap-2 rounded-lg border border-border p-3 md:flex-row md:items-end">
          <div className="flex-1"><Label htmlFor={`note-${venue.id}`}>{tr("Note to the venue (needed to reject)", "ملاحظة للمكان (مطلوبة للرفض)")}</Label><input id={`note-${venue.id}`} className="field" value={note} onChange={(event) => setNote(event.target.value)} /></div>
          <Button onClick={() => decide("approve")} disabled={review.isPending} testId={`button-approve-venue-${venue.id}`}><Check size={14} />{tr("Approve", "اعتماد")}</Button>
          <Button variant="danger" onClick={() => decide("reject")} disabled={review.isPending}><X size={14} />{tr("Reject", "رفض")}</Button>
        </div>
      )}
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      {adding && <ScreenForm venueId={venue.id} onDone={() => setAdding(false)} />}
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {venue.screens.map((screen) => <ScreenCard key={screen.id} screen={screen} canManage />)}
      </div>
    </Card>
  );
}

function ScreenForm({ venueId, onDone }: { venueId: string; onDone: () => void }) {
  const tr = useTr();
  const queryClient = useQueryClient();
  const add = useAddVenueScreen();
  const [form, setForm] = useState({ name: "", placement: "", orientation: "landscape", resolution: "1920x1080", sizeInches: "43", dailyImpressions: "300", operatingHours: "08:00-22:00 daily", tags: "", latitude: "", longitude: "", photoUrl: "", weeklyPriceAed: "150" });
  const [error, setError] = useState("");
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await add.mutateAsync({
        id: venueId,
        data: {
          name: form.name, placement: form.placement, orientation: form.orientation === "portrait" ? "portrait" : "landscape", resolution: form.resolution,
          sizeInches: Number(form.sizeInches), dailyImpressions: Number(form.dailyImpressions), operatingHours: form.operatingHours,
          audienceTags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean), hasAudio: false,
          latitude: form.latitude ? Number(form.latitude) : undefined, longitude: form.longitude ? Number(form.longitude) : undefined,
          photoUrl: form.photoUrl || undefined, weeklyPriceAed: Number(form.weeklyPriceAed),
        },
      });
      await queryClient.invalidateQueries({ queryKey: getListVenuesQueryKey() });
      onDone();
    } catch (failure) {
      setError(errorText(failure, tr("The screen could not be saved", "تعذر حفظ الشاشة")));
    }
  }
  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 rounded-lg border border-border p-4 md:grid-cols-3" data-testid="form-add-screen">
      <div><Label>{tr("Screen name", "اسم الشاشة")}</Label><input className="field" value={form.name} onChange={set("name")} required minLength={2} placeholder={tr("Reception wall", "جدار الاستقبال")} /></div>
      <div className="md:col-span-2"><Label>{tr("Where it hangs", "مكان الشاشة")}</Label><input className="field" value={form.placement} onChange={set("placement")} required minLength={2} placeholder={tr("Facing the entrance", "مقابل المدخل")} /></div>
      <div><Label>{tr("Orientation", "الاتجاه")}</Label><select className="field" value={form.orientation} onChange={set("orientation")}><option value="landscape">{tr("Landscape", "أفقي")}</option><option value="portrait">{tr("Portrait", "عمودي")}</option></select></div>
      <div><Label>{tr("Resolution", "الدقة")}</Label><input className="field" dir="ltr" value={form.resolution} onChange={set("resolution")} /></div>
      <div><Label>{tr("Size (inches)", "الحجم (بوصة)")}</Label><input className="field" inputMode="numeric" value={form.sizeInches} onChange={set("sizeInches")} /></div>
      <div><Label>{tr("People who see it per day", "عدد المشاهدين يوميًا")}</Label><input className="field" inputMode="numeric" value={form.dailyImpressions} onChange={set("dailyImpressions")} /></div>
      <div><Label>{tr("Opening hours", "ساعات العمل")}</Label><input className="field" value={form.operatingHours} onChange={set("operatingHours")} /></div>
      <div><Label>{tr("Weekly price (AED)", "السعر الأسبوعي (درهم)")}</Label><input className="field" inputMode="decimal" value={form.weeklyPriceAed} onChange={set("weeklyPriceAed")} /></div>
      <div className="md:col-span-3"><Label>{tr("Who visits (comma separated)", "من يزور المكان (افصل بفاصلة)")}</Label><input className="field" value={form.tags} onChange={set("tags")} placeholder="fitness, professionals" /></div>
      <div><Label>{tr("Latitude", "خط العرض")}</Label><input className="field" dir="ltr" inputMode="decimal" value={form.latitude} onChange={set("latitude")} placeholder="25.08" /></div>
      <div><Label>{tr("Longitude", "خط الطول")}</Label><input className="field" dir="ltr" inputMode="decimal" value={form.longitude} onChange={set("longitude")} placeholder="55.14" /></div>
      <div><Label>{tr("Photo link (https)", "رابط الصورة (https)")}</Label><input className="field" dir="ltr" value={form.photoUrl} onChange={set("photoUrl")} /></div>
      {error && <div className="md:col-span-3"><Notice tone="error">{error}</Notice></div>}
      <div className="flex gap-2 md:col-span-3"><Button type="submit" disabled={add.isPending} testId="button-save-screen"><Check size={14} />{tr("Save screen", "احفظ الشاشة")}</Button><Button variant="secondary" onClick={onDone}>{tr("Cancel", "إلغاء")}</Button></div>
    </form>
  );
}

function ScreenCard({ screen, canManage }: { screen: VenueScreen; canManage: boolean }) {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const issue = useIssuePlayerToken({ request: EMPTY_JSON });
  const listing = useSetScreenListing();
  const [token, setToken] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [showWeeks, setShowWeeks] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: getListVenuesQueryKey() });
  async function issueToken() {
    setError("");
    try {
      const result = await issue.mutateAsync({ id: screen.id });
      setToken(result.playerToken);
      await refresh();
    } catch (failure) {
      setError(errorText(failure, tr("The player token could not be issued", "تعذر إصدار رمز المشغل")));
    }
  }
  async function setStatus(action: "list" | "pause") {
    setError("");
    try {
      await listing.mutateAsync({ id: screen.id, data: { action } });
      await refresh();
    } catch (failure) {
      setError(errorText(failure, tr("The listing could not be changed", "تعذر تغيير حالة العرض")));
    }
  }
  return (
    <div className="rounded-lg border border-border p-4" data-testid={`screen-${screen.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><Monitor size={14} className="text-primary" /><span className="text-[13px] font-extrabold">{screen.name}</span><StatusPill status={screen.status} label={screen.status === "listed" ? tr("on sale", "معروضة للبيع") : screen.status === "paused" ? tr("paused", "متوقفة") : tr("draft", "مسودة")} /></div>
          <div className="mt-1 text-[11px] text-muted-foreground">{screen.placement} · {screen.resolution} · {screen.sizeInches}" · {tr(`${formatNumber(screen.dailyImpressions)} views/day`, `${formatNumber(screen.dailyImpressions, "ar")} مشاهدة يوميًا`)}</div>
        </div>
        <div className="text-end"><div className="font-mono text-[13px] font-extrabold">{formatAed(screen.weeklyPriceFils, language)}</div><div className="text-[10px] text-muted-foreground">{tr("per week", "في الأسبوع")}</div></div>
      </div>
      <div className="mt-3">
        <div className="flex items-center justify-between text-[11px]"><span className="inline-flex items-center gap-1 font-semibold"><ShieldCheck size={12} />{tr("Screen Passport", "جواز الشاشة")}</span><span className="font-mono">{screen.passport.score}/100</span></div>
        <div className="mt-1 h-1.5 rounded-full bg-muted"><div className={cn("h-1.5 rounded-full", screen.passport.listable ? "bg-emerald-500" : "bg-amber-500")} style={{ width: `${screen.passport.score}%` }} /></div>
        <ul className="mt-2 grid gap-1 text-[11px] sm:grid-cols-2">
          {screen.passport.checks.map((check) => (
            <li key={check.key} className={cn("flex items-center gap-1.5", check.passed ? "text-foreground" : "text-muted-foreground")}>{check.passed ? <Check size={11} className="text-emerald-600" /> : <X size={11} className={check.requiredForListing ? "text-destructive" : ""} />}{check.label[language]}</li>
          ))}
        </ul>
      </div>
      {token && (
        <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[11px]">
          <div className="font-semibold">{tr("Player token. Copy it into the screen's player now; it is shown only once.", "رمز المشغل. انسخه إلى مشغل الشاشة الآن، فلن يظهر مرة أخرى.")}</div>
          <div className="mt-2 flex items-center gap-2"><code dir="ltr" className="flex-1 break-all rounded bg-background px-2 py-1 font-mono text-[10px]">{token}</code><Button variant="secondary" onClick={async () => { await navigator.clipboard?.writeText(token); setCopied(true); }}><Copy size={12} />{copied ? tr("Copied", "تم النسخ") : tr("Copy", "نسخ")}</Button></div>
        </div>
      )}
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      {canManage && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={issueToken} disabled={issue.isPending} testId={`button-player-token-${screen.id}`}><KeyRound size={13} />{screen.playerConnected ? tr("Replace player token", "استبدل رمز المشغل") : tr("Connect player", "اربط المشغل")}</Button>
          {screen.status === "listed"
            ? <Button variant="secondary" onClick={() => setStatus("pause")} disabled={listing.isPending}>{tr("Pause sales", "أوقف البيع")}</Button>
            : <Button onClick={() => setStatus("list")} disabled={listing.isPending} testId={`button-list-${screen.id}`}>{tr("Put on sale", "اعرض للبيع")}</Button>}
          <Button variant="secondary" onClick={() => setShowWeeks((open) => !open)}><CalendarDays size={13} />{tr("Weeks", "الأسابيع")}</Button>
        </div>
      )}
      {showWeeks && <AvailabilityGrid screenId={screen.id} />}
    </div>
  );
}

function AvailabilityGrid({ screenId }: { screenId: string }) {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const availability = useGetScreenAvailability(screenId);
  const update = useUpdateScreenAvailability();
  const [error, setError] = useState("");
  async function toggle(weekStart: string, status: string) {
    if (status === "booked") return;
    setError("");
    try {
      const next = await update.mutateAsync({ id: screenId, data: { weeks: [{ weekStart, status: status === "available" ? "blocked" : "available" }] } });
      queryClient.setQueryData(getGetScreenAvailabilityQueryKey(screenId), next);
    } catch (failure) {
      setError(errorText(failure, tr("That week could not be changed", "تعذر تغيير هذا الأسبوع")));
    }
  }
  return (
    <div className="mt-3">
      <p className="mb-2 text-[11px] text-muted-foreground">{tr("Tap a week to open or block it. Booked weeks are locked.", "اضغط على أسبوع لفتحه أو حجبه. الأسابيع المحجوزة مقفلة.")}</p>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        {(availability.data?.weeks ?? []).map((week) => (
          <button key={week.weekStart} type="button" onClick={() => toggle(week.weekStart, week.status)} disabled={week.status === "booked" || update.isPending}
            className={cn("rounded-md border px-2 py-1.5 text-start text-[10px]", week.status === "available" ? "border-emerald-500/40 bg-emerald-500/10" : week.status === "booked" ? "border-primary/40 bg-primary/10" : "border-border bg-muted text-muted-foreground")}>
            <div className="font-semibold">{formatWeek(week.weekStart, language)}</div>
            <div>{week.status === "available" ? tr("Open", "متاح") : week.status === "booked" ? tr("Booked", "محجوز") : tr("Blocked", "محجوب")}</div>
          </button>
        ))}
      </div>
      {error && <div className="mt-2"><Notice tone="error">{error}</Notice></div>}
    </div>
  );
}
