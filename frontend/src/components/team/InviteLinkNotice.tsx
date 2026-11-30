import { useState } from "react";
import { Copy } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";

/** The invite token is shown once; keep it on screen until the person has it. */
export function InviteLinkNotice({ url, email }: { url: string; email: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-accent/30 bg-accent-soft p-3">
      <label className="block">
        <span className="t-label mb-1 block">Invite link</span>
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-content"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="secondary"
          icon={<Copy size={13} aria-hidden="true" />}
          onClick={() => void copy()}
        >
          Copy link
        </Button>
        <span role="status" className="text-xs text-content-muted">
          {state === "copied" ? "Copied" : state === "failed" ? "Copy failed — select the link and copy it." : ""}
        </span>
      </div>
      <p className="text-xs text-content-subtle">This link is shown once. Send it to {email}.</p>
    </div>
  );
}
