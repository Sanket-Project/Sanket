import { useEffect, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { adminKeys } from "@/api/admin";
import { SUPPORT_NEEDED } from "./AdminQuery";
import { isExpired, useSupport } from "./supportSession";

/**
 * Stands in for gated content. `refused` means the server just said no session is active
 * while the page thought one was, so the page's session state is re-read.
 */
export function SupportPrompt({ refused = false, onAction }: { refused?: boolean; onAction?: () => void }) {
  const { tenantId, canOpen, showForm } = useSupport();
  const client = useQueryClient();
  useEffect(() => {
    if (refused && tenantId) void client.invalidateQueries({ queryKey: adminKeys.support(tenantId) });
  }, [refused, tenantId, client]);

  return (
    <VStack gap={2} className="rounded-lg border border-dashed border-line p-4">
      <Text as="p">{SUPPORT_NEEDED}</Text>
      {canOpen ? (
        <span>
          <Button
            label="Open a support session"
            size="sm"
            onClick={() => {
              onAction?.();
              showForm();
            }}
          />
        </span>
      ) : (
        <Text type="supporting" as="p">Your role cannot open support sessions.</Text>
      )}
    </VStack>
  );
}

/** Renders gated content only inside the caller's own support session. */
export function Gated({ children, onAction }: { children: ReactNode; onAction?: () => void }) {
  const { session } = useSupport();
  return session && !isExpired(session) ? <>{children}</> : <SupportPrompt onAction={onAction} />;
}
