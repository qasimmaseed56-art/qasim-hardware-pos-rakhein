import { requireUser } from "@/lib/auth";
import { ComingSoon } from "@/components/ui";

export default async function PurchasesPage() {
  await requireUser("product.manage");
  return (
    <ComingSoon
      title="Purchases & Suppliers"
      phase="Phase 2"
      points={[
        "Supplier record: naam, phone, baqi payable",
        "Purchase order aur maal aane pe GRN (stock khud barhega)",
        "Supplier ko payment aur supplier return",
        "Abhi ke liye: naya maal aaye to Products → Stock theek karein se stock barhayein",
      ]}
    />
  );
}
