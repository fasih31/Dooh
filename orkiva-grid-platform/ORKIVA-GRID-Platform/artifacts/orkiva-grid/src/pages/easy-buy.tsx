import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, ExternalLink, Loader2, MessageCircle, Send, ShieldCheck, ShoppingBag } from "lucide-react";
import {
  getGetBuyOrderQueryKey,
  getListBuyOrdersQueryKey,
  useApproveOrderInApp,
  useConfirmBuyOrder,
  useCreateBuyQuote,
  useGetBuyOrder,
  useListBuyOrders,
  useListBuyPackages,
  useRequestOrderApproval,
  type ApprovalRequestResult,
  type BuyOrder,
} from "@workspace/api-client-react";
import { Button, Card, CreativePreview, EMPTY_JSON, FeeTable, Label, Notice, PageHeader, StatusPill, cn, type CreativeShape } from "@/components/growth-ui";
import { errorText, formatAed, formatDateTime, formatWeek, useLanguage, useTr } from "@/lib/i18n";

function nextMondayPlus(weeks: number): string {
  const today = new Date();
  const day = today.getUTCDay();
  const daysToMonday = day === 0 ? 1 : 8 - day;
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + daysToMonday + weeks * 7)).toISOString().slice(0, 10);
}

const STATUS_TEXT: Record<string, [string, string]> = {
  quoted: ["Quoted", "تم التسعير"],
  awaiting_approval: ["Waiting for approval", "بانتظار الموافقة"],
  approved: ["Approved, ready to book", "تمت الموافقة، جاهز للحجز"],
  declined: ["Declined", "مرفوض"],
  confirmed: ["Booked", "محجوز"],
  cancelled: ["Cancelled", "ملغى"],
};

