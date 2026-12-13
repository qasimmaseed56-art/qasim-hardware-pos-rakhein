import { requireUser } from "@/lib/auth";
import { ComingSoon } from "@/components/ui";

export default async function AiPage() {
  await requireUser();
  return (
    <ComingSoon
      title="AI Assistant"
      phase="Phase 3"
      points={[
        "\"Aaj kitni sale hui?\", \"Ali ka khata batao\" jaise sawal",
        "Draft bill banana, save sirf aap ki tasdeeq ke baad",
        "Cashier ko kabhi cost/profit nahi bataye ga",
        "Normal billing AI ke baghair bhi hamesha chalegi",
      ]}
    />
  );
}
