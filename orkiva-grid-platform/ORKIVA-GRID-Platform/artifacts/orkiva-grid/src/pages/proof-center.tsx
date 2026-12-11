import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bot, Check, CheckCircle2, Link2, Loader2, ShieldAlert, ShieldCheck, Sparkles, UserCheck, X } from "lucide-react";
import {
  getListAiProposalsQueryKey,
  getListBuyOrdersQueryKey,
  getListTrustAuditQueryKey,
  useDecideAiProposal,
  useExecuteAiProposal,
  useGetOrderProof,
  useListAiProposals,
  useListBuyOrders,
  useListTrustAudit,
  useRecommendAiPurchase,
  useVerifyReceipt,
  useVerifyTrustAudit,
  type AiProposal,
  type PlayReceipt,
  type ReceiptVerification,
} from "@workspace/api-client-react";
import { Button, Card, EMPTY_JSON, FeeTable, Label, Notice, PageHeader, StatusPill, cn } from "@/components/growth-ui";
import { errorText, formatAed, formatDateTime, formatNumber, formatWeek, useLanguage, useTr } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspace-context";

export function ProofCenter() {
  const tr = useTr();
  const { portal } = useWorkspace();
  const canBuy = portal === "advertiser" || portal === "agency" || portal === "admin";
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PageHeader
        eyebrow={tr("Proof and trust", "الإثبات والثقة")}
        title={tr("See every play. Approve every AI purchase.", "شاهد كل عرض. وافق على كل عملية شراء بالذكاء الاصطناعي.")}
        intro={tr("Each play on a booked screen gets a receipt signed by ORKIVA that anyone can check. AI can suggest what to buy, but a person on your team approves before anything is placed, and every step is kept in a tamper-evident log.", "يحصل كل عرض على شاشة محجوزة على إيصال موقّع من أوركيفا يمكن لأي شخص التحقق منه. يمكن للذكاء الاصطناعي اقتراح ما تشتريه، لكن شخصًا من فريقك يوافق قبل تنفيذ أي شيء، وتُحفظ كل خطوة في سجل يكشف أي تلاعب.")}
      />
      <ProofOfPlay />
      <AiApprovals canBuy={canBuy} />
      <AuditTrail />
    </div>
  );
}

