import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { pdfSettings, waitingPdfs } from "@/lib/services/bill-pdf";
import { getCashierRules } from "@/lib/services/cashier-rules";
import { directPrint } from "@/lib/services/print-settings";
import { listFailedLogins, listUsers } from "@/lib/services/users";
import { formatDateTime } from "@/lib/time";
import { Badge } from "@/components/ui";
import { getShop } from "@/lib/services/shop-profile";
import ShopForm from "./ShopForm";
import { CashierLimitsForm, ChangePasswordForm, DirectPrintForm, PdfSettingsForm, NewUserForm, RemoveDummyData, SetPasswordButton, SetPinButton, UserToggle } from "./SettingsForms";

export default async function SettingsPage() {
  const user = await requireUser("settings.manage");
  const tr = makeT(user.language);
  const db = getDb();
  const users = listUsers(db, user);
  const failed = listFailedLogins(db, user, 20);
  const dummy = (db.prepare("SELECT COUNT(*) AS c FROM products WHERE is_dummy = 1 AND active = 1").get() as { c: number }).c;
  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">{tr("settings")}</h1>

      <ShopForm shop={getShop(db)} />

      <div className="card !p-0 overflow-x-auto">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("users")}</h2>
        <table className="table">
          <thead><tr><th>{tr("name")}</th><th>{tr("username")}</th><th>{tr("role")}</th><th>{tr("status")}</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td><td>{u.username}</td>
                <td><Badge color={u.role === "owner" ? "blue" : "gray"}>{tr(u.role)}</Badge></td>
                <td>{u.active ? <Badge color="green">{tr("active")}</Badge> : <Badge color="red">{tr("inactive")}</Badge>}</td>
                <td><div className="flex flex-wrap items-center gap-3">{u.active ? <SetPinButton id={u.id} name={u.name} hasPin={!!u.has_pin} /> : null}{u.id !== user.id && <SetPasswordButton id={u.id} name={u.name} />}{u.id !== user.id && <UserToggle id={u.id} active={!!u.active} />}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-4 pb-2 text-sm text-slate-500">{tr("pinHint")}</p>
        <p className="text-sm text-slate-500 px-4 pb-4">{tr("cashierRules")}</p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <CashierLimitsForm key={JSON.stringify(getCashierRules(db))} {...getCashierRules(db)} />
        <PdfSettingsForm key={JSON.stringify(pdfSettings(db))} {...pdfSettings(db)} waiting={waitingPdfs(db)} />
        {process.env.MEEZAN_WINDOW === "1" && <DirectPrintForm key={String(directPrint(db))} on={directPrint(db)} />}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <NewUserForm />
        <ChangePasswordForm />
      </div>

      <div className="card !p-0 overflow-x-auto">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("failedLogins")}</h2>
        {failed.length ? (
          <table className="table">
            <thead><tr><th>{tr("date")}</th><th>{tr("username2")}</th></tr></thead>
            <tbody>
              {failed.map((f) => <tr key={f.id}><td>{formatDateTime(f.created_at)}</td><td dir="ltr">{f.username}{f.blocked ? <span className="ms-2 rounded bg-red-50 px-1.5 text-xs font-semibold text-red-700">{tr("loginLockedNote")}</span> : null}</td></tr>)}
            </tbody>
          </table>
        ) : <p className="px-4 pb-4 text-slate-500">{tr("failedLoginsNone")}</p>}
      </div>

      {dummy > 0 && <RemoveDummyData count={dummy} />}
    </div>
  );
}
