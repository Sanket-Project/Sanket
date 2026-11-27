import clsx from "clsx";
import { useId, type HTMLAttributes, type ReactNode } from "react";

interface Props extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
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
  padding = "md",
  as: Element = "div",
  headingLevel = 3,
  className,
  children,
  ...rest
}: Props) => {
  const padCls = { none: "p-0", sm: "p-4", md: "p-5", lg: "p-6" }[padding];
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
            padding === "none" ? "px-5 pt-5 mb-4" : "mb-5",
          )}
        >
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
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </Element>
  );
};
