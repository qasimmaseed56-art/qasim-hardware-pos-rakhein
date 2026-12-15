import Sidebar, { type NavItem } from "@/components/Sidebar";
import { I18nProvider } from "@/components/I18n";
import OfflineStatus from "@/components/OfflineStatus";
import IdleLock from "@/components/IdleLock";
import { requireUser } from "@/lib/auth";
import { makeT, normLang } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const lang = normLang(user.language);
  const tr = makeT(lang);
  const may = (p: Parameters<typeof can>[1]) => can(user.role, p);

  // Fixed side menu (spec 3.2). Owner-only items are hidden from Cashier and also blocked on the server.
  const items: NavItem[] = [
    { href: "/", label: tr("dashboard"), icon: "🏠" },
    { href: "/sale", label: tr("sectionAShort"), icon: "🧾" },
    { href: "/sale?section=paint", label: tr("sectionPaintSale"), icon: "🖌️" },
    { href: "/paints", label: tr("paintsHome"), icon: "🎨" },
    { href: "/products", label: tr("products"), icon: "📦" },
    { href: "/customers", label: tr("customers"), icon: "👥" },
    ...(may("purchase.manage") ? [{ href: "/purchases", label: tr("purchases"), icon: "🚚" }] : []),
    ...(may("expense.manage") ? [{ href: "/expenses", label: tr("expenses"), icon: "💸" }] : []),
    { href: "/reports", label: tr(may("report.profit") ? "reports" : "reportsBasic"), icon: "📊" },
    ...(may("total_mall.view") ? [{ href: "/total-mall", label: tr("totalMall"), icon: "💰" }] : []),
    { href: "/ai", label: tr("ai"), icon: "🤖", soon: true },
    ...(may("backup.manage") ? [{ href: "/backup", label: tr("backupTitle"), icon: "💾" }] : []),
    ...(may("settings.manage") ? [{ href: "/settings", label: tr("settings"), icon: "⚙️" }] : []),
  ];
  const extra: NavItem[] = [
    { href: "/bills", label: tr("bills"), icon: "📄" },
    { href: "/quotations", label: tr("quotations"), icon: "📝" },
    { href: "/day-close", label: tr("dayClose"), icon: "🔒" },
    ...(may("product.manage") ? [{ href: "/labels", label: tr("labels"), icon: "🏷️" }] : []),
  ];

  return (
    <I18nProvider lang={lang}>
      <div className="md:flex min-h-screen" dir={lang === "ur" ? "rtl" : "ltr"} lang={lang === "ur" ? "ur" : "en"}>
        <Sidebar items={items} extra={extra} userName={user.name} role={tr(user.role)} lang={lang} />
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
