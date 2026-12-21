import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { adminApi, adminKeys, type SupportSession, type TenantDetail } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { humanize, industryLabel, TENANT_STATUS_LABEL } from "@/components/admin/labels";
import { useAdminPrincipal } from "@/components/admin/principal";
import { SupportBanner } from "@/components/admin/SupportBanner";
import { SupportSessionForm } from "@/components/admin/SupportSessionForm";
import { forgetGatedData, SupportContext, type SupportState } from "@/components/admin/supportSession";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { ActivityTab } from "./customer/ActivityTab";
import { DataTab } from "./customer/DataTab";
import { IntegrationsTab } from "./customer/IntegrationsTab";
import { OverviewTab } from "./customer/OverviewTab";
import { SignalsTab } from "./customer/SignalsTab";
import { UsersTab } from "./customer/UsersTab";

/** The tabs built so far, in order. A tab appears only once it works. */
const TABS = [
  { value: "overview", label: "Overview" },
  { value: "users", label: "Users" },
  { value: "data", label: "Data" },
  { value: "integrations", label: "Integrations" },
  { value: "signals", label: "Signals" },
  { value: "audit", label: "Activity & audit" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const isTab = (value: string): value is TabValue => TABS.some((t) => t.value === value);

const tabPath = (id: string, tab: string) =>
  tab === "overview" ? `/admin/customers/${id}` : `/admin/customers/${id}/${tab}`;

function statusLabel(status: string): string {
  return TENANT_STATUS_LABEL[status as keyof typeof TENANT_STATUS_LABEL] ?? humanize(status);
}

function TabPanel({ tab, detail }: { tab: TabValue; detail: TenantDetail }): ReactNode {
  const id = detail.profile.id;
  switch (tab) {
    case "overview":
      return <OverviewTab detail={detail} />;
    case "users":
      return <UsersTab tenantId={id} />;
    case "data":
      return <DataTab tenantId={id} />;
    case "integrations":
      return <IntegrationsTab tenantId={id} />;
    case "signals":
      return <SignalsTab tenantId={id} />;
    case "audit":
      return <ActivityTab tenantId={id} />;
  }
}

/**
 * The caller's own support session for this customer. The server's answer decides whether
 * gated reads run; the banner keeps showing the last session so its end is never silent.
 */
function useSupportSession(detail: TenantDetail) {
  const tenantId = detail.profile.id;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: adminKeys.support(tenantId),
    queryFn: ({ signal }) => adminApi.activeSupportSession(tenantId, signal),
  });
  const session = query.data ? query.data.session : detail.support_session;
  const [shown, setShown] = useState<SupportSession | null>(session);
  useEffect(() => {
    if (session && session.session_id !== shown?.session_id) setShown(session);
  }, [session, shown?.session_id]);

  const end = useMutation({
    mutationFn: (sessionId: string) => adminApi.endSupportSession(sessionId),
    onSuccess: () => forgetGatedData(client, tenantId, { ended: true }),
    onError: () => forgetGatedData(client, tenantId),
  });
  return { session, shown, setShown, end };
}

function CustomerView({ detail, tab }: { detail: TenantDetail; tab: string }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const principal = useAdminPrincipal();
  const { profile } = detail;
  const { session, shown, setShown, end } = useSupportSession(detail);
  const canOpen = principal.permissions.includes("support:open");

  const [formOpen, setFormOpen] = useState(false);
  const [focusPending, setFocusPending] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (formOpen && focusPending) {
      reasonRef.current?.focus();
      setFocusPending(false);
    }
  }, [formOpen, focusPending]);
  const showForm = useCallback(() => {
    setFormOpen(true);
    setFocusPending(true);
  }, []);

  const support = useMemo<SupportState>(
    () => ({ tenantId: profile.id, workspaceName: profile.display_name, session, canOpen, showForm }),
    [profile.id, profile.display_name, session, canOpen, showForm],
  );

  return (
    <SupportContext.Provider value={support}>
      <VStack gap={4}>
        {shown && (
          <SupportBanner
            session={shown}
            workspaceName={profile.display_name}
            isEnded={session === null || end.isSuccess}
            isEnding={end.isPending}
            onEnd={() => end.mutate(shown.session_id)}
          />
        )}
        <VStack gap={1}>
          <Heading level={1} className="t-page">{profile.display_name}</Heading>
          <Text type="supporting">{`${industryLabel(profile.industry)} · ${statusLabel(profile.status)}`}</Text>
          <Link
            to={`/admin/audit?tenant=${profile.id}`}
            className="focus-ring w-fit rounded text-sm text-accent hover:underline"
          >
            Console actions on this workspace
          </Link>
        </VStack>
        {canOpen && session === null && (
          <div className="rounded-lg border border-line p-3">
            <Collapsible
              isOpen={formOpen}
              onOpenChange={setFormOpen}
              trigger={<Text weight="medium">Open a support session to see this customer's data</Text>}
            >
              <div className="pt-3">
                <SupportSessionForm
                  tenantId={profile.id}
                  workspaceName={profile.display_name}
                  reasonRef={reasonRef}
                  onOpened={(opened) => {
                    end.reset();
                    client.setQueryData(adminKeys.support(profile.id), { session: opened });
                    setShown(opened);
                    setFormOpen(false);
                  }}
                />
              </div>
            </Collapsible>
          </div>
        )}
        <TabList
          value={tab}
          onChange={(next) => navigate(tabPath(profile.id, next))}
          hasDivider
          aria-label="Customer sections"
        >
          {TABS.map((t) => (
            <Tab key={t.value} value={t.value} label={t.label} />
          ))}
        </TabList>
        {isTab(tab) ? (
          <TabPanel tab={tab} detail={detail} />
        ) : (
          <ErrorState title="Couldn't find this tab" message={`There is no “${tab}” tab.`} />
        )}
      </VStack>
    </SupportContext.Provider>
  );
}

/** One customer: who they are, then a tab per part of their workspace. The tab lives in the URL. */
export function AdminCustomerPage() {
  const { id = "", tab = "overview" } = useParams();
  const query = useQuery({
    queryKey: adminKeys.customer(id),
    queryFn: ({ signal }) => adminApi.customer(id, signal),
    enabled: id !== "",
  });

  return (
    <AdminQuery<TenantDetail>
      query={query}
      title="Customer"
      loading={<LoadingState variant="card" label="Loading customer" />}
    >
      {(detail) => <CustomerView key={detail.profile.id} detail={detail} tab={tab} />}
    </AdminQuery>
  );
}
