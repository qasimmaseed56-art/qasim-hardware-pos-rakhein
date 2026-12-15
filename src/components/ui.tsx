import { formatRs } from "@/lib/money";
import { SECTION_META, type Section } from "@/lib/sections";
import { Icon, type IconName } from "./Icon";

export function Rs({ v, className }: { v: number; className?: string }) {
  return <span className={`tabular-nums ${className ?? ""}`} dir="ltr">{formatRs(v)}</span>;
}

type Tone = "gray" | "red" | "green" | "amber" | "blue";
const TONE: Record<Tone, string> = {
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  blue: "bg-brand-50 text-brand-700 ring-brand-200",
};

export function Badge({ children, color = "gray" }: { children: React.ReactNode; color?: Tone }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE[color]}`}>{children}</span>;
}

export function ErrorBox({ error }: { error?: string | null }) {
  if (!error) return null;
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <Icon name="alert" className="mt-0.5 size-4 text-red-600" />
      <div>{error}</div>
    </div>
  );
}

/** Title row at the top of every screen: title (and a short line under it) on one side, buttons on the other. */
export function PageHeader({ title, subtitle, icon, children }: { title: React.ReactNode; subtitle?: React.ReactNode; icon?: IconName; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-3">
      <div className="me-auto flex min-w-0 items-center gap-3">
        {icon && <span className="grid size-10 place-items-center rounded-xl bg-white text-slate-600 shadow-card ring-1 ring-slate-200"><Icon name={icon} className="size-5" /></span>}
        <div className="min-w-0">
          <h1 className="text-[1.6rem] font-bold leading-tight tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="no-print flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Small coloured icon box for a shop section (Hardware / Electric / Paints). */
export function SectionIcon({ s, size = "md" }: { s: Section; size?: "sm" | "md" | "lg" }) {
  const m = SECTION_META[s];
  const box = { sm: "size-6 rounded-md", md: "size-9 rounded-lg", lg: "size-12 rounded-xl" }[size];
  const ic = { sm: "size-3.5", md: "size-[1.15rem]", lg: "size-6" }[size];
  return <span className={`inline-grid shrink-0 place-items-center ring-1 ring-inset ${box} ${m.chip}`}><Icon name={m.icon} className={ic} /></span>;
}

/** Number tile used on the dashboard and reports. */
export function StatTile({ label, value, hint, icon, tone = "gray" }: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; icon?: IconName; tone?: Tone }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.82rem] font-medium text-slate-500">{label}</span>
        {icon && <span className={`grid size-8 place-items-center rounded-lg ring-1 ring-inset ${TONE[tone]}`}><Icon name={icon} className="size-4" /></span>}
      </div>
      <div className="mt-2 text-[1.65rem] font-bold leading-none tracking-tight text-slate-900 tabular-nums">{value}</div>
      {hint && <div className="mt-2 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function ComingSoon({ title, phase, intro, points }: { title: string; phase: string; intro: string; points: string[] }) {
  return (
    <div className="max-w-2xl">
      <PageHeader title={title} icon="sparkles" />
      <div className="card">
        <p className="mb-3"><Badge color="blue">{phase}</Badge></p>
        <p className="mb-4 text-slate-700">{intro}</p>
        <ul className="space-y-2.5 text-slate-700">
          {points.map((p) => <li key={p} className="flex gap-2.5"><Icon name="check" className="mt-1 size-4 text-emerald-600" />{p}</li>)}
        </ul>
      </div>
    </div>
  );
}
