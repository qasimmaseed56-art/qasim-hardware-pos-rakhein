import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ACTIVITY, ACTIVITY_GROUPS, type ActivityGroup, activityLabel, GROUP_LABEL } from "@/lib/activity";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { translateMessage } from "@/lib/messages";
import { listActivity } from "@/lib/services/activity";
import { listUsers } from "@/lib/services/users";
import { addDays, localDate, localTime } from "@/lib/time";
import { Icon, type IconName } from "@/components/Icon";
import { PageHeader } from "@/components/ui";

const GROUP_ICON: Record<ActivityGroup, IconName> = {
  bills: "receipt", customers: "users", money: "wallet", stock: "package", suppliers: "truck", system: "settings",
};

/** Who did what, and when. Owner only. */
export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const user = await requireUser("activity.view");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const db = getDb();
  const today = localDate();
  const target = str("target");
  // One product or supplier shows its whole story; otherwise the screen opens on today.
  const from = str("from") || (target ? "" : today);
  const to = str("to") || (target ? "" : today);
  const group = ACTIVITY_GROUPS.find((g) => g === str("group"));
  const important = str("important") === "1";
  const page = Math.max(1, Number(str("page")) || 1);
  const { rows, more } = listActivity(db, user, tr, { from, to, userId: Number(str("user")) || undefined, group, important, target: target || undefined, page });
  const users = listUsers(db, user);

  const here = (change: Record<string, string>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ from: str("from"), to: str("to"), user: str("user"), group: str("group"), important: str("important"), target, ...change })) if (v) q.set(k, v);
    return `/activity?${q}`;
  };
  const range = (label: string, f: string, t: string) => <Link className="seg-item" data-active={from === f && to === t} href={here({ from: f, to: t })}>{label}</Link>;

  const days: { date: string; rows: typeof rows }[] = [];
  for (const r of rows) {
    const date = localDate(new Date(r.at));
    if (days.at(-1)?.date !== date) days.push({ date, rows: [] });
    days.at(-1)!.rows.push(r);
  }
  const dayName = (d: string) =>
    d === today ? tr("today") : d === addDays(today, -1) ? tr("yesterday")
      : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

  return (
    <div className="max-w-5xl">
      <PageHeader title={tr("activity")} subtitle={tr("activityHint")} icon="clock" />
      <div className="no-print mb-5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="seg">
            {range(tr("today"), today, today)}
            {range(tr("yesterday"), addDays(today, -1), addDays(today, -1))}
            {range(tr("last7"), addDays(today, -6), today)}
            {range(tr("last30"), addDays(today, -29), today)}
          </div>
          <form className="flex flex-wrap items-center gap-2" action="/activity">
            {(["group", "important", "target"] as const).map((k) => str(k) && <input key={k} type="hidden" name={k} value={str(k)} />)}
            <input type="date" name="from" className="input !w-40" defaultValue={from} aria-label={tr("from")} />
            <input type="date" name="to" className="input !w-40" defaultValue={to} aria-label={tr("to")} />
            <select name="user" className="input !w-40" defaultValue={str("user")} aria-label={tr("user")}>
              <option value="">{tr("actEveryone")}</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <button className="btn-light">{tr("show")}</button>
          </form>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Chip href={here({ group: "", important: "" })} on={!group && !important}>{tr("all")}</Chip>
          <Chip href={here({ group: "", important: "1" })} on={important}><Icon name="alert" className="size-4" />{tr("actImportant")}</Chip>
          {ACTIVITY_GROUPS.map((g) => <Chip key={g} href={here({ group: g, important: "" })} on={group === g}><Icon name={GROUP_ICON[g]} className="size-4" />{tr(GROUP_LABEL[g])}</Chip>)}
        </div>
        {target && <p className="text-sm text-slate-600">{tr("actOnlyThis")} <Link className="link" href="/activity">{tr("actShowAll")}</Link></p>}
      </div>

      {!rows.length && <div className="card text-slate-500">{tr("actNone")}</div>}
      <div className="space-y-5">
        {days.map((d) => (
          <section key={d.date}>
            <h2 className="mb-2 text-sm font-semibold text-slate-500">{dayName(d.date)}</h2>
            <ul className="card !p-0 divide-y divide-slate-100">
              {d.rows.map((r) => {
                const info = ACTIVITY[r.action];
                return (
                  <li key={r.key} className="flex gap-3 px-4 py-3 sm:px-5" data-testid="activity-row" data-action={r.action}>
                    <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg ${info?.important ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}`}>
                      <Icon name={GROUP_ICON[info?.group ?? "system"]} className="size-[1.1rem]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold text-slate-900">{activityLabel(r.action, user.language)}</span>
                        {r.target && (r.target.href ? <Link className="link break-words" href={r.target.href}>{r.target.text}</Link> : <span className="text-slate-700">{r.target.text}</span>)}
                      </div>
                      {r.details.length > 0 && (
                        <div className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-slate-600">
                          {r.details.slice(0, 8).map((x, i) => <Detail key={i} text={x} rtl={user.language === "ur"} />)}
                          {r.details.length > 8 && <span>+{r.details.length - 8}</span>}
                        </div>
                      )}
                      {r.reason && <div className="mt-0.5 text-sm text-slate-600">{tr("reason")}: <bdi className="break-words">{translateMessage(r.reason, user.language)}</bdi></div>}
                    </div>
                    <div className="shrink-0 text-end text-sm">
                      <div className="tabular-nums text-slate-900" dir="ltr">{localTime(new Date(r.at))}</div>
                      <div className="max-w-28 truncate text-slate-500">{r.user ?? tr("actAuto2")}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {(page > 1 || more) && (
        <div className="no-print mt-4 flex gap-2">
          {page > 1 && <Link className="btn-light" href={here({ page: page > 2 ? String(page - 1) : "" })}>{tr("actNewer")}</Link>}
          {more && <Link className="btn-light" href={here({ page: String(page + 1) })}>{tr("actOlder")}</Link>}
        </div>
      )}
    </div>
  );
}

/** "Label: old → new". In Urdu each value keeps its own direction and the arrow points the way it is read. */
function Detail({ text, rtl }: { text: string; rtl: boolean }) {
  const cut = text.indexOf(": ");
  if (cut < 0) return <bdi>{text}</bdi>;
  return (
    <span className="min-w-0 break-words">
      <bdi>{text.slice(0, cut)}</bdi>:{" "}
      {text.slice(cut + 2).split(" → ").map((v, i) => <span key={i}>{i > 0 && (rtl ? " ← " : " → ")}<bdi>{v}</bdi></span>)}
    </span>
  );
}

function Chip({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={on ? "true" : undefined}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ring-1 ring-inset transition ${on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>
      {children}
    </Link>
  );
}
