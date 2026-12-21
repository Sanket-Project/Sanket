import { useId } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { VStack } from "@astryxdesign/core/Stack";
import type { CustomerRow, TenantDetail, TenantProfile } from "@/api/admin";
import { Figure, ObservedAt } from "@/components/admin/Figure";
import { formatCount, formatUtcDate, formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { HealthBadge } from "@/components/admin/HealthBadge";
import {
  ACCOUNT_KIND_LABEL,
  humanize,
  industryLabel,
  labelFor,
  MODEL_STATUS_LABEL,
  TENANT_STATUS_LABEL,
} from "@/components/admin/labels";
import { UnavailableState } from "@/components/ui/StateViews";

const DIRECTORY = "The platform directory, read through the platform read role.";

const limitText = (limit: number | null) => (limit === null ? "No limit" : formatCount(limit));
const usedOf = (used: number | null, limit: number | null) =>
  used === null ? null : `${formatCount(used)} of ${limit === null ? "no limit" : formatCount(limit)}`;
const dateOrNone = (iso: string | null) => (iso ? formatUtcDate(iso) : NONE_YET);
const dateTimeOrNone = (iso: string | null) => (iso ? formatUtcDateTime(iso) : NONE_YET);

function onboardingText(profile: TenantProfile): string {
  if (!profile.onboarding_status) return NONE_YET;
  return humanize(profile.onboarding_status);
}

function ProfileList({ profile }: { profile: TenantProfile }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <Heading level={2} id={headingId}>Profile</Heading>
      <MetadataList columns="multi">
        <MetadataListItem label="Workspace slug">{profile.slug}</MetadataListItem>
        <MetadataListItem label="Workspace id">{profile.id}</MetadataListItem>
        <MetadataListItem label="Kind">{labelFor(ACCOUNT_KIND_LABEL, profile.account_kind)}</MetadataListItem>
        <MetadataListItem label="Industry">{industryLabel(profile.industry)}</MetadataListItem>
        <MetadataListItem label="Status">
          {TENANT_STATUS_LABEL[profile.status as keyof typeof TENANT_STATUS_LABEL] ?? humanize(profile.status)}
        </MetadataListItem>
        <MetadataListItem label="Tier">{humanize(profile.tier)}</MetadataListItem>
        <MetadataListItem label="Created">{formatUtcDate(profile.created_at)}</MetadataListItem>
        <MetadataListItem label="Trial ends">{profile.trial_ends_at ? formatUtcDate(profile.trial_ends_at) : "No trial"}</MetadataListItem>
        <MetadataListItem label="Contract ends">
          {profile.contract_ends_at ? formatUtcDate(profile.contract_ends_at) : "No contract"}
        </MetadataListItem>
        <MetadataListItem label="User limit">{limitText(profile.max_users)}</MetadataListItem>
        <MetadataListItem label="SKU limit">{limitText(profile.max_skus)}</MetadataListItem>
        <MetadataListItem label="Onboarding">{onboardingText(profile)}</MetadataListItem>
        <MetadataListItem label="Onboarding finished">
          {dateTimeOrNone(profile.onboarding_completed_at)}
        </MetadataListItem>
      </MetadataList>
    </section>
  );
}

function SummaryFigures({ summary, profile }: { summary: CustomerRow; profile: TenantProfile }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Figure
        label="Users"
        value={usedOf(summary.users_active, profile.max_users)}
        unit="active"
        window="Now"
        source={`Active members against the workspace's user limit. ${DIRECTORY}`}
        unavailableReason="The directory could not count this workspace's users."
      />
      <Figure
        label="Active SKUs"
        value={usedOf(summary.active_skus, profile.max_skus)}
        window="Now"
        source={`SKUs marked active against the workspace's SKU limit. ${DIRECTORY}`}
        unavailableReason="The directory could not count this workspace's SKUs."
      />
      <Figure
        label="Plan"
        value={summary.plan_name ?? "No plan"}
        window={summary.period_end ? `Period ends ${formatUtcDate(summary.period_end)}` : undefined}
        source={`The workspace's current subscription. ${DIRECTORY}`}
      />
      <Figure
        label="Model"
        value={MODEL_STATUS_LABEL[summary.model_status]}
        source={`Whether forecasts use a promoted model or the native Chronos\u20112 model. ${DIRECTORY}`}
      />
      <Figure
        label="Last sign-in"
        value={dateTimeOrNone(summary.last_login_at)}
        source={`The latest sign-in by any member. ${DIRECTORY}`}
      />
      <Figure
        label="Last sale"
        value={dateOrNone(summary.last_sale_at)}
        source={`The newest sale in the workspace's sales history. ${DIRECTORY}`}
      />
      <Figure
        label="Last forecast"
        value={dateTimeOrNone(summary.last_forecast_at)}
        source={`The newest completed forecast run. ${DIRECTORY}`}
      />
    </div>
  );
}

/** Who the customer is (always), and how they are doing (when the read role can tell). */
export function OverviewTab({ detail }: { detail: TenantDetail }) {
  const { profile, summary } = detail;
  return (
    <VStack gap={6}>
      {summary ? (
        <VStack gap={4}>
          <VStack gap={1}>
            <HealthBadge badge={summary.badge} />
            {detail.observed_at && <ObservedAt at={detail.observed_at} />}
          </VStack>
          <SummaryFigures summary={summary} profile={profile} />
        </VStack>
      ) : (
        <UnavailableState
          title="Customer summary"
          reason={detail.summary_unavailable_reason ?? "This workspace summary is currently unavailable."}
        />
      )}
      <ProfileList profile={profile} />
    </VStack>
  );
}
