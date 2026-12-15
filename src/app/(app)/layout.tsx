import Sidebar, { type NavItem } from "@/components/Sidebar";
import { I18nProvider } from "@/components/I18n";
import OfflineStatus from "@/components/OfflineStatus";
import IdleLock from "@/components/IdleLock";
import { requireUser } from "@/lib/auth";
import { makeT, normLang } from "@/lib/i18n";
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
    { href: "/", label: tr("dashboard"), icon: "🏠" },
    ...SECTIONS.map((s) => ({ href: saleHref(s), label: tr(SECTION_META[s].sale), icon: SECTION_META[s].icon, group: gBill })),
    { href: "/quotations", label: tr("quotations"), icon: "📝", group: gBill },
    { href: "/products", label: tr("products"), icon: "📦", group: gShop },
    { href: "/paints", label: tr("paintShadesMenu"), icon: "🌈", group: gShop },
    { href: "/customers", label: tr("customers"), icon: "👥", group: gShop },
    ...(may("purchase.manage") ? [{ href: "/purchases", label: tr("purchases"), icon: "🚚", group: gShop }] : []),
    { href: "/bills", label: tr("bills"), icon: "📄", group: gAcc },
    ...(may("expense.manage") ? [{ href: "/expenses", label: tr("expenses"), icon: "💸", group: gAcc }] : []),
    { href: "/day-close", label: tr("dayClose"), icon: "🔒", group: gAcc },
    { href: "/reports", label: tr(may("report.profit") ? "reports" : "reportsBasic"), icon: "📊", group: gAcc },
    ...(may("total_mall.view") ? [{ href: "/total-mall", label: tr("totalMall"), icon: "💰", group: gAcc }] : []),
    ...(may("product.manage") ? [{ href: "/labels", label: tr("labels"), icon: "🏷️", group: gSet }] : []),
    ...(may("backup.manage") ? [{ href: "/backup", label: tr("backupTitle"), icon: "💾", group: gSet }] : []),
    ...(may("settings.manage") ? [{ href: "/settings", label: tr("settings"), icon: "⚙️", group: gSet }] : []),
    { href: "/ai", label: tr("ai"), icon: "🤖", soon: true, group: gSet },
  ];

  return (
    <I18nProvider lang={lang}>
      <div className="md:flex min-h-screen" dir={lang === "ur" ? "rtl" : "ltr"} lang={lang === "ur" ? "ur" : "en"}>
        <Sidebar items={items} userName={user.name} role={tr(user.role)} lang={lang} />
        <main className="flex-1 p-4 md:p-6 min-w-0">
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
