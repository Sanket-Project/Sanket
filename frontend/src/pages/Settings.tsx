import { PageHeader } from "@/components/ui/PageHeader";
import { lazy, Suspense, useState, type FormEvent } from "react";
import { useSearchParams, Link, Navigate } from "react-router";
import {
  User,
  Building2,
  Globe,
  Bell,
  Save,
  Lock,
  Mail,
  ShieldCheck,
  Check,
  ShieldCheck as AdminIcon,
  Users,
} from "@/components/ui/icons";
import toast from "react-hot-toast";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { QueryBoundary } from "@/components/ui/StateViews";
import { Spinner } from "@/components/ui/Spinner";
import { Tabs } from "@/components/ui/Tabs";
import { useAuthStore } from "@/stores/auth";
import { useIndustryContext } from "@/hooks/useIndustryContext";
import { industryDisplay } from "@/utils/colors";
import { FocusProfileCard } from "@/components/settings/FocusProfileCard";
import { NetworkCard } from "@/components/settings/NetworkCard";
import { TeamPanel } from "@/components/settings/TeamPanel";
import { AISettings } from "@/components/ai/AISettings";
import { CommunicationPreferences } from "@/components/ai/CommunicationPreferences";
import { RELEASE_ADMIN_ROLES } from "@/config/navigation";

// Loaded only when an owner or admin opens the tab: it carries its own UI kit.
const ReleaseAdminConsole = lazy(() =>
  import("@/pages/ReleaseAdmin").then((m) => ({ default: m.ReleaseAdminConsole }))
);

// ── Types ────────────────────────────────────────────────────────────────────

type Tab = "profile" | "workspace" | "team" | "industry" | "network" | "notifications" | "admin";

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "profile", label: "Profile", icon: <User size={15} /> },
  { id: "workspace", label: "Workspace", icon: <Building2 size={15} /> },
  { id: "team", label: "Team", icon: <Users size={15} /> },
  { id: "industry", label: "Industry", icon: <Globe size={15} /> },
  { id: "network", label: "Network", icon: <Building2 size={15} /> },
  { id: "notifications", label: "Notifications", icon: <Bell size={15} /> },
  { id: "admin", label: "Administration", icon: <AdminIcon size={15} /> },
];

// ── Notification preferences (stored in this browser; no backend reads them) ──
type NotifPrefs = {
  forecast_ready: boolean;
  shortage_alert: boolean;
  batch_expiry: boolean;
  weekly_digest: boolean;
};

const DEFAULT_PREFS: NotifPrefs = {
  forecast_ready: true,
  shortage_alert: true,
  batch_expiry: true,
  weekly_digest: false,
};

function loadPrefs(): NotifPrefs {
  try {
    const raw = localStorage.getItem("sanket.notif.prefs");
    if (raw) return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<NotifPrefs>) };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_PREFS };
}