export function EasyBuy() {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const catalog = useListBuyPackages();
  const orders = useListBuyOrders();
  const quote = useCreateBuyQuote();
  const [packageId, setPackageId] = useState("starter");
  const [startDate, setStartDate] = useState(nextMondayPlus(0));
  const [area, setArea] = useState("");
  const [creative, setCreative] = useState<CreativeShape>({ languages: ["en", "ar"], headlineEn: "", headlineAr: "", bodyEn: "", bodyAr: "", callToActionEn: "", callToActionAr: "" });
  const [error, setError] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const chosen = catalog.data?.packages.find((item) => item.id === packageId);
  const setField = (key: keyof CreativeShape) => (event: { target: { value: string } }) => setCreative((current) => ({ ...current, [key]: event.target.value }));
  const toggleLanguage = (language: "en" | "ar") => setCreative((current) => {
    const has = current.languages.includes(language);
    const languages = has ? current.languages.filter((item) => item !== language) : [...current.languages, language];
    return { ...current, languages: languages.length ? languages : current.languages };
  });

  async function getQuote() {
    setError("");
    try {
      const order = await quote.mutateAsync({ data: { packageId, startDate, area: area || undefined, creative } });
      await queryClient.invalidateQueries({ queryKey: getListBuyOrdersQueryKey() });
      setSelectedOrder(order.id);
    } catch (failure) {
      setError(errorText(failure, tr("The quote could not be made", "تعذر إعداد عرض السعر")));
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow={tr("Easy buy / priced in AED", "شراء سهل / بالدرهم الإماراتي")}
        title={tr("Your ad on local screens from AED 299", "إعلانك على الشاشات المحلية من ٢٩٩ درهمًا")}
        intro={tr("Pick a package, write your ad in English, Arabic or both, and see every fee before you commit. The owner approves from a link on their phone, and nothing is booked until they do.", "اختر باقة، واكتب إعلانك بالعربية أو الإنجليزية أو كليهما، واطّلع على كل الرسوم قبل الالتزام. يوافق صاحب العمل من رابط على هاتفه، ولا يتم الحجز قبل موافقته.")}
        aside={<div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 font-mono text-[10px] text-muted-foreground"><ShieldCheck size={14} className="text-emerald-600" />{tr("No hidden fees", "لا رسوم مخفية")}</div>}
      />

      <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label={tr("Packages", "الباقات")}>
        {(catalog.data?.packages ?? []).map((item) => (
          <button key={item.id} type="button" role="radio" aria-checked={packageId === item.id} onClick={() => setPackageId(item.id)} data-testid={`package-${item.id}`}
            className={cn("rounded-xl border bg-card p-4 text-start transition", packageId === item.id ? "border-primary ring-2 ring-primary/30" : "border-card-border")}>
            <div className="text-[14px] font-extrabold">{item.name[language]}</div>
            <div className="mt-1 font-mono text-[20px] font-extrabold">{formatAed(item.fees.totalFils, language)}</div>
            <div className="text-[10px] text-muted-foreground">{tr("total with every fee and VAT", "الإجمالي شامل كل الرسوم والضريبة")}</div>
            <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{item.description[language]}</p>
            <div className="mt-2 text-[10px] font-semibold">{tr("Best for", "الأنسب لـ")}: {item.bestFor[language]}</div>
          </button>
        ))}
      </div>
      {catalog.isLoading && <div className="mt-3 flex items-center gap-2 text-[12px] text-muted-foreground"><Loader2 className="animate-spin" size={14} />{tr("Loading packages", "جارٍ تحميل الباقات")}</div>}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <div className="grid gap-4 md:grid-cols-2">
            <div><Label htmlFor="buy-start">{tr("Start week (runs Monday to Sunday)", "أسبوع البدء (من الاثنين إلى الأحد)")}</Label><input id="buy-start" type="date" className="field" dir="ltr" value={startDate} min={nextMondayPlus(0)} onChange={(event) => setStartDate(event.target.value)} /></div>
            <div><Label htmlFor="buy-area">{tr("Area (optional)", "المنطقة (اختياري)")}</Label><input id="buy-area" className="field" value={area} onChange={(event) => setArea(event.target.value)} placeholder="Dubai Marina" /></div>
          </div>
          <div className="mt-5">
            <Label>{tr("Ad languages", "لغات الإعلان")}</Label>
            <div className="flex gap-2">
              {(["en", "ar"] as const).map((item) => (
                <button key={item} type="button" aria-pressed={creative.languages.includes(item)} onClick={() => toggleLanguage(item)} className={cn("rounded-lg border px-3 py-1.5 text-[11px] font-bold", creative.languages.includes(item) ? "border-primary bg-primary/10" : "border-border")}>{item === "en" ? "English" : "العربية"}</button>
              ))}
            </div>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {creative.languages.includes("en") && (
              <div dir="ltr" lang="en" className="space-y-2">
                <div><Label htmlFor="headline-en">Headline (English)</Label><input id="headline-en" className="field" maxLength={60} value={creative.headlineEn} onChange={setField("headlineEn")} placeholder="Now open in Dubai Marina" /></div>
                <div><Label htmlFor="body-en">Text (English)</Label><input id="body-en" className="field" maxLength={140} value={creative.bodyEn} onChange={setField("bodyEn")} /></div>
                <div><Label htmlFor="cta-en">Call to action</Label><input id="cta-en" className="field" maxLength={30} value={creative.callToActionEn} onChange={setField("callToActionEn")} placeholder="Visit today" /></div>
              </div>
            )}
            {creative.languages.includes("ar") && (
              <div dir="rtl" lang="ar" className="space-y-2">
                <div><Label htmlFor="headline-ar">العنوان (بالعربية)</Label><input id="headline-ar" className="field" maxLength={60} value={creative.headlineAr} onChange={setField("headlineAr")} placeholder="افتتحنا في دبي مارينا" /></div>
                <div><Label htmlFor="body-ar">النص (بالعربية)</Label><input id="body-ar" className="field" maxLength={140} value={creative.bodyAr} onChange={setField("bodyAr")} /></div>
                <div><Label htmlFor="cta-ar">الدعوة لاتخاذ إجراء</Label><input id="cta-ar" className="field" maxLength={30} value={creative.callToActionAr} onChange={setField("callToActionAr")} placeholder="زورونا اليوم" /></div>
              </div>
            )}
          </div>
          <div className="mt-5"><Label>{tr("Preview", "معاينة")}</Label><CreativePreview creative={creative} /></div>
          {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
          <div className="mt-5"><Button onClick={getQuote} disabled={quote.isPending || !chosen} testId="button-get-quote">{quote.isPending ? <Loader2 className="animate-spin" size={14} /> : <ShoppingBag size={14} />}{tr("Get my quote", "احصل على عرض السعر")}</Button></div>
        </Card>
        <Card>
          <div className="mb-3 text-[13px] font-extrabold">{tr("What you pay", "ما ستدفعه")}</div>
          {chosen && <FeeTable fees={chosen.fees} />}
          <ul className="mt-4 space-y-1 text-[10px] text-muted-foreground">
            {(catalog.data?.rates ?? []).map((rate) => <li key={rate.en}>{rate[language]}</li>)}
          </ul>
        </Card>
      </div>

      {selectedOrder && <OrderPanel orderId={selectedOrder} />}

      <div className="mt-8">
        <h2 className="mb-3 text-[15px] font-extrabold">{tr("Your orders", "طلباتك")}</h2>
        <div className="space-y-2">
          {(orders.data ?? []).map((order) => (
            <button key={order.id} type="button" onClick={() => setSelectedOrder(order.id)} className={cn("flex w-full items-center justify-between rounded-lg border bg-card px-4 py-3 text-start", selectedOrder === order.id ? "border-primary" : "border-card-border")} data-testid={`order-${order.id}`}>
              <div><div className="text-[12px] font-bold">{order.packageName[language]} · {tr(`${order.screenIds.length} screens`, `${order.screenIds.length} شاشات`)}</div><div className="text-[10px] text-muted-foreground">{tr("From", "من")} {formatWeek(order.startWeek, language)} · {order.source === "ai_proposal" ? tr("AI proposal approved by a person", "اقتراح ذكاء اصطناعي وافق عليه شخص") : tr("Self-serve", "خدمة ذاتية")}</div></div>
              <div className="flex items-center gap-3"><span className="font-mono text-[12px]">{formatAed(order.totalFils, language)}</span><StatusPill status={order.status} label={tr(...(STATUS_TEXT[order.status] ?? [order.status, order.status]))} /></div>
            </button>
          ))}
          {orders.data?.length === 0 && <div className="text-[12px] text-muted-foreground">{tr("No orders yet.", "لا توجد طلبات بعد.")}</div>}
        </div>
      </div>
    </div>
  );
}

function OrderPanel({ orderId }: { orderId: string }) {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const detail = useGetBuyOrder(orderId);
  const requestApproval = useRequestOrderApproval();
  const approve = useApproveOrderInApp({ request: EMPTY_JSON });
  const confirm = useConfirmBuyOrder({ request: EMPTY_JSON });
  const [phone, setPhone] = useState("");
  const [locale, setLocale] = useState<"en" | "ar">(language);
  const [link, setLink] = useState<ApprovalRequestResult | null>(null);
  const [error, setError] = useState("");
  const order: BuyOrder | undefined = detail.data?.order;
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: getGetBuyOrderQueryKey(orderId) });
    await queryClient.invalidateQueries({ queryKey: getListBuyOrdersQueryKey() });
  };
  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setError("");
    try { await action(); await refresh(); } catch (failure) { setError(errorText(failure, fallback)); }
  };
  const absoluteLink = useMemo(() => {
    if (!link) return "";
    if (/^https?:\/\//.test(link.approvalUrl)) return link.approvalUrl;
    return `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}${link.approvalUrl}`;
  }, [link]);
  if (detail.isLoading || !order) return <div className="mt-6 flex items-center gap-2 text-[12px] text-muted-foreground"><Loader2 className="animate-spin" size={14} />{tr("Loading order", "جارٍ تحميل الطلب")}</div>;
  return (
    <Card className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><div className="text-[15px] font-extrabold">{order.packageName[language]}</div><div className="text-[11px] text-muted-foreground">{tr(`${order.screenIds.length} screens for ${order.weeks} week(s) from`, `${order.screenIds.length} شاشات لمدة ${order.weeks} أسبوع من`)} {formatWeek(order.startWeek, language)}</div></div>
        <StatusPill status={order.status} label={tr(...(STATUS_TEXT[order.status] ?? [order.status, order.status]))} />
      </div>
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <div><FeeTable fees={order.fees} /><div className="mt-4"><CreativePreview creative={order.creative} /></div></div>
        <div className="space-y-4">
          {["quoted", "awaiting_approval", "declined"].includes(order.status) && (
            <div className="rounded-lg border border-border p-4">
              <div className="flex items-center gap-2 text-[13px] font-extrabold"><MessageCircle size={15} />{tr("Ask the owner to approve on WhatsApp", "اطلب موافقة صاحب العمل عبر واتساب")}</div>
              <p className="mt-1 text-[11px] text-muted-foreground">{tr("We make a private approval link that works once and expires in 48 hours. ORKIVA does not send the message for you; you send it from your own WhatsApp.", "ننشئ رابط موافقة خاصًا يعمل مرة واحدة وينتهي خلال ٤٨ ساعة. لا ترسل أوركيفا الرسالة نيابةً عنك؛ أنت ترسلها من واتساب الخاص بك.")}</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                <input className="field" dir="ltr" inputMode="tel" placeholder="050 123 4567" value={phone} onChange={(event) => setPhone(event.target.value)} aria-label={tr("Approver's mobile number", "رقم جوال الموافِق")} />
                <select className="field" value={locale} onChange={(event) => setLocale(event.target.value === "ar" ? "ar" : "en")} aria-label={tr("Message language", "لغة الرسالة")}><option value="en">English</option><option value="ar">العربية</option></select>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => run(async () => setLink(await requestApproval.mutateAsync({ id: order.id, data: { phone, locale } })), tr("The approval link could not be made", "تعذر إنشاء رابط الموافقة"))} disabled={requestApproval.isPending || phone.length < 8} testId="button-request-approval"><Send size={13} />{tr("Make approval link", "أنشئ رابط الموافقة")}</Button>
                <Button variant="secondary" onClick={() => run(() => approve.mutateAsync({ id: order.id }), tr("The order could not be approved", "تعذرت الموافقة على الطلب"))} disabled={approve.isPending}><Check size={13} />{tr("I approve it myself", "أوافق بنفسي")}</Button>
              </div>
              {link && (
                <div className="mt-3 space-y-2">
                  <Notice tone="info">{link.delivery.detail ?? tr("The message was recorded.", "تم تسجيل الرسالة.")}</Notice>
                  <pre dir={locale === "ar" ? "rtl" : "ltr"} className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-[11px] leading-5">{link.message.body.replace(/\[approval link\]|\[رابط الموافقة\]/, absoluteLink)}</pre>
                  <div className="flex flex-wrap gap-2">
                    <a href={link.whatsappShareUrl.replace(encodeURIComponent(link.approvalUrl), encodeURIComponent(absoluteLink))} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-[#1f9d55] px-3.5 py-2 text-[11px] font-bold text-white"><ExternalLink size={13} />{tr("Open in WhatsApp to send", "افتح واتساب للإرسال")}</a>
                    <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(absoluteLink)}>{tr("Copy link", "انسخ الرابط")}</Button>
                  </div>
                  <div className="text-[10px] text-muted-foreground">{tr("Link expires", "ينتهي الرابط")} {formatDateTime(link.expiresAt, language)}</div>
                </div>
              )}
            </div>
          )}
          {order.status === "approved" && (
            <div className="rounded-lg border border-emerald-500/40 p-4">
              <div className="flex items-center gap-2 text-[13px] font-extrabold"><CheckCircle2 size={15} className="text-emerald-600" />{tr("Approved by", "وافق عليه")} {order.approvedByLabel}</div>
              <p className="mt-1 text-[11px] text-muted-foreground">{tr("Booking reserves these screens for your weeks. Card payment is not connected in this version, so no money moves here.", "الحجز يثبّت هذه الشاشات لأسابيعك. الدفع بالبطاقة غير مفعّل في هذا الإصدار، لذا لا تتم أي عملية دفع هنا.")}</p>
              <div className="mt-3"><Button onClick={() => run(() => confirm.mutateAsync({ id: order.id }), tr("The screens could not be booked", "تعذر حجز الشاشات"))} disabled={confirm.isPending} testId="button-confirm-order"><Check size={13} />{tr(`Book the screens for ${formatAed(order.totalFils)}`, `احجز الشاشات مقابل ${formatAed(order.totalFils, "ar")}`)}</Button></div>
            </div>
          )}
          {order.status === "confirmed" && <Notice tone="success">{tr("Booked. Every play on these screens gets a signed receipt you can check on the Proof page.", "تم الحجز. كل عرض على هذه الشاشات يحصل على إيصال موقّع يمكنك التحقق منه في صفحة الإثبات.")}</Notice>}
          {error && <Notice tone="error">{error}</Notice>}
          {(detail.data?.approvalLinks.length ?? 0) > 0 && (
            <div>
              <div className="mb-1 font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{tr("Approval links", "روابط الموافقة")}</div>
              <ul className="space-y-1 text-[11px]">
                {detail.data!.approvalLinks.map((item) => <li key={item.id} className="flex justify-between gap-2"><span dir="ltr">{item.recipientMasked}</span><span>{item.decidedByLabel ?? ""}</span><StatusPill status={item.status} /></li>)}
              </ul>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
