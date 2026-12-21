import { PageHeader } from "@/components/ui/PageHeader";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AlertTriangle, MessageCircle, Plus, Send, Trash2 } from "@/components/ui/icons";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { notificationsApi, type WhatsAppConfig, type WhatsAppRecipient } from "@/api/notifications";
import { buyingSheetApi, type BuyingSheetSendInput } from "@/api/buyingSheet";
import { useAuthStore } from "@/stores/auth";

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/**
 * WhatsApp digest settings.
 *
 * Most SME owners will never open a dashboard, so the morning message *is* the
 * product for them. The preview pane is deliberately front and centre: it
 * renders the exact body from live data, which is the only way to tune the
 * thresholds without spamming a real phone.
 */
const WhatsAppDigest = () => {
  const industry = useWorkspaceIndustry();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<WhatsAppConfig | null>(null);
  const [newPhone, setNewPhone] = useState("");
  const [newName, setNewName] = useState("");

  const config = useQuery({
    queryKey: ["whatsapp-config"],
    queryFn: notificationsApi.getWhatsApp,
  });
  const { data } = config;

  const digest = useQuery({
    queryKey: ["whatsapp-preview", industry],
    queryFn: notificationsApi.previewDigest,
  });
  const { data: preview } = digest;

  useEffect(() => {
    if (data?.config && draft === null) setDraft(data.config);
  }, [data, draft]);

  const save = useMutation({
    mutationFn: notificationsApi.updateWhatsApp,
    onSuccess: (res) => {
      setDraft(res.config);
      queryClient.invalidateQueries({ queryKey: ["whatsapp-config"] });
      toast.success("Saved");
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const sendTest = useMutation({
    mutationFn: () => notificationsApi.sendTest({ confirm: true }),
    onSuccess: (res) => {
      if (res.sent) toast.success("Digest sent");
      else {
        const err = res.results?.find((r) => !r.success)?.error;
        toast.error(err ?? "Not delivered — see the delivery status above");
      }
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const header = (
    <PageHeader
      eyebrow={<><MessageCircle size={14} aria-hidden="true" /> WhatsApp</>}
      title="The morning digest"
      description="One message a day with what to order and what it is worth. No dashboard required."
    />
  );

  if (!data || !draft) {
    return (
      <div className="space-y-3">
        {header}
        <QueryBoundary query={config} loading={<LoadingState variant="card" label="Loading digest settings" />} errorTitle="Couldn't load digest settings" retryLabel="Retry digest settings">
          {() => null}
        </QueryBoundary>
      </div>
    );
  }

  const set = <K extends keyof WhatsAppConfig>(key: K, value: WhatsAppConfig[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  const addRecipient = () => {
    const phone = newPhone.trim();
    if (!phone) return;
    const next: WhatsAppRecipient = { phone, name: newName.trim() || null, role: null };
    set("recipients", [...draft.recipients, next]);
    setNewPhone("");
    setNewName("");
  };

  const removeRecipient = (phone: string) =>
    set("recipients", draft.recipients.filter((r) => r.phone !== phone));

  const dirty = JSON.stringify(draft) !== JSON.stringify(data.config);

  return (
    <div className="space-y-3">
      {header}

      {!data.delivery.configured && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-500" />
          <div>
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
              Delivery is not connected yet
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              {data.delivery.detail} Everything else works — the digest below is built from your live
              data, so you can tune it now and switch delivery on when the API credentials land.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-3">
          <Card title="Recipients" description="Owners and buyers who should get the digest.">
            <div className="space-y-2">
              {draft.recipients.length === 0 && (
                <p className="text-sm text-content-subtle">No numbers added yet.</p>
              )}
              {draft.recipients.map((r) => (
                <div
                  key={r.phone}
                  className="flex items-center justify-between rounded-xl border border-line bg-surface-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold text-content">{r.phone}</p>
                    {r.name && <p className="truncate text-xs text-content-subtle">{r.name}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeRecipient(r.phone)}
                    className="focus-ring shrink-0 rounded-lg p-1.5 text-content-subtle transition-colors duration-fast ease-standard hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                    aria-label={`Remove ${r.phone}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-end gap-2">
              <div className="min-w-[150px] flex-1">
                <Input
                  name="whatsapp-phone"
                  label="Phone"
                  placeholder="98765 43210"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                />
              </div>
              <div className="min-w-[130px] flex-1">
                <Input
                  name="whatsapp-name"
                  label="Name (optional)"
                  placeholder="Rajesh"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <Button variant="secondary" icon={<Plus size={15} />} onClick={addRecipient}>
                Add
              </Button>
            </div>
            <p className="mt-2 text-xs text-content-subtle">
              Indian numbers can be entered any way you like — +91 is added automatically.
            </p>
          </Card>

          <Card title="When and what" description="Tuning that decides whether people keep reading.">
            <div className="space-y-2.5">
              <label className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-content">Send the daily digest</p>
                  <p className="text-xs text-content-subtle">
                    Skipped automatically on days with nothing to act on.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => set("enabled", e.target.checked)}
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </label>

              <Select
                label="Send at"
                value={String(draft.send_hour)}
                onChange={(e) => set("send_hour", Number(e.target.value))}
                options={HOURS.map((h) => ({ value: String(h), label: `${String(h).padStart(2, "0")}:00 ${draft.timezone}` }))}
              />

              <div>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium text-content-muted">Minimum confidence</span>
                  <span className="font-semibold tabular-nums">{draft.min_confidence}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={draft.min_confidence}
                  onChange={(e) => set("min_confidence", Number(e.target.value))}
                  aria-label="Minimum confidence"
                  className="mt-2 w-full accent-[var(--accent)]"
                />
                <p className="mt-1 text-xs text-content-subtle">
                  Recommendations below this score stay in the app rather than on someone's phone.
                </p>
              </div>

              <div>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium text-content-muted">Items per message</span>
                  <span className="font-semibold tabular-nums">{draft.max_items}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={20}
                  step={1}
                  value={draft.max_items}
                  onChange={(e) => set("max_items", Number(e.target.value))}
                  aria-label="Items per message"
                  className="mt-2 w-full accent-[var(--accent)]"
                />
              </div>

              <label className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-content">Include open shortage alerts</span>
                <input
                  type="checkbox"
                  checked={draft.include_alerts}
                  onChange={(e) => set("include_alerts", e.target.checked)}
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </label>
            </div>

            <div className="mt-6 flex gap-2">
              <Button loading={save.isPending} disabled={!dirty} onClick={() => save.mutate(draft)}>
                Save settings
              </Button>
              <Button
                variant="secondary"
                icon={<Send size={15} />}
                loading={sendTest.isPending}
                disabled={draft.recipients.length === 0}
                onClick={() => sendTest.mutate()}
              >
                Send me today's digest
              </Button>
            </div>
          </Card>
        </div>

        <Card
          title="Preview"
          description="Rendered from your live data — exactly what would be sent."
          action={
            preview && (
              <Badge variant={preview.would_send ? "success" : "default"}>
                {preview.characters} chars
              </Badge>
            )
          }
        >
          {preview ? (
            <div className="rounded-2xl bg-surface-3 p-4">
              <div className="max-w-[85%] rounded-2xl rounded-tl-md bg-surface px-3.5 py-2.5 shadow-sm">
                <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-content">
                  {preview.body}
                </pre>
                <p className="mt-1.5 text-right text-xs text-content-subtle">
                  {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
            </div>
          ) : digest.isError ? (
            <UnavailableState title="Preview unavailable" reason="The digest could not be built from your data right now." action={<Button variant="secondary" size="sm" onClick={() => void digest.refetch()}>Retry preview</Button>} />
          ) : (
            <LoadingState label="Building the preview" />
          )}

          {preview && !preview.would_send && (
            <p className="mt-3 text-xs leading-relaxed text-content-subtle">
              {preview.digest.empty_reason
                ? preview.digest.empty_reason
                : draft.recipients.length === 0
                  ? "Add a recipient to enable sending."
                  : "Turn the digest on to start sending."}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
};

const emailStateLabel = (state: string) => ({
  sent: "Sent", sending: "Sending — delivery is not yet confirmed", failed: "Not delivered",
  unavailable: "Email is not configured", ambiguous: "Delivery is uncertain; check before sending again",
  pending: "Pending — delivery is not yet confirmed",
}[state] ?? state);

const BuyingSheetEmail = ({ tenantId, userId }: { tenantId: string | null; userId: string | null }) => {
  const queryClient = useQueryClient();
  const queryKey = ["buying-sheet-send", tenantId, userId];
  const config = useQuery({ queryKey, queryFn: buyingSheetApi.getSend });
  const [draft, setDraft] = useState<BuyingSheetSendInput | null>(null);
  const [recipients, setRecipients] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [testStatus, setTestStatus] = useState("");
  const save = useMutation({
    mutationFn: buyingSheetApi.updateSend,
    onSuccess: (res) => {
      queryClient.setQueryData(queryKey, res);
      setDraft(null);
      setRecipients(null);
      setError("");
      toast.success("Email settings saved");
    },
    onError: (e) => setError(getErrorMessage(e)),
  });
  const test = useMutation({
    mutationFn: buyingSheetApi.sendTest,
    onSuccess: (res) => setTestStatus(res.state === "sent"
      ? "Test email sent to your own account address."
      : `Test email was not confirmed sent. ${emailStateLabel(res.state)}.`),
    onError: (e) => setTestStatus(`Test email was not confirmed sent. ${getErrorMessage(e)}`),
  });

  const data = config.data;
  const current = draft ?? data?.config;
  const set = <K extends keyof BuyingSheetSendInput>(key: K, value: BuyingSheetSendInput[K]) => {
    if (current) setDraft({ enabled: current.enabled, recipients: current.recipients,
      send_hour: current.send_hour, timezone: current.timezone, [key]: value });
  };
  const submit = () => {
    if (!current) return;
    const addresses = (recipients ?? current.recipients.join(", ")).split(",").map(v => v.trim()).filter(Boolean);
    if (addresses.length > 5) { setError("Add at most 5 email addresses."); return; }
    if (addresses.some(v => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) {
      setError("Enter valid email addresses separated by commas."); return;
    }
    try { new Intl.DateTimeFormat("en", { timeZone: current.timezone }); }
    catch { setError("Enter a valid timezone, such as Asia/Kolkata."); return; }
    setError("");
    save.mutate({ enabled: current.enabled, recipients: addresses,
      send_hour: current.send_hour, timezone: current.timezone });
  };
  const status = data?.config.last_status;
  return (
    <Card title="Buying sheet email" description="Send procurement today's Excel sheet. If it cannot be built, the email explains why.">
      <QueryBoundary query={config} loading={<LoadingState label="Loading email settings" />} errorTitle="Couldn't load email settings" retryLabel="Retry email settings">
        {() => data && current ? (
          <div className="space-y-2.5">
            {!data.delivery.configured && <p role="status" className="text-sm text-content-muted">{data.delivery.detail}</p>}
            {!data.worker_enabled && <p className="text-sm text-content-muted">Scheduled email is switched off on the server. Ask your operator to enable it after setup.</p>}
            <label className="flex items-center justify-between gap-2 text-sm font-medium text-content">
              Send the daily buying sheet
              <input type="checkbox" checked={current.enabled} onChange={e => set("enabled", e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
            </label>
            <Input label="Email recipients" name="buying-sheet-recipients" value={recipients ?? current.recipients.join(", ")} onChange={e => setRecipients(e.target.value)} hint="Up to 5 addresses, separated by commas." />
            <div className="grid gap-2 sm:grid-cols-2">
              <Select label="Email send hour" value={String(current.send_hour)} onChange={e => set("send_hour", Number(e.target.value))} options={HOURS.map(h => ({ value: String(h), label: `${String(h).padStart(2, "0")}:00` }))} />
              <Input label="Email timezone" name="buying-sheet-timezone" value={current.timezone} onChange={e => set("timezone", e.target.value)} hint="For example, Asia/Kolkata or Europe/London." />
            </div>
            <p className="text-xs text-content-subtle">One attempt each day, at or after this local hour. Failed sends are not retried automatically.</p>
            {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button loading={save.isPending} onClick={submit}>Save email settings</Button>
              <Button variant="secondary" icon={<Send size={15} />} loading={test.isPending} onClick={() => { setTestStatus(""); test.mutate(); }}>Send test email</Button>
            </div>
            <p className="text-xs text-content-subtle">Send test email sends today's sheet only to your own account address.</p>
            {testStatus && <p role="status" className="text-sm text-content">{testStatus}</p>}
            <div className="space-y-1 border-t border-line pt-4 text-sm text-content-muted" aria-live="polite">
              <p>Last attempt: {data.config.last_attempt_on ?? "No attempt yet"}</p>
              <p>Last successful send: {data.config.last_sent_on ?? "None confirmed"}</p>
              <p>{status ? emailStateLabel(typeof status === "string" ? status : status.state) : "No send status yet."}</p>
              {status && typeof status !== "string" && <>
                {status.detail && <p>{status.detail}</p>}
                {status.recipients.map((r, i) => <p key={`${r.recipient}-${i}`} className="break-words">{r.recipient}: {emailStateLabel(r.state)}</p>)}
              </>}
            </div>
          </div>
        ) : null}
      </QueryBoundary>
    </Card>
  );
};

export const NotificationsPage = () => {
  const { role, tenantId, userId } = useAuthStore();
  return <div className="space-y-3">
    <WhatsAppDigest />
    {(role === "owner" || role === "admin") && <BuyingSheetEmail key={`${tenantId}-${userId}`} tenantId={tenantId} userId={userId} />}
  </div>;
};
