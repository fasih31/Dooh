import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, ShieldCheck, X } from "lucide-react";
import { getGetPublicApprovalQueryKey, useDecidePublicApproval, useGetPublicApproval } from "@workspace/api-client-react";
import { Button, Card, CreativePreview, FeeTable, Label, Notice } from "@/components/growth-ui";
import { errorText, formatDateTime, formatWeek, setDocumentLanguage, useLanguage, useTr } from "@/lib/i18n";

/** Public page the business owner opens from the WhatsApp approval link. */
export function ApproveOrder() {
  const { token = "" } = useParams<{ token: string }>();
  const tr = useTr();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const approval = useGetPublicApproval(token, { query: { retry: false, queryKey: getGetPublicApprovalQueryKey(token) } });
  const decide = useDecidePublicApproval();
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = "ORKIVA GRID | Approve a campaign";
    let robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) { robots = document.createElement("meta"); robots.name = "robots"; document.head.appendChild(robots); }
    robots.content = "noindex, nofollow, noarchive";
  }, []);
  useEffect(() => {
    if (approval.data?.locale && !localStorage.getItem("orkiva-language")) setDocumentLanguage(approval.data.locale === "ar" ? "ar" : "en");
  }, [approval.data?.locale]);

  async function submit(decision: "approve" | "decline") {
    setError("");
    try {
      const result = await decide.mutateAsync({ token, data: { decision, approverName: name } });
      queryClient.setQueryData(getGetPublicApprovalQueryKey(token), result);
    } catch (failure) {
      setError(errorText(failure, tr("Your answer could not be saved", "تعذر حفظ ردك")));
    }
  }

  const data = approval.data;
  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="font-mono text-[11px] font-bold tracking-[.2em]">ORKIVA GRID</div>
          <div className="flex gap-1">
            {(["en", "ar"] as const).map((item) => (
              <button key={item} type="button" onClick={() => { setDocumentLanguage(item); localStorage.setItem("orkiva-language", item); }} aria-pressed={language === item} className="rounded border border-border px-2 py-1 text-[11px]">{item === "en" ? "English" : "العربية"}</button>
            ))}
          </div>
        </div>
        {approval.isLoading && <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="animate-spin" size={15} />{tr("Opening the approval request", "جارٍ فتح طلب الموافقة")}</div>}
        {approval.error && <Notice tone="error">{tr("This approval link is not valid. Ask the sender for a new one.", "رابط الموافقة هذا غير صالح. اطلب رابطًا جديدًا من المرسل.")}</Notice>}
        {data && (
          <Card>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground"><ShieldCheck size={14} className="text-emerald-600" />{tr("Approval request", "طلب موافقة")}</div>
            <h1 className="mt-2 text-[22px] font-extrabold tracking-[-.03em]">{tr(`${data.businessName} asks you to approve a screen campaign`, `تطلب ${data.businessName} موافقتك على حملة إعلانية على الشاشات`)}</h1>
            <p className="mt-2 text-[13px] text-muted-foreground">{data.packageName[language]} · {tr(`${data.screens} screens · ${data.weeks} week(s) from`, `${data.screens} شاشات · ${data.weeks} أسبوع من`)} {formatWeek(data.startWeek, language)}</p>
            <div className="mt-5"><CreativePreview creative={data.creative} /></div>
            <div className="mt-5"><FeeTable fees={data.fees} /></div>
            {data.status === "pending" ? (
              <div className="mt-6 space-y-3">
                <div><Label htmlFor="approver-name">{tr("Your name", "اسمك")}</Label><input id="approver-name" className="field" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></div>
                <p className="text-[11px] text-muted-foreground">{tr("Nothing is booked or charged until you approve. Your name is saved with your answer.", "لا يتم الحجز أو الدفع قبل موافقتك. يُحفظ اسمك مع ردك.")} {tr("This link expires", "ينتهي هذا الرابط")} {formatDateTime(data.expiresAt, language)}.</p>
                {error && <Notice tone="error">{error}</Notice>}
                <div className="flex gap-2">
                  <Button onClick={() => submit("approve")} disabled={decide.isPending || name.trim().length < 2} testId="button-approve-link"><Check size={14} />{tr("Approve", "موافقة")}</Button>
                  <Button variant="danger" onClick={() => submit("decline")} disabled={decide.isPending || name.trim().length < 2}><X size={14} />{tr("Decline", "رفض")}</Button>
                </div>
              </div>
            ) : (
              <div className="mt-6">
                <Notice tone={data.status === "approved" ? "success" : "info"}>
                  {data.status === "approved" && tr(`Approved by ${data.decidedByLabel ?? ""}. Thank you.`, `تمت الموافقة من ${data.decidedByLabel ?? ""}. شكرًا لك.`)}
                  {data.status === "declined" && tr("You declined this campaign. Nothing was booked.", "رفضت هذه الحملة. لم يتم حجز أي شيء.")}
                  {data.status === "expired" && tr("This link has expired. Ask the sender for a new one.", "انتهت صلاحية هذا الرابط. اطلب رابطًا جديدًا من المرسل.")}
                  {data.status === "superseded" && tr("A newer link was sent for this order. Please use that one.", "أُرسل رابط أحدث لهذا الطلب. يرجى استخدامه.")}
                </Notice>
              </div>
            )}
          </Card>
        )}
      </div>
    </main>
  );
}
