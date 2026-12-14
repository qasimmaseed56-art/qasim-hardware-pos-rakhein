import { getDb } from "./db";
import { runScheduledWork } from "./services/backup";

const g = globalThis as unknown as { __qhBackupTimer?: ReturnType<typeof setInterval> };

/**
 * Every minute: make the daily backup when its time has come (also later the same day if the PC was off at that time),
 * and send waiting backups to Google Drive when there is internet. Set BACKUP_SCHEDULER=off to turn it off.
 */
export function startBackupScheduler() {
  if (g.__qhBackupTimer || process.env.BACKUP_SCHEDULER === "off") return;
  const tick = () => {
    runScheduledWork(getDb()).catch((e) => console.error("[backup]", e instanceof Error ? e.message : e));
  };
  g.__qhBackupTimer = setInterval(tick, 60_000);
  g.__qhBackupTimer.unref?.();
  setTimeout(tick, 15_000).unref?.();
}
