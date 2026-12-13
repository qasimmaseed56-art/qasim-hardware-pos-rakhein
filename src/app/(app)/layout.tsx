import Sidebar, { type NavItem } from "@/components/Sidebar";
import { requireUser } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const L = user.language;
  const owner = (p: Parameters<typeof can>[1]) => can(user.role, p);

  // Fixed side menu (spec 3.2). Owner-only items are hidden from Cashier and also blocked on the server.
  const items: NavItem[] = [
    { href: "/", label: t(L, "dashboard"), icon: "🏠" },
    { href: "/sale", label: t(L, "newSale"), icon: "🧾" },
    { href: "/products", label: t(L, "products"), icon: "📦" },
    { href: "/customers", label: t(L, "customers"), icon: "👥" },
    ...(owner("product.manage") ? [{ href: "/purchases", label: t(L, "purchases"), icon: "🚚", soon: true }] : []),
    { href: "/reports", label: t(L, owner("report.profit") ? "reports" : "reportsBasic"), icon: "📊" },
    ...(owner("total_mall.view") ? [{ href: "/total-mall", label: t(L, "totalMall"), icon: "💰" }] : []),
    { href: "/ai", label: t(L, "ai"), icon: "🤖", soon: true },
    ...(owner("settings.manage") ? [{ href: "/settings", label: t(L, "settings"), icon: "⚙️" }] : []),
  ];
  const extra: NavItem[] = [
    { href: "/bills", label: t(L, "bills"), icon: "📄" },
    { href: "/day-close", label: t(L, "dayClose"), icon: "🔒" },
  ];

  return (
    <div className="md:flex min-h-screen" dir={L === "ur" ? "rtl" : "ltr"}>
      <Sidebar items={items} extra={extra} userName={user.name} role={user.role} lang={L} logoutLabel={t(L, "logout")} />
      <main className="flex-1 p-4 md:p-6 min-w-0" dir="ltr">{children}</main>
    </div>
  );
}
