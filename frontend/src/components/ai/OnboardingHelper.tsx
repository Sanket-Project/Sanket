import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { AISummary } from "./AISummary";

export function OnboardingHelper() {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (question.trim()) setAsked(question.trim());
  };
  return <section className="space-y-3 rounded-2xl surface-glass p-4">
    <h3 className="font-heading font-semibold">Understand your uploaded data</h3>
    <AISummary feature="onboarding" label="Summarize my upload" />
    <form onSubmit={ask} className="flex flex-wrap items-end gap-2">
      <label className="block min-w-0 flex-1 text-sm">How do I connect a source?
        <input className="input mt-1 w-full" value={question} maxLength={80} placeholder="How do I connect Shopify?" onChange={(e) => setQuestion(e.target.value)} />
      </label>
      <Button type="submit" size="sm" disabled={!question.trim()}>Ask</Button>
    </form>
    {/* AISummary remounts per connector, so each new question runs once. */}
    {asked && <AISummary feature="onboarding" connector={asked} label="Ask again" autoRun />}
    <p className="text-xs text-content-subtle">Connector answers use the current catalog.</p>
  </section>;
}
