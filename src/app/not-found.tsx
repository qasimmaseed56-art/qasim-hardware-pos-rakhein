import Link from "next/link";
import { Icon } from "@/components/Icon";

export default function NotFound() {
  return (
    <div className="grid min-h-[70vh] place-items-center p-6">
      <div className="max-w-sm text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-slate-100 text-slate-500"><Icon name="search" className="size-6" /></span>
        <h1 className="mt-4 text-xl font-semibold text-slate-900">Page not found · Ye page nahi mila</h1>
        <p className="mt-1 text-sm text-slate-500">The link may be old, or the record was removed.</p>
        <Link href="/" className="btn-primary mt-5"><Icon name="home" className="size-4" />Dashboard</Link>
      </div>
    </div>
  );
}
