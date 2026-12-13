import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listUsers } from "@/lib/services/users";
import { Badge } from "@/components/ui";
import { ChangePasswordForm, NewUserForm, RemoveDummyData, UserToggle } from "./SettingsForms";

export default async function SettingsPage() {
  const user = await requireUser("settings.manage");
  const tr = makeT(user.language);
  const db = getDb();
  const users = listUsers(db, user);
  const dummy = (db.prepare("SELECT COUNT(*) AS c FROM products WHERE is_dummy = 1 AND active = 1").get() as { c: number }).c;
  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">{tr("settings")}</h1>

      <div className="card !p-0 overflow-x-auto">
        <h2 className="font-bold p-4 pb-2">{tr("users")}</h2>
        <table className="table">
          <thead><tr><th>{tr("name")}</th><th>{tr("username")}</th><th>{tr("role")}</th><th>{tr("status")}</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td><td>{u.username}</td>
                <td><Badge color={u.role === "owner" ? "blue" : "gray"}>{tr(u.role)}</Badge></td>
                <td>{u.active ? <Badge color="green">{tr("active")}</Badge> : <Badge color="red">{tr("inactive")}</Badge>}</td>
                <td>{u.id !== user.id && <UserToggle id={u.id} active={!!u.active} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-gray-500 px-4 pb-4">{tr("cashierRules")}</p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <NewUserForm />
        <ChangePasswordForm />
      </div>

      {dummy > 0 && <RemoveDummyData count={dummy} />}
    </div>
  );
}
