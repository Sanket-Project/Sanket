import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { FirebaseError } from "firebase/app";
import { getMultiFactorResolver, TotpMultiFactorGenerator, type MultiFactorError, type MultiFactorResolver } from "firebase/auth";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { adminApi } from "@/api/admin";
import { firebaseAuth } from "@/lib/firebase";
import { useAuthStore } from "@/stores/auth";

const OPERATOR_SLUG = (import.meta.env.VITE_PLATFORM_TENANT_SLUG as string | undefined) || "sanket-platform";

type Step = { kind: "password" } | { kind: "code"; resolver: MultiFactorResolver; hintUid: string };

function needsSecondFactor(error: unknown): error is MultiFactorError {
  return error instanceof FirebaseError && error.code === "auth/multi-factor-auth-required";
}

const WRONG_PASSWORD = "Email or password is incorrect.";
const TOO_MANY = "Too many attempts. Wait a few minutes, then try again.";
const UNREACHABLE = "Couldn't reach the server. Check your connection, then try again.";

/** Name the real failure: only a refused credential reads as a wrong password. */
function signInErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    if (error.code === "auth/too-many-requests") return TOO_MANY;
    if (error.code === "auth/network-request-failed") return UNREACHABLE;
    if (error.code === "auth/user-disabled") return "This account is switched off. Ask a super admin.";
    return WRONG_PASSWORD;
  }
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
  if (typeof status !== "number") return UNREACHABLE;
  if (status === 429) return TOO_MANY;
  if (status === 422) return "That email address can't sign in here. Use your staff email.";
  if (status >= 500) return "The server had a problem. Try again in a moment.";
  return WRONG_PASSWORD;
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/admin";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step>({ kind: "password" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function enterConsole() {
    const me = await adminApi.me().catch(() => null);
    const needsMfa = me !== null && me.mfa_required && !me.mfa_satisfied;
    if (me && !needsMfa) await adminApi.recordSignIn().catch(() => undefined);
    navigate(needsMfa ? "/admin/security" : from, { replace: true });
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await useAuthStore.getState().login({ email, password, tenant_slug: OPERATOR_SLUG });
      await enterConsole();
    } catch (err) {
      if (firebaseAuth && needsSecondFactor(err)) {
        const resolver = getMultiFactorResolver(firebaseAuth, err);
        const hint = resolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
        if (hint) setStep({ kind: "code", resolver, hintUid: hint.uid });
        else setError("This account's second step is not an authenticator app. Ask a super admin to reset it.");
      } else {
        setError(signInErrorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    if (step.kind !== "code") return;
    setBusy(true);
    setError(null);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(step.hintUid, code.trim());
      const credential = await step.resolver.resolveSignIn(assertion);
      await useAuthStore.getState().adoptFirebaseUser(credential.user);
      await enterConsole();
    } catch {
      setError("That code did not work. Check your device's clock and use the newest code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-12">
      <Card width="100%" maxWidth={420}>
        <VStack gap={4}>
          <Text type="label" weight="semibold">INTERNAL · PLATFORM CONSOLE</Text>
          <Heading level={1} className="t-page">Sign in to the platform console</Heading>
          <Text as="p" color="secondary">For SANKET staff only. Every sign-in is recorded.</Text>
          {step.kind === "password" ? (
            <form onSubmit={submitPassword}>
              <VStack gap={3}>
                <TextInput label="Email" type="email" value={email} onChange={setEmail} isRequired />
                <TextInput label="Password" type="password" value={password} onChange={setPassword} isRequired />
                <Button label="Sign in" type="submit" variant="primary" isLoading={busy} />
              </VStack>
            </form>
          ) : (
            <form onSubmit={submitCode}>
              <VStack gap={3}>
                <TextInput label="6-digit code from your authenticator app" value={code} onChange={setCode} autoComplete="one-time-code" inputMode="numeric" isRequired />
                <Button label="Verify code" type="submit" variant="primary" isLoading={busy} />
              </VStack>
            </form>
          )}
          {error && <p role="alert" className="t-body text-danger">{error}</p>}
        </VStack>
      </Card>
    </main>
  );
}
