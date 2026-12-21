import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { FirebaseError } from "firebase/app";
import { multiFactor, TotpMultiFactorGenerator, type TotpSecret, type User } from "firebase/auth";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useAdminPrincipal } from "@/components/admin/principal";
import { RoleSummary } from "@/components/admin/RoleSummary";
import { LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { firebaseAuth, firebaseEnabled } from "@/lib/firebase";
import { useAuthStore } from "@/stores/auth";

export function AdminSecurityPage() {
  return (
    <VStack gap={5}>
      <Heading level={1} className="t-page">Security</Heading>
      <RoleSummary />
      <TwoStepSignIn />
    </VStack>
  );
}

function TwoStepSignIn() {
  const principal = useAdminPrincipal();
  const logout = useAuthStore((state) => state.logout);
  const navigate = useNavigate();
  const [secret, setSecret] = useState<TotpSecret | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Firebase restores the signed-in user from browser storage after the page
  // loads, so currentUser can be null for a moment after a reload.
  const [restored, setRestored] = useState(() => !firebaseAuth || Boolean(firebaseAuth.currentUser));
  useEffect(() => {
    if (restored || !firebaseAuth) return;
    let live = true;
    void firebaseAuth.authStateReady().finally(() => {
      if (live) setRestored(true);
    });
    return () => {
      live = false;
    };
  }, [restored]);

  async function signOutAndBack() {
    await logout();
    navigate("/admin/login", { replace: true });
  }

  if (!firebaseEnabled || !firebaseAuth) {
    return (
      <UnavailableState
        title="Two-step sign-in is not available on this stack"
        reason="This stack signs in with dev-login, which cannot carry a second step. Production requires an authenticator app through Firebase."
      />
    );
  }
  if (!restored) return <LoadingState label="Loading your sign-in" />;
  const restoredUser = firebaseAuth.currentUser;
  if (!restoredUser) {
    return (
      <UnavailableState
        title="Sign in again to manage two-step sign-in"
        reason="This page could not find your sign-in in this browser."
        action={<Button label="Sign out and sign in again" variant="primary" onClick={() => void signOutAndBack()} />}
      />
    );
  }
  // Typed once here so the handlers below keep "signed in" without re-checking.
  const user: User = restoredUser;
  const enrolled = multiFactor(user).enrolledFactors.some((f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setSecret(await TotpMultiFactorGenerator.generateSecret(await multiFactor(user).getSession()));
    } catch (err) {
      setError(err instanceof FirebaseError && err.code === "auth/requires-recent-login"
        ? "For safety, sign out, sign in again, then set this up within five minutes."
        : "Could not start set-up. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!secret) return;
    setBusy(true);
    setError(null);
    try {
      await multiFactor(user).enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret, code.trim()), "Authenticator app");
      setSecret(null);
      setMessage("Two-step sign-in is on. Sign out and sign in again with your code to open the console.");
    } catch {
      setError("That code did not work. Check your device's clock and use the newest code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <VStack gap={5}>
      <Card>
        <VStack gap={3}>
          {enrolled ? (
            <>
              <Heading level={2}>Two-step sign-in is on</Heading>
              <Text as="p">
                {principal.mfa_satisfied
                  ? "You signed in with your authenticator code."
                  : "This session was not signed in with your code. Sign out and sign in again to use the console."}
              </Text>
              {!principal.mfa_satisfied && (
                <Button label="Sign out and sign in with your code" variant="primary" onClick={() => void signOutAndBack()} />
              )}
            </>
          ) : secret ? (
            <form onSubmit={confirm}>
              <VStack gap={3}>
                <Heading level={2}>Add SANKET to your authenticator app</Heading>
                <Text as="p">Type this key into your app, or paste the link into an app that accepts one.</Text>
                <Text type="code">{secret.secretKey}</Text>
                <Text type="code" wordBreak="break-all">{secret.generateQrCodeUrl(user.email ?? principal.email, "SANKET Platform")}</Text>
                <TextInput label="6-digit code from your authenticator app" value={code} onChange={setCode} autoComplete="one-time-code" inputMode="numeric" isRequired />
                <Button label="Turn on two-step sign-in" type="submit" variant="primary" isLoading={busy} />
              </VStack>
            </form>
          ) : (
            <>
              <Heading level={2}>Turn on two-step sign-in</Heading>
              <Text as="p">
                {principal.mfa_required
                  ? "The console needs a code from an authenticator app every time you sign in."
                  : "Optional here. Production requires it."}
              </Text>
              <Button label="Set up an authenticator app" variant="primary" isLoading={busy} onClick={() => void start()} />
            </>
          )}
          {message && <p role="status" className="t-body">{message}</p>}
          {error && <p role="alert" className="t-body text-danger">{error}</p>}
        </VStack>
      </Card>
    </VStack>
  );
}
