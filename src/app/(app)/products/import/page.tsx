import { requireUser } from "@/lib/auth";
import { makeT } from "@/lib/i18n";
import { IMPORT_TEMPLATE } from "@/lib/services/importer";
import ImportClient from "./ImportClient";

export default async function ImportPage() {
  const user = await requireUser("product.import");
  const tr = makeT(user.language);
  return (
    <div className="max-w-6xl space-y-4">
      <h1 className="page-title">{tr("importTitle")}</h1>
      <div className="card space-y-2 text-slate-700">
        <p>{tr("import1")}</p>
        <p>{tr("import2")}</p>
        <p>{tr("import3")}</p>
        <p>{tr("import4")}</p>
        <a className="btn-light" download="product-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(IMPORT_TEMPLATE)}`}>{tr("downloadTemplate")}</a>
      </div>
      <ImportClient />
    </div>
  );
}
