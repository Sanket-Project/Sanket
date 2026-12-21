import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@astryxdesign/core/Button";
import type { SupportSession } from "@/api/admin";
import { forgetGatedData } from "./supportSession";

const two = (n: number) => String(n).padStart(2, "0");

/** 125 s → "02:05"; minutes keep counting past 59 ("119:59"). */
function mmss(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

function secondsLeft(expiresAt: string): number {
  return (new Date(expiresAt).getTime() - Date.now()) / 1000;
}

/**
 * Says, in every view of the customer, that the operator is looking at their data and for how
 * long. At expiry it says so and drops every gated answer, so nothing it unlocked lingers.
 */
export function SupportBanner({ session, workspaceName, onEnd, isEnded = false, isEnding = false }: {
  session: SupportSession;
  workspaceName: string;
  onEnd: () => void;
  isEnded?: boolean;
  isEnding?: boolean;
}) {
  const client = useQueryClient();
  const [left, setLeft] = useState(() => secondsLeft(session.expires_at));
  const forgotten = useRef<string | null>(null);
  const expired = left <= 0;

  useEffect(() => {
    setLeft(secondsLeft(session.expires_at));
    if (isEnded) return;
    const timer = window.setInterval(() => setLeft(secondsLeft(session.expires_at)), 1000);
    return () => window.clearInterval(timer);
  }, [session.expires_at, isEnded]);

  useEffect(() => {
    if (expired && forgotten.current !== session.session_id) {
      forgotten.current = session.session_id;
      forgetGatedData(client, session.tenant_id, { ended: true });
    }
  }, [expired, session.session_id, session.tenant_id, client]);

  const ended = isEnded || expired;
  return (
    <div
      role="region"
      aria-label="Support mode"
      className={`sticky top-14 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2 ${
        ended ? "border-line bg-surface-2" : "border-amber-300 bg-amber-50 text-amber-950"
      }`}
    >
      {ended ? (
        <p role="status" className="t-body font-medium">Support session ended</p>
      ) : (
        <>
          <p className="t-body font-semibold">{`SUPPORT MODE · ${workspaceName} · ends in ${mmss(left)}`}</p>
          <Button label={isEnding ? "Ending" : "End session"} size="sm" isDisabled={isEnding} onClick={onEnd} />
        </>
      )}
    </div>
  );
}
