import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Qasim Hardware & Sanitary Store",
  description: "Billing, stock and khata",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
