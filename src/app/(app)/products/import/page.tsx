import { requireUser } from "@/lib/auth";
import { IMPORT_TEMPLATE } from "@/lib/services/importer";
import ImportClient from "./ImportClient";

export default async function ImportPage() {
  await requireUser("product.import");
  return (
    <div className="max-w-6xl space-y-4">
      <h1 className="page-title">Excel / CSV se Products Import</h1>
      <div className="card space-y-2 text-gray-700">
        <p>1. Template download karein aur Excel mein kholein.</p>
        <p>2. Har product ki aik line bharein. Har size alag line (maslan pipe ½, ¾, 1 inch).</p>
        <p>3. Excel mein <b>Save As → CSV UTF-8</b> chunein, phir yahan upload karein.</p>
        <p>4. Pehle 10 products se test karein. Ghalat lines save nahi hongi, aur pehle se maujood code kabhi overwrite nahi hoga.</p>
        <a className="btn-light" download="product-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(IMPORT_TEMPLATE)}`}>⬇️ Template download</a>
      </div>
      <ImportClient />
    </div>
  );
}