function ProofOfPlay() {
  const tr = useTr();
  const language = useLanguage();
  const orders = useListBuyOrders();
  const booked = (orders.data ?? []).filter((order) => order.status === "confirmed");
  const [orderId, setOrderId] = useState<string>("");
  const active = orderId || booked[0]?.id || "";
  const proof = useGetOrderProof(active, { query: { enabled: Boolean(active), queryKey: ["proof", active] } });
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-extrabold"><ShieldCheck size={16} className="text-emerald-600" />{tr("Proof of play", "إثبات العرض")}</h2>
        {booked.length > 0 && (
          <select className="field max-w-sm" value={active} onChange={(event) => setOrderId(event.target.value)} aria-label={tr("Booked order", "الطلب المحجوز")}>
            {booked.map((order) => <option key={order.id} value={order.id}>{order.packageName[language]} · {formatWeek(order.startWeek, language)}</option>)}
          </select>
        )}
      </div>
      {booked.length === 0 && !orders.isLoading && <p className="mt-3 text-[12px] text-muted-foreground">{tr("Receipts appear here once you have a booked order.", "تظهر الإيصالات هنا بعد أن يكون لديك طلب محجوز.")}</p>}
      {proof.isLoading && active && <div className="mt-3 flex items-center gap-2 text-[12px] text-muted-foreground"><Loader2 className="animate-spin" size={14} />{tr("Checking receipts", "جارٍ التحقق من الإيصالات")}</div>}
      {proof.data && (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Stat label={tr("Signed plays", "عروض موقّعة")} value={formatNumber(proof.data.totalPlays, language)} />
            <Stat label={tr("Screens", "الشاشات")} value={formatNumber(proof.data.screens.length, language)} />
            <Stat label={tr("Signature chain", "سلسلة التوقيع")} value={proof.data.allSignaturesValid ? tr("Intact", "سليمة") : tr("Broken", "مكسورة")} tone={proof.data.allSignaturesValid ? "good" : "bad"} />
          </div>
          <table className="mt-4 w-full text-[12px]">
            <thead><tr className="text-start font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground"><th className="py-1 text-start">{tr("Screen", "الشاشة")}</th><th className="text-start">{tr("Plays", "العروض")}</th><th className="text-start">{tr("Seconds on screen", "ثوانٍ على الشاشة")}</th><th className="text-start">{tr("Last play", "آخر عرض")}</th><th className="text-start">{tr("Chain", "السلسلة")}</th></tr></thead>
            <tbody>
              {proof.data.screens.map((screen) => (
                <tr key={screen.screenId} className="border-t border-border/60"><td className="py-1.5">{screen.screenName}</td><td>{formatNumber(screen.plays, language)}</td><td>{formatNumber(screen.playedSeconds, language)}</td><td>{screen.lastPlayedAt ? formatDateTime(screen.lastPlayedAt, language) : "—"}</td><td>{screen.chainValid ? <Check size={13} className="text-emerald-600" /> : <X size={13} className="text-destructive" />}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="mt-5 font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{tr("Latest receipts", "أحدث الإيصالات")}</div>
          <div className="mt-2 space-y-2">{proof.data.latestReceipts.slice(0, 6).map((receipt) => <ReceiptRow key={receipt.receiptId} receipt={receipt} />)}</div>
        </>
      )}
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return <div className="rounded-lg border border-border p-3"><div className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{label}</div><div className={cn("mt-1 text-[18px] font-extrabold", tone === "good" && "text-emerald-600", tone === "bad" && "text-destructive")}>{value}</div></div>;
}

function ReceiptRow({ receipt }: { receipt: PlayReceipt }) {
  const tr = useTr();
  const language = useLanguage();
  const verify = useVerifyReceipt();
  const [result, setResult] = useState<ReceiptVerification | null>(null);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-[11px] md:flex-row md:items-center md:justify-between">
      <div><div className="font-semibold">{formatDateTime(receipt.playedAt, language)} · {receipt.screenId}</div><div dir="ltr" className="font-mono text-[10px] text-muted-foreground">{receipt.algorithm} · {receipt.keyId} · {receipt.signature.slice(0, 18)}…</div></div>
      <div className="flex items-center gap-2">
        {result && <span className={cn("font-semibold", result.valid ? "text-emerald-600" : "text-destructive")}>{result.valid ? tr("Genuine and unchanged", "أصلي ولم يتغير") : result.reason}</span>}
        <Button variant="secondary" onClick={async () => setResult(await verify.mutateAsync({ data: receipt }))} disabled={verify.isPending}><ShieldCheck size={12} />{tr("Verify", "تحقق")}</Button>
      </div>
    </div>
  );
}

function AiApprovals({ canBuy }: { canBuy: boolean }) {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const proposals = useListAiProposals();
  const recommend = useRecommendAiPurchase();
  const [objective, setObjective] = useState("");
  const [area, setArea] = useState("");
  const [budget, setBudget] = useState("1200");
  const [error, setError] = useState("");
  async function ask() {
    setError("");
    try {
      await recommend.mutateAsync({ data: { objective, area: area || undefined, budgetAed: Number(budget.replace(/[^\d.]/g, "")), languages: language === "ar" ? ["ar", "en"] : ["en", "ar"] } });
      await queryClient.invalidateQueries({ queryKey: getListAiProposalsQueryKey() });
      await queryClient.invalidateQueries({ queryKey: getListTrustAuditQueryKey() });
    } catch (failure) {
      setError(errorText(failure, tr("The AI could not make a proposal", "تعذر على الذكاء الاصطناعي تقديم اقتراح")));
    }
  }
  return (
    <Card>
      <h2 className="flex items-center gap-2 text-[15px] font-extrabold"><Bot size={16} />{tr("AI purchase proposals", "اقتراحات الشراء بالذكاء الاصطناعي")}</h2>
      <p className="mt-1 text-[11px] text-muted-foreground">{tr("The AI can only propose. Placing an order needs a person's approval first, and ORKIVA refuses any attempt to skip it.", "يمكن للذكاء الاصطناعي الاقتراح فقط. يتطلب تنفيذ الطلب موافقة شخص أولًا، وترفض أوركيفا أي محاولة لتجاوز ذلك.")}</p>
      {canBuy && (
        <div className="mt-4 grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
          <div><Label htmlFor="ai-objective">{tr("What do you want more of?", "ماذا تريد أن تحقق؟")}</Label><input id="ai-objective" className="field" value={objective} onChange={(event) => setObjective(event.target.value)} placeholder={tr("More morning customers", "المزيد من زبائن الصباح")} /></div>
          <div><Label htmlFor="ai-area">{tr("Area", "المنطقة")}</Label><input id="ai-area" className="field" value={area} onChange={(event) => setArea(event.target.value)} placeholder="JLT" /></div>
          <div><Label htmlFor="ai-budget">{tr("Budget (AED)", "الميزانية (درهم)")}</Label><input id="ai-budget" className="field" inputMode="decimal" value={budget} onChange={(event) => setBudget(event.target.value)} /></div>
          <Button onClick={ask} disabled={recommend.isPending || objective.trim().length < 4} testId="button-ai-recommend">{recommend.isPending ? <Loader2 className="animate-spin" size={13} /> : <Sparkles size={13} />}{tr("Ask for a proposal", "اطلب اقتراحًا")}</Button>
        </div>
      )}
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      <div className="mt-5 space-y-3">
        {(proposals.data ?? []).map((proposal) => <ProposalCard key={proposal.id} proposal={proposal} canBuy={canBuy} />)}
        {proposals.data?.length === 0 && <div className="text-[12px] text-muted-foreground">{tr("No proposals yet.", "لا توجد اقتراحات بعد.")}</div>}
      </div>
    </Card>
  );
}

function ProposalCard({ proposal, canBuy }: { proposal: AiProposal; canBuy: boolean }) {
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const decide = useDecideAiProposal();
  const execute = useExecuteAiProposal({ request: EMPTY_JSON });
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const recommendation = proposal.recommendation;
  const refresh = async () => {
    for (const key of [getListAiProposalsQueryKey(), getListTrustAuditQueryKey(), getListBuyOrdersQueryKey()]) await queryClient.invalidateQueries({ queryKey: key });
  };
  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setError("");
    try { await action(); } catch (failure) { setError(errorText(failure, fallback)); }
    await refresh();
  };
  const statusText: Record<string, [string, string]> = {
    awaiting_human_approval: ["Waiting for a person to approve", "بانتظار موافقة شخص"],
    approved: ["Approved by a person, ready to place", "وافق عليه شخص، جاهز للتنفيذ"],
    rejected: ["Rejected", "مرفوض"],
    executed: ["Placed and booked", "تم التنفيذ والحجز"],
  };
  return (
    <div className="rounded-lg border border-border p-4" data-testid={`proposal-${proposal.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[13px] font-extrabold">{recommendation.packageName[language]} · {formatAed(proposal.totalFils, language)}</div>
          <div className="text-[11px] text-muted-foreground">{tr(`${recommendation.screenIds.length} screens for ${recommendation.weeks} week(s) from`, `${recommendation.screenIds.length} شاشات لمدة ${recommendation.weeks} أسبوع من`)} {formatWeek(recommendation.startWeek, language)} · {tr("asked by", "طلبه")} {proposal.requestedBy}</div>
        </div>
        <StatusPill status={proposal.status} label={tr(...(statusText[proposal.status] ?? [proposal.status, proposal.status]))} />
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <ul className="list-disc space-y-1 ps-4 text-[11px] leading-5">{recommendation.rationale.map((line) => <li key={line}>{line}</li>)}</ul>
        <FeeTable fees={recommendation.fees} />
      </div>
      {proposal.decidedBy && <div className="mt-3 flex items-center gap-1.5 text-[11px]"><UserCheck size={13} />{tr("Decided by", "قرر")} {proposal.decidedBy}{proposal.decisionNote ? ` · ${proposal.decisionNote}` : ""}</div>}
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      {proposal.status === "awaiting_human_approval" && (
        <div className="mt-3 flex flex-col gap-2 md:flex-row md:items-end">
          <div className="flex-1"><Label htmlFor={`note-${proposal.id}`}>{tr("Note (optional)", "ملاحظة (اختياري)")}</Label><input id={`note-${proposal.id}`} className="field" value={note} onChange={(event) => setNote(event.target.value)} /></div>
          <Button onClick={() => run(() => decide.mutateAsync({ id: proposal.id, data: { decision: "approve", note: note || undefined } }), tr("The approval could not be saved", "تعذر حفظ الموافقة"))} disabled={decide.isPending} testId={`button-approve-proposal-${proposal.id}`}><Check size={13} />{tr("Approve purchase", "وافق على الشراء")}</Button>
          <Button variant="danger" onClick={() => run(() => decide.mutateAsync({ id: proposal.id, data: { decision: "reject", note: note || undefined } }), tr("The rejection could not be saved", "تعذر حفظ الرفض"))} disabled={decide.isPending}><X size={13} />{tr("Reject", "رفض")}</Button>
        </div>
      )}
      {canBuy && (proposal.status === "approved" || proposal.status === "awaiting_human_approval") && (
        <div className="mt-3 flex items-center gap-3">
          <Button variant={proposal.status === "approved" ? "primary" : "secondary"} onClick={() => run(() => execute.mutateAsync({ id: proposal.id }), tr("The purchase could not be placed", "تعذر تنفيذ الشراء"))} disabled={execute.isPending} testId={`button-execute-proposal-${proposal.id}`}>{tr("Place the order", "نفّذ الطلب")}</Button>
          {proposal.status !== "approved" && <span className="flex items-center gap-1 text-[10px] text-muted-foreground"><ShieldAlert size={12} />{tr("ORKIVA will refuse until a person approves.", "سترفض أوركيفا حتى يوافق شخص.")}</span>}
        </div>
      )}
      {proposal.status === "executed" && <div className="mt-3"><Notice tone="success">{tr("Placed after human approval. The booking is in your orders.", "تم التنفيذ بعد موافقة بشرية. الحجز موجود في طلباتك.")}</Notice></div>}
    </div>
  );
}

function AuditTrail() {
  const tr = useTr();
  const language = useLanguage();
  const audit = useListTrustAudit();
  const chain = useVerifyTrustAudit();
  const actorIcon = { human: UserCheck, ai: Bot, device: ShieldCheck, approval_link: Link2, system: ShieldCheck } as const;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-extrabold"><Link2 size={16} />{tr("Audit trail", "سجل التدقيق")}</h2>
        {chain.data && (
          <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-semibold", chain.data.valid ? "text-emerald-600" : "text-destructive")} data-testid="audit-chain-status">
            {chain.data.valid ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} />}
            {chain.data.valid ? tr(`Hash chain intact across ${chain.data.entries} entries`, `سلسلة التجزئة سليمة عبر ${formatNumber(chain.data.entries, "ar")} سجل`) : tr(`Chain broken at entry ${chain.data.brokenAtSeq}`, `السلسلة مكسورة عند السجل ${chain.data.brokenAtSeq}`)}
          </span>
        )}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{tr("Each entry includes the fingerprint of the one before it, and the database refuses edits and deletions, so any change shows up.", "يتضمن كل سجل بصمة السجل الذي قبله، وترفض قاعدة البيانات التعديل والحذف، لذا يظهر أي تغيير.")}</p>
      <ol className="mt-4 space-y-1.5">
        {(audit.data ?? []).slice(0, 25).map((entry) => {
          const Icon = actorIcon[entry.actorType] ?? ShieldCheck;
          return (
            <li key={entry.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
              <Icon size={13} className={entry.actorType === "ai" ? "text-primary" : "text-muted-foreground"} />
              <span className="font-mono text-[10px] text-muted-foreground">#{entry.seq}</span>
              <span className="font-semibold">{entry.action}</span>
              <span className="text-muted-foreground">{entry.actorLabel}</span>
              <span className="ms-auto text-muted-foreground">{formatDateTime(entry.occurredAt, language)}</span>
              <span dir="ltr" className="font-mono text-[9px] text-muted-foreground">{entry.hash.slice(0, 12)}…</span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
