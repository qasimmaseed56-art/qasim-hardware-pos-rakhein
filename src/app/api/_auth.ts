import { getReadyUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

/** Owner-only file routes (new SRS DT-08). */
export async function backupOwner() {
  const user = await getReadyUser();
  return user && can(user.role, "backup.manage") ? user : null;
}
