import { Link } from "react-router";
import { ArrowLeft } from "@/components/ui/icons";
import { BrandLogo } from "@/components/ui/Logo";

const LAST_UPDATED = "December 21, 2026";

interface LegalSection {
  heading: string;
  body: string[];
}

const LegalShell = ({
  title,
  subtitle,
  sections,
}: {
  title: string;
  subtitle: string;
  sections: LegalSection[];
}) => (
  <div className="min-h-dvh bg-canvas text-content">
    <nav aria-label="Legal navigation" className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-6 py-5">
        <Link to="/" aria-label="Sanket home"><BrandLogo height={20} /></Link>
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-content-muted hover:text-accent"><ArrowLeft size={14} /> Back to home</Link>
      </div>
    </nav>
    <article className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
      <header className="border-b border-line pb-8">
        <p className="text-xs font-medium text-accent">Legal</p>
        <h1 className="mt-3 font-heading text-3xl font-semibold text-content">{title}</h1>
        <p className="mt-3 text-base leading-relaxed text-content-muted">{subtitle}</p>
        <p className="mt-4 text-xs text-content-subtle">Last updated: {LAST_UPDATED}</p>
      </header>
      <div className="mt-9 space-y-9">
        {sections.map((s, i) => (
          <section key={i} aria-labelledby={`legal-section-${i}`}>
            <h2 id={`legal-section-${i}`} className="flex items-baseline gap-3 font-heading text-lg font-semibold text-content">
              <span className="font-mono text-xs text-accent">{String(i + 1).padStart(2, "0")}</span>{s.heading}
            </h2>
            {s.body.map((p, j) => <p className="mt-3 text-sm leading-7 text-content-muted" key={j}>{p}</p>)}
          </section>
        ))}
        <footer className="rounded-2xl border border-line bg-surface p-5">
          <p className="text-sm leading-7 text-content-muted">
            Draft pending owner and counsel approval of the legal entity, registered address, governing terms and privacy contact.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5 text-sm font-medium text-accent">
            <Link to="/terms">Terms of Service</Link><Link to="/privacy">Privacy Policy</Link><Link to="/cookies">Browser storage</Link><Link to="/subprocessors">Service providers</Link><Link to="/contact">Contact</Link>
          </div>
        </footer>
      </div>
    </article>
  </div>
);


export const TermsPage = () => (
  <LegalShell title="Terms of Service" subtitle="Draft for review before launch." sections={[
    { heading: "Using a workspace", body: ["Only use data you have permission to share. Workspace owners manage access. Protect sign-in credentials and tell your administrator promptly if an account is compromised."] },
    { heading: "Decisions and records", body: ["Check forecasts and recommendations against your own records before ordering, releasing a batch or making a financial decision. Batch approvals do not provide a validated electronic signature."] },
    { heading: "Plans and availability", body: ["Trials need no card. Our team activates paid plans after agreement. Confirm prices, service commitments and cancellation arrangements in writing before purchase. Maintenance may interrupt access."] },
    { heading: "Your information", body: ["You keep your rights to your content. Upload only what is needed for the service. Arrange an export with the workspace owner before closure."] },
  ]} />
);

export const PrivacyPolicyPage = () => (
  <LegalShell title="Privacy Policy" subtitle="What the service stores and why." sections={[
    { heading: "Accounts and activity", body: ["We use names, email addresses, sign-in identifiers and workspace roles to manage access. Security and audit records may include network addresses, device details and a history of actions."] },
    { heading: "Business records", body: ["We use the products, sales and inventory you supply to produce forecasts and reports. Enabling integrations, alerts or the AI assistant may send information to the providers listed below."] },
    { heading: "Access and deletion", body: ["You can request a JSON export of your profile, consent choices and activity. Erasing your profile removes contact and sign-in details and disables access. Owners must transfer ownership or request workspace closure. They have 30 days to cancel closure. A daily task removes expired sales, forecast results, usage events and workspace trend signals based on the workspace retention period. Audit records, consent evidence, other business records and encrypted backup copies can outlive an account. Provider-side deletion and legal holds require separate review."] },
  ]} />
);

export const CookiesPage = () => (
  <LegalShell title="Cookies and browser storage" subtitle="What stays on this device." sections={[
    { heading: "Sign-in", body: ["Firebase may keep sign-in state in IndexedDB or localStorage and use sessionStorage when you redirect to sign in. Google may use cookies during authentication."] },
    { heading: "Preferences", body: ["The app saves display preferences and setup progress in localStorage. Sign out on shared devices. Clearing site data resets local choices and may sign you out."] },
  ]} />
);

export const SubprocessorsPage = () => (
  <LegalShell title="Service providers" subtitle="The services used depend on your deployment and settings." sections={[
    { heading: "Hosting and access", body: ["Oracle Cloud Infrastructure hosts the application, database and encrypted backups on the Oracle deployment. Google Firebase handles authentication and sign-in identifiers."] },
    { heading: "Optional services", body: ["DeepSeek can process AI requests and selected business context. Sentry can receive error reports. Configured email, WhatsApp and webhook providers receive delivery addresses and the messages you enable."] },
    { heading: "Review pending", body: ["The owner must verify active vendors, regions, contracts and transfer safeguards before publication."] },
  ]} />
);

export const ContactPage = () => (
  <LegalShell title="Contact" subtitle="Choose the right contact for your request." sections={[
    { heading: "Account and privacy requests", body: ["Contact your workspace owner with your sign-in email and workspace name. Never send passwords, security codes or private keys. The legal and privacy contact is awaiting owner verification."] },
    { heading: "Plan questions", body: ["For plan changes, contact billing@sanket-supply.com."] },
  ]} />
);
