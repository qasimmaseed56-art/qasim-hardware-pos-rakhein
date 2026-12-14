import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { makeT, normLang } from "@/lib/i18n";
import LoginForm from "./LoginForm";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/");
  const lang = normLang((await cookies()).get("qh_lang")?.value);
  const tr = makeT(lang);
  const restored = (await searchParams).restored === "1";
  return (
    <div className="min-h-screen flex items-center justify-center p-4" dir={lang === "ur" ? "rtl" : "ltr"}>
      <div className="card w-full max-w-sm">
        <h1 className="text-xl font-bold">{tr("shopName")} {tr("shopSub")}</h1>
        <p className="text-gray-500 mb-5">{tr("loginTitle")}</p>
        {restored && <div className="mb-4 rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-green-800 text-sm">✓ {tr("restoredLogin")}</div>}
        <LoginForm labels={{ username: tr("username"), password: tr("password"), login: tr("login") }} />
      </div>
    </div>
  );
}
