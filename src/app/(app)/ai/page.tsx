import { requireUser } from "@/lib/auth";
import { makeT } from "@/lib/i18n";
import { ComingSoon } from "@/components/ui";

export default async function AiPage() {
  const user = await requireUser();
  const tr = makeT(user.language);
  return <ComingSoon title={tr("ai")} phase="Phase 3" intro={tr("comingSoonIntro")} points={[tr("ai1"), tr("ai2"), tr("ai3"), tr("ai4")]} />;
}
