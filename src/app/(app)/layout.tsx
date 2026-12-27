import Sidebar, { type NavItem } from "@/components/Sidebar";
import { I18nProvider } from "@/components/I18n";
import OfflineStatus from "@/components/OfflineStatus";
import IdleLock from "@/components/IdleLock";
import { requireUser } from "@/lib/auth";
import { makeT, normLang } from "@/lib/i18n";
import { getDb } from "@/lib/db";
import { getShop } from "@/lib/services/shop-profile";
import { can } from "@/lib/permissions";
import { SECTION_META, SECTIONS, saleHref } from "@/lib/sections";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const lang = normLang(user.language);
  const tr = makeT(lang);
  const may = (p: Parameters<typeof can>[1]) => can(user.role, p);

  // Side menu in four groups: make a bill (one per section), the shop, accounts, and settings.
  // Owner-only items are hidden from a Cashier and also blocked on the server.
  const gBill = tr("menuBilling"), gShop = tr("menuShop"), gAcc = tr("menuAccounts"), gSet = tr("menuSettings");
  const items: NavItem[] = [
    { href: "/", label: tr("dashboard"), icon: "home" as const },
    ...SECTIONS.map((s) => ({ href: saleHref(s), label: tr(SECTION_META[s].sale), icon: SECTION_META[s].icon, group: gBill })),
    { href: "/quotations", label: tr("quotations"), icon: "quote" as const, group: gBill },
    ...(may("stock.browse") ? [
      { href: "/products", label: tr("products"), icon: "package" as const, group: gShop },
      { href: "/paints", label: tr("paintShadesMenu"), icon: "palette" as const, group: gShop },
    ] : []),
    { href: "/customers", label: tr("customers"), icon: "users" as const, group: gShop },
    ...(may("purchase.manage") ? [{ href: "/purchases", label: tr("purchases"), icon: "truck" as const, group: gShop }] : []),
    { href: "/bills", label: tr("billsAll"), icon: "file" as const, group: gAcc },
    ...(may("expense.manage") ? [{ href: "/expenses", label: tr("expenses"), icon: "wallet" as const, group: gAcc }] : []),
    ...(may("day_close.create") ? [{ href: "/day-close", label: tr("dayClose"), icon: "lock" as const, group: gAcc }] : []),
    ...(may("report.basic") ? [{ href: "/reports", label: tr(may("report.profit") ? "reports" : "reportsBasic"), icon: "chart" as const, group: gAcc }] : []),
    ...(may("total_mall.view") ? [{ href: "/total-mall", label: tr("totalMall"), icon: "coins" as const, group: gAcc }] : []),
    ...(may("label.print") ? [{ href: "/labels", label: tr("labels"), icon: "tag" as const, group: gSet }] : []),
    ...(may("backup.manage") ? [{ href: "/backup", label: tr("backupTitle"), icon: "database" as const, group: gSet }] : []),
    ...(may("settings.manage") ? [{ href: "/settings", label: tr("settings"), icon: "settings" as const, group: gSet }] : []),
    // AI Assistant menu hidden for now (owner's decision, 16 Dec 2026): the AI comes later (docs/AI-ACTIONS-SPEC.md).
  ];

  return (
    <I18nProvider lang={lang} shop={getShop(getDb())}>
      <div className="md:flex min-h-screen" dir={lang === "ur" ? "rtl" : "ltr"} lang={lang === "ur" ? "ur" : "en"}>
        <Sidebar items={items} userName={user.name} role={tr(user.role)} lang={lang} />
        <main className="flex-1 min-w-0 px-4 py-5 md:px-8 md:py-7">
          <OfflineStatus />
          {children}
        </main>
      </div>
      {/* SRS US-06: lock after LOCK_MINUTES without use (default 5; 0 turns it off). */}
      <IdleLock minutes={lockMinutes()} userName={user.name} />
    </I18nProvider>
  );
}

function lockMinutes(): number {
  const v = Number(process.env.LOCK_MINUTES ?? 5);
  return Number.isFinite(v) && v >= 0 ? v : 5;
}
