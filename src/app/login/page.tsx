import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, normLang } from "@/lib/i18n";
import { getShop } from "@/lib/services/shop-profile";
import { shopTitle } from "@/lib/shop";
import ShopMark from "@/components/ShopMark";
import { Icon } from "@/components/Icon";
import LoginForm from "./LoginForm";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const current = await getCurrentUser();
  if (current) redirect(current.mustChangePassword ? "/change-password" : "/");
  const lang = normLang((await cookies()).get("qh_lang")?.value);
  const tr = makeT(lang);
  const shop = getShop(getDb());
  const title = shopTitle(shop, tr);
  const restored = (await searchParams).restored === "1";
  // The first active login of each role, so the Owner / Cashier tab can fill the username.
  const first = (role: string) => (getDb().prepare("SELECT username FROM users WHERE role = ? AND active = 1 ORDER BY id LIMIT 1").get(role) as { username: string } | undefined)?.username;
  const usernames = { owner: first("owner"), cashier: first("cashier") };
  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--color-brand-50),transparent_60%)] p-4"
      dir={lang === "ur" ? "rtl" : "ltr"} lang={lang === "ur" ? "ur" : "en"}>
      <div className="w-full max-w-[380px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <ShopMark logo={shop.logo} className="size-14 rounded-xl shadow-raised" icon="size-6" />
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">{title.name} {title.sub}</h1>
          <p className="mt-1 text-sm text-slate-500">{tr("shopTagline")}</p>
        </div>
        <div className="card !p-7 shadow-raised">
          <h2 className="mb-5 text-base font-semibold text-slate-900">{tr("loginTitle")}</h2>
          {restored && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              <Icon name="checkCircle" className="mt-0.5 size-4" />{tr("restoredLogin")}
            </div>
          )}
          <LoginForm usernames={usernames} labels={{
            username: tr("username"), password: tr("password"), login: tr("login"),
            owner: tr("owner"), cashier: tr("cashier"), ownerHint: tr("ownerLoginHint"), cashierHint: tr("cashierLoginHint"),
          }} />
        </div>
      </div>
    </div>
  );
}
