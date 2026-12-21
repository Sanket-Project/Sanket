import { useId, type ReactNode } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { NONE_YET } from "@/components/admin/format";

/**
 * A titled table on a customer tab. An empty table reads "None yet" under its title, and
 * a wide one scrolls inside its own region so the page never scrolls sideways.
 */
export function TableSection({ title, isEmpty, children }: { title: string; isEmpty: boolean; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2">
      <Heading level={2} id={headingId}>{title}</Heading>
      {isEmpty ? (
        <Text type="supporting">{NONE_YET}</Text>
      ) : (
        <div
          role="region"
          aria-label={`${title} table`}
          tabIndex={0}
          className="focus-ring overflow-x-auto rounded-lg border border-line"
        >
          {children}
        </div>
      )}
    </section>
  );
}