function savePrefs(prefs: NotifPrefs) {
  try {
    localStorage.setItem("sanket.notif.prefs", JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

// One column on small screens, two from lg; cards keep their own height.
const PANEL_GRID = "grid grid-cols-1 items-start gap-4 lg:grid-cols-2";
const FULL_WIDTH = "lg:col-span-2";

// ── Row helper ───────────────────────────────────────────────────────────────

const Row = ({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) => (
  <div className="space-y-1">
    <dt className="t-label">{label}</dt>
    <dd className="text-content font-medium">{value}</dd>
    {hint && <p className="text-xs text-content-subtle">{hint}</p>}
  </div>
);

// ── Toggle helper ────────────────────────────────────────────────────────────

const Toggle = ({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) => (
  <div className="flex items-center justify-between gap-2 py-3 border-b border-line last:border-0">
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-content cursor-pointer">
        {label}
      </label>
      <p className="text-xs text-content-subtle mt-0.5">{description}</p>
    </div>
    <button
      id={id}
      role="switch"
      type="button"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-base ease-standard focus-ring ${
        checked ? "bg-accent" : "bg-surface-3"
      }`}
    >
      <span className="sr-only">{checked ? "On" : "Off"}</span>
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-surface shadow-lg ring-0 transition-transform duration-base ease-standard ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  </div>
);

// ── Profile Tab ──────────────────────────────────────────────────────────────

const ProfileTab = () => {
  const { userId, tenantId, role, email, fullName } = useAuthStore();
  const [displayName, setDisplayName] = useState(fullName ?? "");
  const [saving, setSaving] = useState(false);

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      // Update Firebase display name if available
      const { firebaseAuth, firebaseEnabled } = await import("@/lib/firebase");
      if (firebaseEnabled && firebaseAuth?.currentUser) {
        const { updateProfile } = await import("firebase/auth");
        await updateProfile(firebaseAuth.currentUser, { displayName });
        toast.success("Display name updated");
      } else {
        // Dev mode — optimistic update only
        toast.success("Display name saved");
      }
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? "Failed to update name");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={PANEL_GRID}>
      {/* Avatar + name */}
      <Card title="Display Name">
        <form onSubmit={handleSaveName} className="space-y-2" aria-label="Update display name">
          <div className="flex items-center gap-2 mb-4">
            {/* Avatar initials */}
            <div
              className="h-16 w-16 rounded-2xl bg-gradient-accent flex items-center justify-center shadow-lg shrink-0"
              aria-hidden="true"
            >
              <span className="text-2xl font-bold text-accent-fg">
                {(displayName || email || "?")[0].toUpperCase()}
              </span>
            </div>
            <div>
              <p className="font-semibold text-content text-sm">{email ?? "—"}</p>
              <Badge variant="primary" className="mt-1">
                {role ?? "user"}
              </Badge>
            </div>
          </div>

          <Input
            id="display-name"
            label="Display name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            icon={<User size={14} className="text-content-subtle" aria-hidden="true" />}
            placeholder="Your full name"
            aria-required="false"
          />

          <div className="flex justify-end">
            <Button type="submit" loading={saving} icon={<Save size={14} />} size="sm">
              Save name
            </Button>
          </div>
        </form>
      </Card>

      {/* Account details */}
      <Card title="Account Details">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Row
            label="Email address"
            value={
              <span className="flex items-center gap-1.5">
                <Mail size={13} className="text-content-subtle shrink-0" aria-hidden="true" />
                {email ?? "—"}
              </span>
            }
            hint="Managed by your identity provider."
          />
          <Row
            label="User ID"
            value={
              <code className="font-mono text-xs text-content-muted-subtle bg-surface-2 px-1.5 py-0.5 rounded border border-line">
                {userId ?? "—"}
              </code>
            }
          />
          <Row
            label="Tenant ID"
            value={
              <code className="font-mono text-xs text-content-muted-subtle bg-surface-2 px-1.5 py-0.5 rounded border border-line">
                {tenantId ?? "—"}
              </code>
            }
          />
          <Row
            label="Role"
            value={
              <span className="flex items-center gap-1.5">
                <ShieldCheck size={13} className="text-accent shrink-0" aria-hidden="true" />
                <Badge variant="primary">
                  {role ?? "—"}
                </Badge>
              </span>
            }
          />
        </dl>
      </Card>

      {/* Password */}
      <Card title="Password & Security">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <p className="text-sm font-semibold text-content">
              Password reset
            </p>
            <p className="text-xs text-content-subtle mt-0.5">
              We'll send a secure reset link to your email address.
            </p>
          </div>
          <Link to="/forgot-password">
            <Button variant="secondary" icon={<Lock size={14} />} size="sm">
              Send reset link
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
};

// ── Workspace Tab ────────────────────────────────────────────────────────────

const WorkspaceTab = () => {
  const { tenantId, role, industry } = useAuthStore();

  return (
    <>
      <Card title="Workspace Details">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Row
            label="Tenant ID"
            value={
              <code className="font-mono text-xs text-content-muted-subtle bg-surface-2 px-1.5 py-0.5 rounded border border-line">
                {tenantId ?? "—"}
              </code>
            }
            hint="Unique workspace identifier. Immutable."
          />
          <Row
            label="Account role"
            value={
              <Badge variant="primary">
                {role ?? "—"}
              </Badge>
            }
          />
          <Row
            label="Default industry"
            value={
              industry ? (
                <span className="font-bold capitalize text-content">
                  {industryDisplay[industry] ?? industry}
                </span>
              ) : (
                "—"
              )
            }
            hint="Set by workspace configuration."
          />
        </dl>
      </Card>

      <Card title="Subscription">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <p className="text-sm text-content-muted-subtle">
            Manage your plan, billing email, and payment method.
          </p>
          <Link to="/workspace/billing">
            <Button variant="secondary" size="sm">
              Go to Billing
            </Button>
          </Link>
        </div>
      </Card>
    </>
  );
};

// ── Industry Tab ─────────────────────────────────────────────────────────────

const IndustryTab = () => {
  const context = useIndustryContext();

  // No "Available Industries" list here any more. It showed all five, labelled
  // "enabled for this workspace", which was both untrue and the wrong thing to
  // show: a workspace has exactly one industry and cannot move to another.
  return (
    <div className={PANEL_GRID}>
      <FocusProfileCard />

      <QueryBoundary query={context} errorTitle="Couldn't load the workspace industry" retryLabel="Retry industry">
        {(ctx) => (
        <Card
          title="Workspace Industry"
          description="Set when this workspace was created; every member shares it"
        >
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Row label="Code" value={<code className="font-mono text-xs">{ctx.code}</code>} />
            <Row
              label="Display Name"
              value={<span className="font-semibold">{ctx.display_name}</span>}
            />
            <Row label="Forecast Horizon" value={`${ctx.default_horizon_weeks} weeks`} />
            <Row
              label="Audit Level"
              value={
                <Badge variant={ctx.is_gxp ? "success" : "default"}>{ctx.audit_level}</Badge>
              }
            />
            <div className="sm:col-span-2">
              <Row
                label="Forecasting approaches in the catalogue"
                value={
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    <p className="w-full text-xs text-content-muted">
                      Not a list of what is running: forecasts come from Chronos zero-shot until a
                      model is trained on this workspace&apos;s data. Each forecast states the model used.
                    </p>
                    {ctx.forecast_models.map((m) => (
                      <Badge key={m} variant="info">
                        {m}
                      </Badge>
                    ))}
                  </div>
                }
              />
            </div>
            <div className="sm:col-span-2">
              <Row
                label="Optimisation approaches in the catalogue"
                value={
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {ctx.optimization_models.map((m) => (
                      <Badge key={m}>{m}</Badge>
                    ))}
                  </div>
                }
              />
            </div>
          </dl>
        </Card>
        )}
      </QueryBoundary>
    </div>
  );
};

// ── Notifications Tab ────────────────────────────────────────────────────────

const NotificationsTab = () => {
  const [prefs, setPrefs] = useState<NotifPrefs>(loadPrefs);
  const [saved, setSaved] = useState(false);

  const toggle = (key: keyof NotifPrefs) => (val: boolean) => {
    const next = { ...prefs, [key]: val };
    setPrefs(next);
    savePrefs(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <>
      <Card title="Email Notifications" description="Saved in this browser. Nothing here changes what the server sends.">
        <div role="group" aria-label="Email notification preferences">
          <Toggle
            id="notif-forecast"
            label="Forecast ready"
            description="Get notified when a new forecast run completes."
            checked={prefs.forecast_ready}
            onChange={toggle("forecast_ready")}
          />
          <Toggle
            id="notif-shortage"
            label="Shortage alerts"
            description="Immediate alert when a shortage risk is detected."
            checked={prefs.shortage_alert}
            onChange={toggle("shortage_alert")}
          />
          <Toggle
            id="notif-expiry"
            label="Batch expiry warnings"
            description="Reminder when batches are within 30 days of expiry."
            checked={prefs.batch_expiry}
            onChange={toggle("batch_expiry")}
          />
        </div>
        {saved && (
          <p
            className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold mt-3 flex items-center gap-1"
            role="status"
            aria-live="polite"
          >
            <Check size={12} aria-hidden="true" /> Preferences saved
          </p>
        )}
      </Card>
    </>
  );
};

// ── Main Settings Page ───────────────────────────────────────────────────────

const PANELS: Record<Tab, React.ReactNode> = {
  profile: <ProfileTab />,
  workspace: <div className={PANEL_GRID}><WorkspaceTab /><div className={FULL_WIDTH}><AISettings /></div></div>,
  team: <TeamPanel />,
  industry: <IndustryTab />,
  network: <NetworkCard />,
  notifications: <div className={PANEL_GRID}><CommunicationPreferences /><NotificationsTab /></div>,
  admin: <Suspense fallback={<Spinner />}><ReleaseAdminConsole /></Suspense>,
};

/** /workspace/admin was Release admin's own page; it now lives in Settings > Administration. */
export function LegacyReleaseAdminRedirect() {
  const [searchParams] = useSearchParams();
  const view = searchParams.get("view");
  const next = new URLSearchParams({ tab: "admin", ...(view ? { view } : {}) });
  return <Navigate replace to={`/workspace/settings?${next.toString()}`} />;
}

export const SettingsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);
  // Team and Administration are for workspace owners and admins; the server enforces the same rule.
  const manages = role !== null && RELEASE_ADMIN_ROLES.includes(role);
  const tabs = TABS.filter((tab) => (tab.id !== "admin" && tab.id !== "team") || manages);
  const requested = searchParams.get("tab") as Tab | null;
  const activeTab = tabs.some((tab) => tab.id === requested) ? (requested as Tab) : "profile";

  // Only the Administration tab has a sub-view (?view=jobs); other tabs drop it.
  const setTab = (tab: Tab) => {
    setSearchParams({ tab }, { replace: true });
  };

  return (
    <div className="space-y-3">
      <PageHeader title="Settings" description="Manage your profile, workspace, team, and notification preferences." />

      <Tabs<Tab>
        label="Settings sections"
        activation="automatic"
        value={activeTab}
        onChange={setTab}
        tabs={tabs.map((tab) => ({
          value: tab.id,
          label: <span className="inline-flex items-center gap-1.5"><span aria-hidden="true">{tab.icon}</span>{tab.label}</span>,
          content: PANELS[tab.id],
        }))}
      />
    </div>
  );
};
