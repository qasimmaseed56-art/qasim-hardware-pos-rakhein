import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listUsers } from "@/lib/services/users";
import { Badge } from "@/components/ui";
import { ChangePasswordForm, NewUserForm, RemoveDummyData, UserToggle } from "./SettingsForms";

export default async function SettingsPage() {
  const user = await requireUser("settings.manage");
  const db = getDb();
  const users = listUsers(db, user);
  const dummy = (db.prepare("SELECT COUNT(*) AS c FROM products WHERE is_dummy = 1 AND active = 1").get() as { c: number }).c;
  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="page-title">Settings</h1>

      <div className="card !p-0 overflow-x-auto">
        <h2 className="font-bold p-4 pb-2">Users</h2>
        <table className="table">
          <thead><tr><th>Naam</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td><td>{u.username}</td>
                <td><Badge color={u.role === "owner" ? "blue" : "gray"}>{u.role === "owner" ? "Owner" : "Cashier"}</Badge></td>
                <td>{u.active ? <Badge color="green">Active</Badge> : <Badge color="red">Band</Badge>}</td>
                <td>{u.id !== user.id && <UserToggle id={u.id} active={!!u.active} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-gray-500 px-4 pb-4">
          Cashier bill bana sakta hai aur udhaar wasool kar sakta hai, lekin purchase price, profit, Total Mall, settings nahi dekh sakta, aur bill cancel ya price change nahi kar sakta.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <NewUserForm />
        <ChangePasswordForm />
      </div>

      {dummy > 0 && <RemoveDummyData count={dummy} />}
    </div>
  );
}
