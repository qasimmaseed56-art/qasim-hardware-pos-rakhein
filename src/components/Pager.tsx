import Link from "next/link";
import type { makeT } from "@/lib/i18n";

/** "Showing 101–200 of 10,042" with Previous / Next, for lists shown one page at a time. */
export default function Pager({ page, pages, total, pageSize, shown, href, tr }: {
  page: number; pages: number; total: number; pageSize: number; shown: number;
  href: (page: number) => string; tr: ReturnType<typeof makeT>;
}) {
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = (page - 1) * pageSize + shown;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-500">
      <span className="me-auto">{tr("showingRange", { from: from.toLocaleString("en-PK"), to: to.toLocaleString("en-PK"), total: total.toLocaleString("en-PK") })}</span>
      {pages > 1 && (
        <>
          {page > 1
            ? <Link className="btn-light btn-sm" href={href(page - 1)} scroll={false}>{tr("prevPage")}</Link>
            : <span className="btn-light btn-sm opacity-40 pointer-events-none">{tr("prevPage")}</span>}
          <span className="tabular-nums">{tr("pageOf", { page, pages })}</span>
          {page < pages
            ? <Link className="btn-light btn-sm" href={href(page + 1)} scroll={false}>{tr("nextPage")}</Link>
            : <span className="btn-light btn-sm opacity-40 pointer-events-none">{tr("nextPage")}</span>}
        </>
      )}
    </div>
  );
}
