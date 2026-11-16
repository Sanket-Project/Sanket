import clsx from "clsx";
import type { ComponentProps } from "react";
import { Button } from "./Button";
import { ArrowRight, Check } from "./icons";

type Props = Omit<ComponentProps<typeof Button>, "variant" | "icon"> & { winLabel: string };

/**
 * The page's one primary action. On hover or keyboard focus the label slides away
 * and a "win" message slides in. The win message is decorative (aria-hidden), so
 * the accessible name is always the label.
 */
export function WinButton({ winLabel, children, className, ...rest }: Props) {
  return (
    <Button {...rest} variant="primary" className={clsx("btn-win justify-center", className)}>
      <span className="btn-win__label">{children}<ArrowRight size={14} aria-hidden="true" /></span>
      <span className="btn-win__win" aria-hidden="true"><Check size={14} />{winLabel}</span>
    </Button>
  );
}
