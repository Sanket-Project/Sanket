import clsx from "clsx";
import { useId, type HTMLAttributes, type ReactNode } from "react";
import type { NavTone } from "@/config/navigation";

interface Props extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** Shown beside the title in a square tinted with `hue`. */
  icon?: ReactNode;
  hue?: NavTone | "terracotta";
  padding?: "none" | "sm" | "md" | "lg";
  /** `section` makes the card a landmark region named by its title (or by an explicit aria-label). */
  as?: "div" | "section";
  /** 2 when the card sits directly under the page's h1, so the outline does not skip a level. */
  headingLevel?: 2 | 3;
  children: ReactNode;
}

export const Card = ({
  title,
  description,
  action,
  icon,
  hue = "bronze",
  padding = "md",
  as: Element = "div",
  headingLevel = 3,
  className,
  children,
  ...rest
}: Props) => {
  const padCls = { none: "p-0", sm: "p-2", md: "p-3", lg: "p-3" }[padding];
  const titleId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  // aria-labelledby would override an explicit aria-label, so only name by title when no label is given.
  const labelledBy = Element === "section" && title && !rest["aria-label"] && !rest["aria-labelledby"] ? titleId : undefined;

  return (
    <Element
      aria-labelledby={labelledBy}
      {...rest}
      className={clsx(
        "min-w-0 rounded-2xl surface-glass",
        padCls,
        className,
      )}
    >
      {(title || description || action) && (
        <div
          className={clsx(
            "flex items-start justify-between gap-4",
            padding === "none" ? "px-3 pt-3 mb-2" : "mb-2.5",
          )}
        >
          <div className="flex min-w-0 items-start gap-3">
          {icon && <span aria-hidden="true" className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-xl tone-soft tone-icon", `tone-${hue}`)}>{icon}</span>}
          <div className="min-w-0">
            {title && (
              <Heading id={titleId} className="font-heading text-[15px] font-semibold text-content tracking-tight">
                {title}
              </Heading>
            )}
            {description && (
              <p className="text-xs text-content-subtle mt-1 leading-relaxed">{description}</p>
            )}
          </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </Element>
  );
};
