import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, CheckCircle2, Mail, User } from "@/components/ui/icons";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { industryApi } from "@/api/industry";
import { leadsApi } from "@/api/leads";
import type { IndustryCode } from "@/types/api";
import { getErrorMessage, httpStatus } from "@/utils/errors";

const EMPTY = { name: "", email: "", company: "", industry: "", message: "" };

function sendError(err: unknown): string {
  const status = httpStatus(err);
  if (status === 429) return "Too many requests from this network. Try again in a few minutes.";
  if (status === 422) return getErrorMessage(err, "Check the details and try again.");
  return "We couldn't send your request. Please try again.";
}

/**
 * Ask for access. SANKET has no public signup (approved policy); this is the
 * path for someone who reaches sign-in without an invitation. It stores a lead
 * and promises a reply, not an account.
 */
export const RequestAccessPage = () => {
  const catalog = useQuery({ queryKey: ["industry", "catalog"], queryFn: industryApi.catalog, staleTime: Infinity });
  const [form, setForm] = useState(EMPTY);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: () =>
      leadsApi.requestAccess({
        name: form.name,
        email: form.email,
        company: form.company,
        industry: form.industry as IndustryCode,
        message: form.message.trim() || undefined,
      }),
    onSuccess: () => setSentTo(form.email),
    onError: (err) => setError(sendError(err)),
  });

  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: e.target.value }));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    send.mutate();
  };

  if (sentTo) {
    return (
      <AuthCard id="request-access">
        <div className="space-y-4 text-center" role="status">
          <div className="flex justify-center">
            <CheckCircle2 size={48} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <h1 className="font-heading text-2xl font-bold text-content">Request received</h1>
          <p className="text-sm leading-relaxed text-content-muted">
            The SANKET team reviews each request and replies to <strong className="text-content">{sentTo}</strong>.
          </p>
          <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline">
            <ArrowLeft size={14} aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </AuthCard>
    );
  }

  const industries = Object.entries(catalog.data ?? {}).map(([value, ctx]) => ({ value, label: ctx.display_name }));

  return (
    <AuthCard id="request-access">
      <form onSubmit={onSubmit} className="space-y-4" aria-label="Request access">
        <div className="space-y-1">
          <h1 className="font-heading text-2xl font-bold text-content">Request access</h1>
          <p className="text-sm text-content-muted">
            Tell us about your business. Each workspace is set up for one industry, so pick the one you plan for.
          </p>
        </div>
        <Input id="request-name" label="Full name" value={form.name} onChange={set("name")} icon={<User size={15} aria-hidden="true" />} required autoComplete="name" />
        <Input id="request-email" label="Work email" type="email" value={form.email} onChange={set("email")} icon={<Mail size={15} aria-hidden="true" />} required autoComplete="email" />
        <Input id="request-company" label="Company" value={form.company} onChange={set("company")} icon={<Building2 size={15} aria-hidden="true" />} required autoComplete="organization" />
        {catalog.isError ? (
          <div role="alert" className="rounded-lg border border-line p-3 text-sm text-content-muted">
            Couldn't load the industry list.{" "}
            <button type="button" className="font-semibold text-accent hover:underline" onClick={() => void catalog.refetch()}>
              Retry
            </button>
          </div>
        ) : (
          <Select id="request-industry" label="Industry" value={form.industry} onChange={set("industry")} required disabled={catalog.isPending}>
            <option value="" disabled>
              {catalog.isPending ? "Loading industries…" : "Choose your industry"}
            </option>
            {industries.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        )}
        <label className="block">
          <span className="t-label mb-1.5 block">
            What do you want to plan? <span className="font-normal text-content-subtle">(optional)</span>
          </span>
          <textarea
            id="request-message"
            value={form.message}
            onChange={set("message")}
            rows={3}
            maxLength={2000}
            className="focus-ring w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-content"
          />
        </label>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        <Button type="submit" loading={send.isPending} disabled={catalog.isError} className="w-full">
          Send request
        </Button>
        <div className="text-center">
          <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-medium text-content-muted hover:text-accent">
            <ArrowLeft size={12} aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </form>
    </AuthCard>
  );
};
