import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { labelProducts, listLabelPrints } from "@/lib/services/labels";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import LabelsClient from "./LabelsClient";

/**
 * Barcode labels (owner's decision, 16 Dec 2026): the Owner prints new labels; the Cashier can only reprint a label
 * exactly as it was last printed. Every print is recorded and listed here.
 */
export default async function LabelsPage({ searchParams }: PageProps<"/labels">) {
  const user = await requireUser("label.print");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const db = getDb();
  const products = labelProducts(db, user);
  const prints = listLabelPrints(db, user);
  const canCreate = can(user.role, "label.create");
  return (
    <div className="max-w-6xl space-y-4">
      <h1 className="page-title no-print">{tr("labelsTitle")}</h1>
      <p className="text-slate-600 no-print">{tr("labelsInfo")}</p>
      {!canCreate && <p className="no-print rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{tr("labelsReprintOnly")}</p>}
      <LabelsClient products={products} initialId={Number(sp.product) || null} canCreate={canCreate} />
      <section className="card no-print !p-0 overflow-hidden">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("labelPrintRecord")}</h2>
        {prints.length === 0 ? <p className="px-5 pb-4 text-sm text-slate-500">{tr("labelPrintNone")}</p> : (
          <div className="overflow-x-auto">
            <table className="table whitespace-nowrap">
              <thead><tr><th>{tr("dateTime")}</th><th>{tr("product")}</th><th>{tr("code")}</th><th className="text-end">{tr("price")}</th><th className="text-end">{tr("labelCount")}</th><th></th><th>{tr("madeBy")}</th></tr></thead>
              <tbody>
                {prints.map((r) => (
                  <tr key={r.id}>
                    <td>{formatDateTime(r.created_at)}</td><td>{r.product_name}</td><td className="font-mono" dir="ltr">{r.code}</td>
                    <td className="text-end">{r.price === null ? "—" : <Rs v={r.price} />}</td><td className="text-end">{r.copies}</td>
                    <td>{r.kind === "new" ? <Badge color="blue">{tr("labelNew")}</Badge> : <Badge color="gray">{tr("labelReprint")}</Badge>}</td>
                    <td>{r.user_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
