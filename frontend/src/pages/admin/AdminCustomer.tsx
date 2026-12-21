import type { ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { adminApi, adminKeys, type TenantDetail } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { humanize, industryLabel, TENANT_STATUS_LABEL } from "@/components/admin/labels";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { IntegrationsTab } from "./customer/IntegrationsTab";
import { OverviewTab } from "./customer/OverviewTab";
import { SignalsTab } from "./customer/SignalsTab";
import { UsersTab } from "./customer/UsersTab";

/** The tabs built so far, in order. A tab appears only once it works. */
const TABS = [
  { value: "overview", label: "Overview" },
  { value: "users", label: "Users" },
  { value: "integrations", label: "Integrations" },
  { value: "signals", label: "Signals" },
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
    case "integrations":
      return <IntegrationsTab tenantId={id} />;
    case "signals":
      return <SignalsTab tenantId={id} />;
  }
}

/** One customer: who they are, then a tab per part of their workspace. The tab lives in the URL. */
export function AdminCustomerPage() {
  const { id = "", tab = "overview" } = useParams();
  const navigate = useNavigate();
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
      {(detail) => (
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={1} className="t-page">{detail.profile.display_name}</Heading>
            <Text type="supporting">
              {`${industryLabel(detail.profile.industry)} · ${statusLabel(detail.profile.status)}`}
            </Text>
          </VStack>
          <TabList
            value={tab}
            onChange={(next) => navigate(tabPath(detail.profile.id, next))}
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
      )}
    </AdminQuery>
  );
}
