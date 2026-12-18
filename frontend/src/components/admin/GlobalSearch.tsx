import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { IconType } from "@astryxdesign/core/Icon";
import { TextInput } from "@astryxdesign/core/TextInput";
import { adminApi, adminKeys, classifyAdminError } from "@/api/admin";
import { Search } from "@/components/ui/icons";

export const SEARCH_LABEL = "Search customers and people";
const DEBOUNCE_MS = 200;
const MIN_CHARS = 2;
const KIND_LABEL = { tenant: "Customer", user: "Person" } as const;

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

/** Top-bar search over customers and their people. "/" focuses it from anywhere but a field. */
export function GlobalSearch() {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const term = useDebounced(value.trim(), DEBOUNCE_MS);
  const enabled = term.length >= MIN_CHARS;

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const query = useQuery({
    queryKey: adminKeys.search(term),
    queryFn: ({ signal }) => adminApi.search(term, signal),
    enabled,
    staleTime: 0,
  });

  function close() {
    setValue("");
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }

  const showPanel = open && enabled && value.trim().length >= MIN_CHARS;
  let panel = null;
  if (showPanel) {
    if (query.isPending) {
      panel = <p className="px-3 py-2 text-sm text-content-subtle" role="status">Searching…</p>;
    } else if (query.isError) {
      const failure = classifyAdminError(query.error);
      panel = (
        <p className="px-3 py-2 text-sm" role="alert">
          {failure.kind === "unavailable" ? `Search is unavailable: ${failure.reason}` : "Search failed. Try again."}
        </p>
      );
    } else if (query.data.results.length === 0) {
      panel = <p className="px-3 py-2 text-sm text-content-subtle">{`No customers or people match “${term}”.`}</p>;
    } else {
      panel = (
        <ul aria-label="Search results" className="max-h-80 overflow-y-auto py-1">
          {query.data.results.map((result) => (
            <li key={`${result.kind}:${result.id}`}>
              <Link
                to={result.href}
                onClick={close}
                className="focus-ring flex flex-col px-3 py-2 hover:bg-surface-2"
              >
                <span className="text-sm font-medium text-content">{result.label}</span>
                <span className="text-xs text-content-subtle">
                  {KIND_LABEL[result.kind]}
                  {result.secondary ? ` · ${result.secondary}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      );
    }
  }

  return (
    <div className="relative w-full max-w-sm min-w-0" onBlur={onBlur}>
      <TextInput
        ref={input}
        type="search"
        size="sm"
        label={SEARCH_LABEL}
        isLabelHidden
        placeholder="Search customers and people  /"
        startIcon={Search as unknown as IconType}
        value={value}
        autoComplete="off"
        onChange={(next) => {
          setValue(next);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {panel && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 rounded-lg border border-line bg-surface shadow-lg">
          {panel}
        </div>
      )}
    </div>
  );
}
