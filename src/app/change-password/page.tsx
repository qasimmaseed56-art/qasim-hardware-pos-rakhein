import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { makeT, normLang } from "@/lib/i18n";
import { getShop } from "@/lib/services/shop-profile";
import { getDb } from "@/lib/db";
import { I18nProvider } from "@/components/I18n";
import { Icon } from "@/components/Icon";
import { logoutAction } from "@/app/actions";
import { ChangePasswordForm } from "@/app/(app)/settings/SettingsForms";

/**
 * Security (17 Dec 2026): a starting Owner / Cashier login (or any login still on a starting password)
 * must choose its own password here before any other page or action works.
 */
export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.mustChangePassword) redirect("/");
  const lang = normLang(user.language);
  const tr = makeT(lang);
  return (
    <I18nProvider lang={lang} shop={getShop(getDb())}>
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--color-brand-50),transparent_60%)] p-4"
        dir={lang === "ur" ? "rtl" : "ltr"} lang={lang === "ur" ? "ur" : "en"}>
        <div className="w-full max-w-[400px] space-y-4">
          <div className="flex flex-col items-center text-center">
            <span className="grid size-12 place-items-center rounded-xl bg-brand-600 text-white shadow-raised"><Icon name="lock" className="size-6" /></span>
            <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">{tr("mustChangeTitle")}</h1>
            <p className="mt-1 text-sm text-slate-600">{user.name} ({user.username})</p>
          </div>
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <Icon name="lock" className="mt-0.5 size-4 shrink-0" />{tr("mustChangeInfo")}
          </div>
          <ChangePasswordForm />
          <form action={logoutAction} className="text-center">
            <button className="text-sm text-slate-500 underline">{tr("logout")}</button>
          </form>
        </div>
      </div>
    </I18nProvider>
  );
}
