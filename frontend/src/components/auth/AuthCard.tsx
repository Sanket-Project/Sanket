import type { ReactNode } from "react";
import { LogoMark } from "@/components/ui/Logo";

/** The centred card shared by the password pages. */
export const AuthCard = ({ id, children }: { id: string; children: ReactNode }) => (
  <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
    <a
      href={`#${id}`}
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-accent-fg"
    >
      Skip to main content
    </a>
    <main id={id} className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 shadow-sm sm:p-10">
      <div className="mb-8 flex items-center gap-2.5">
        <LogoMark size={36} variant="tile" className="rounded-xl" />
        <span className="font-heading text-lg font-bold tracking-tight text-content">SANKET</span>
      </div>
      {children}
    </main>
  </div>
);
