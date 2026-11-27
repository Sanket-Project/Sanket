import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "@/components/ui/icons";

/** The "go deeper" link every dashboard card ends with, pinned to the card's bottom edge. */
export function CardLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <div className="mt-auto pt-4">
      <Link to={to} className="focus-ring inline-flex items-center gap-1 rounded text-xs font-semibold text-accent underline-offset-2 hover:underline">
        {children}<ArrowRight size={13} aria-hidden="true" />
      </Link>
    </div>
  );
}
