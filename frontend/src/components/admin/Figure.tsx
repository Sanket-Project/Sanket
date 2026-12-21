import type { ReactNode } from "react";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Text } from "@astryxdesign/core/Text";
import { formatUtcTime } from "./format";

export const NOT_AVAILABLE = "Not available";

/**
 * One number on a console page, with what it counts, over which window, and where it
 * comes from. A missing value says so and why; it never shows as 0.
 */
export function Figure({ label, value, unit, window, source, unavailableReason }: {
  label: string;
  value: ReactNode | null;
  unit?: string;
  window?: string;
  source: ReactNode;
  unavailableReason?: string | null;
}) {
  const missing = value === null || value === undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Text type="label" color="secondary">{label}</Text>
      {missing ? (
        <>
          <Text type="large" weight="semibold">{NOT_AVAILABLE}</Text>
          {unavailableReason && <Text type="supporting">{unavailableReason}</Text>}
        </>
      ) : (
        <span className="flex flex-wrap items-baseline gap-x-1.5">
          <Text type="display-3" weight="semibold">{value}</Text>
          {unit && <Text type="supporting">{unit}</Text>}
        </span>
      )}
      {window && <Text type="supporting">{window}</Text>}
      <Collapsible defaultIsOpen={false} trigger={<Text type="supporting">Where this comes from</Text>}>
        <Text type="supporting" as="p">{source}</Text>
      </Collapsible>
    </div>
  );
}

/** "As of 14:05 UTC": when the server read the numbers on this page. */
export function ObservedAt({ at }: { at: string }) {
  return (
    <Text type="supporting">
      <time dateTime={at}>{`As of ${formatUtcTime(at)}`}</time>
    </Text>
  );
}
