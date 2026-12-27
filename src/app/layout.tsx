import type { Metadata } from "next";
import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { getShop } from "@/lib/services/shop-profile";
import { themeVars } from "@/lib/theme";
import { shopFull } from "@/lib/shop";
import "./globals.css";

// The name and colour are the shop's own (Settings), so nothing here is fixed at build time.
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return { title: shopFull(getShop(getDb())), description: "Billing, stock and khata" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();
  return (
    <html lang="en" style={themeVars(getShop(getDb()))} className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
