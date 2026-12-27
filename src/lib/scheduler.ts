import { getDb } from "./db";
import { runScheduledWork } from "./services/backup";
import { saveWaitingPdfs } from "./services/bill-pdf";

const g = globalThis as unknown as { __qhBackupTimer?: ReturnType<typeof setInterval> };

/**
 * Every minute: make the daily backup when its time has come (also later the same day if the PC was off at that time),
 * send waiting backups to Google Drive when there is internet, and write the bill PDFs that are
 * still waiting. Set BACKUP_SCHEDULER=off to turn it off.
 */
export function startBackupScheduler() {
  if (g.__qhBackupTimer || process.env.BACKUP_SCHEDULER === "off") return;
  const tick = () => {
    runScheduledWork(getDb()).catch((e) => console.error("[backup]", e instanceof Error ? e.message : e));
    saveWaitingPdfs(getDb()).catch((e) => console.error("[bill pdf]", e instanceof Error ? e.message : e));
  };
  g.__qhBackupTimer = setInterval(tick, 60_000);
  g.__qhBackupTimer.unref?.();
  setTimeout(tick, 15_000).unref?.();
}
