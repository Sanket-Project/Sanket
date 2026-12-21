import { useState, type Ref } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { adminApi, adminKeys, classifyAdminError, type SupportSession } from "@/api/admin";

const MIN_REASON = 10;
const MAX_REASON = 500;
const LENGTHS = [15, 30, 60, 120] as const;
const DEFAULT_LENGTH = 60;

function failureText(error: unknown): string {
  const failure = classifyAdminError(error);
  switch (failure.kind) {
    case "unavailable":
      return failure.reason;
    case "other":
      return failure.message;
    case "mfa_required":
      return "Multi-factor authentication is required.";
    case "not_found":
      return "This customer was not found. It may have been removed.";
    case "support_session_required":
      return "The session could not be opened. Try again.";
  }
}

/**
 * Asks why, and for how long, before a time-boxed look at one customer's data. The reason
 * lands in the customer's own audit log, so it is written for them to read.
 */
export function SupportSessionForm({ tenantId, workspaceName, onOpened, reasonRef }: {
  tenantId: string;
  workspaceName: string;
  onOpened?: (session: SupportSession) => void;
  reasonRef?: Ref<HTMLTextAreaElement>;
}) {
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState<number>(DEFAULT_LENGTH);
  const [confirming, setConfirming] = useState(false);
  const trimmed = reason.trim();
  const ready = trimmed.length >= MIN_REASON && trimmed.length <= MAX_REASON;

  const open = useMutation({
    mutationFn: () => adminApi.openSupportSession(tenantId, { reason: trimmed, duration_minutes: minutes }),
    onSuccess: (session) => {
      setConfirming(false);
      setReason("");
      void client.invalidateQueries({ queryKey: adminKeys.support(tenantId) });
      onOpened?.(session);
    },
  });
  const close = () => {
    if (!open.isPending) {
      setConfirming(false);
      open.reset();
    }
  };

  return (
    <VStack gap={3}>
      <TextArea
        ref={reasonRef}
        label="Why do you need to see this customer's data?"
        description="The customer sees this reason in their own audit log."
        value={reason}
        onChange={setReason}
        maxLength={MAX_REASON}
        rows={3}
        isRequired
        width="100%"
      />
      <Selector
        label="Session length"
        value={String(minutes)}
        onChange={(value) => setMinutes(Number(value))}
        options={LENGTHS.map((n) => ({ value: String(n), label: `${n} minutes` }))}
      />
      <span>
        <Button label="Open support session" variant="primary" isDisabled={!ready} onClick={() => setConfirming(true)} />
      </span>
      <Dialog isOpen={confirming} onOpenChange={(isOpen) => { if (!isOpen) close(); }} purpose="form">
        <DialogHeader title="Open a support session?" />
        <VStack gap={4}>
          <Text as="p">
            {`You will see ${workspaceName}'s SKUs, sales, imports, error messages and audit values for ${minutes} minutes. This is recorded in both audit logs.`}
          </Text>
          {open.isError && (
            <div role="alert">
              <Text as="p">{failureText(open.error)}</Text>
            </div>
          )}
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button label="Cancel" onClick={close} isDisabled={open.isPending} />
            <Button
              label={open.isPending ? "Opening" : "Open session"}
              variant="primary"
              isDisabled={open.isPending}
              onClick={() => open.mutate()}
            />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
