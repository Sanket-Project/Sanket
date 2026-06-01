import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { useAuthStore } from "@/stores/auth";
import { useIndustryContext } from "@/hooks/useIndustryContext";
import { industryApi } from "@/api/industry";
import { industryDisplay } from "@/utils/colors";
import { PageLoader } from "@/components/ui/Spinner";

export const SettingsPage = () => {
  const { userId, tenantId, role, defaultIndustry } = useAuthStore();
  const { data: ctx } = useIndustryContext();
  const { data: available, isLoading } = useQuery({
    queryKey: ["industries-available"],
    queryFn: industryApi.available,
  });

  if (isLoading) return <PageLoader />;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="animate-fade-in stagger-1">
        <h1 className="text-3xl font-bold tracking-tight text-slate-800">Settings</h1>
        <p className="text-slate-500 mt-1">Workspace, identity & feature configuration</p>
      </div>

      <Card title="Identity" className="animate-fade-in stagger-2">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-4 text-sm">
          <Row label="User ID" value={<code className="font-mono text-xs text-slate-600 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200/60">{userId}</code>} />
          <Row label="Tenant ID" value={<code className="font-mono text-xs text-slate-600 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200/60">{tenantId}</code>} />
          <Row label="Role" value={<Badge variant="primary" className="text-[10px] uppercase font-bold tracking-wider">{role}</Badge>} />
          <Row
            label="Default Industry"
            value={defaultIndustry ? <span className="capitalize font-bold text-slate-700">{industryDisplay[defaultIndustry]}</span> : "—"}
          />
        </dl>
      </Card>

      <Card title="Active Industry Context" description="Resolved from JWT + X-Industry-Code header" className="animate-fade-in stagger-3">
        {ctx ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-4 text-sm">
            <Row label="Code" value={<code className="font-mono text-xs text-slate-650">{ctx.code}</code>} />
            <Row label="Display Name" value={<span className="font-semibold text-slate-800">{ctx.display_name}</span>} />
            <Row label="Horizon" value={`${ctx.default_horizon_weeks} weeks`} />
            <Row label="Audit Level" value={<Badge variant={ctx.is_gxp ? "success" : "default"}>{ctx.audit_level}</Badge>} />
            <Row
              label="Forecast Models"
              value={
                <div className="flex flex-wrap gap-1.5">
                  {ctx.forecast_models.map((m) => (
                    <Badge key={m} variant="info">{m}</Badge>
                  ))}
                </div>
              }
            />
            <Row
              label="Optimization Models"
              value={
                <div className="flex flex-wrap gap-1.5">
                  {ctx.optimization_models.map((m) => (
                    <Badge key={m}>{m}</Badge>
                  ))}
                </div>
              }
            />
          </dl>
        ) : (
          <div className="text-slate-400 text-sm">Industry context unavailable.</div>
        )}
      </Card>

      {available && (
        <Card title="Available Industries" className="animate-fade-in stagger-4">
          <ul className="space-y-2">
            {Object.entries(available).map(([code, info]) => (
              <li
                key={code}
                className="flex items-center justify-between p-3.5 rounded-xl bg-white/70 border border-slate-200/60 shadow-sm transition-all duration-200 hover:-translate-y-px hover:shadow-md"
              >
                <div>
                  <div className="text-slate-800 font-bold text-sm leading-tight">{info.display_name}</div>
                  <div className="text-xs text-slate-400 mt-1 font-medium">
                    {info.default_horizon_weeks}w horizon ·{" "}
                    <span className={info.audit_level === "gxp" ? "text-emerald-600 font-semibold" : ""}>
                      {info.audit_level}
                    </span>
                  </div>
                </div>
                <code className="font-mono text-xs text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200/60">{code}</code>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
};

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <>
    <dt className="text-slate-400 font-bold text-[10px] uppercase tracking-wider">{label}</dt>
    <dd className="text-slate-700 font-medium">{value}</dd>
  </>
);
