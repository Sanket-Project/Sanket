import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Popover } from "@astryxdesign/core/Popover";
import { Text } from "@astryxdesign/core/Text";
import { adminApi, adminKeys, classifyAdminError, type Notification } from "@/api/admin";
import { Bell } from "@/components/ui/icons";
import { ObservedAt } from "./Figure";
import { formatUtcDateTime } from "./format";

export const NOTHING_NEEDS_ATTENTION = "Nothing needs attention.";
const SEVERITY_LABEL: Record<Notification["severity"], string> = {
  critical: "Critical",
  warning: "Warning",
  info: "Info",
};

/** Computed on the server from live state; refreshed every minute. Nothing is stored or marked read. */
export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: adminKeys.notifications,
    queryFn: ({ signal }) => adminApi.notifications(signal),
    refetchInterval: 60_000,
  });
  const attention = query.data?.attention;
  const label = attention === undefined ? "Notifications" : `Notifications (${attention})`;

  let content;
  if (query.data) {
    content =
      query.data.items.length === 0 ? (
        <Text type="supporting" as="p">{NOTHING_NEEDS_ATTENTION}</Text>
      ) : (
        <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto">
          {query.data.items.map((item) => (
            <li key={item.id} className="flex flex-col">
              <Link to={item.href} onClick={() => setOpen(false)} className="focus-ring rounded text-sm font-medium text-content hover:underline">
                {item.title}
              </Link>
              <span className="text-xs text-content-subtle">
                {SEVERITY_LABEL[item.severity]}
                {item.occurred_at ? ` · ${formatUtcDateTime(item.occurred_at)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      );
  } else if (query.isError) {
    const failure = classifyAdminError(query.error);
    content = (
      <Text type="supporting" as="p">
        {failure.kind === "unavailable" ? failure.reason : "Notifications could not be loaded."}
      </Text>
    );
  } else {
    content = <Text type="supporting" as="p">Loading notifications…</Text>;
  }

  return (
    <Popover
      isOpen={open}
      onOpenChange={setOpen}
      label="Notifications"
      placement="below"
      alignment="end"
      width={360}
      content={
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <Text type="label" weight="semibold">Notifications</Text>
            {query.data && <ObservedAt at={query.data.observed_at} />}
          </div>
          {content}
        </div>
      }
    >
      <span className="relative inline-flex">
        <IconButton label={label} variant="ghost" size="sm" icon={<Bell size={18} aria-hidden="true" />} />
        {attention ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-1 -top-1 min-w-4 rounded-full bg-rose-600 px-1 text-center text-[10px] font-semibold leading-4 text-white"
          >
            {attention > 99 ? "99+" : attention}
          </span>
        ) : null}
      </span>
    </Popover>
  );
}
