import { formatRs } from "@/lib/money";

export function Rs({ v, className }: { v: number; className?: string }) {
  return <span className={`tabular-nums ${className ?? ""}`}>{formatRs(v)}</span>;
}

export function Badge({ children, color = "gray" }: { children: React.ReactNode; color?: "gray" | "red" | "green" | "amber" | "blue" }) {
  const c = {
    gray: "bg-gray-100 text-gray-700", red: "bg-red-100 text-red-700", green: "bg-green-100 text-green-700",
    amber: "bg-amber-100 text-amber-800", blue: "bg-blue-100 text-blue-700",
  }[color];
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${c}`}>{children}</span>;
}

export function ErrorBox({ error }: { error?: string | null }) {
  if (!error) return null;
  return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800">{error}</div>;
}

export function ComingSoon({ title, phase, points }: { title: string; phase: string; points: string[] }) {
  return (
    <div className="max-w-2xl">
      <h1 className="page-title">{title}</h1>
      <div className="card">
        <p className="mb-3"><Badge color="blue">{phase}</Badge></p>
        <p className="text-gray-700 mb-3">Yeh hissa agle phase mein banega. Is mein yeh cheezein hongi:</p>
        <ul className="list-disc pl-6 space-y-1 text-gray-700">{points.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
    </div>
  );
}
