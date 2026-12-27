import { getDb } from "./db";
import { runScheduledWork } from "./services/backup";
import { copyBeforeExit, runCopies } from "./services/backup-copies";
import { saveWaitingPdfs } from "./services/bill-pdf";

const g = globalThis as unknown as { __qhBackupTimer?: ReturnType<typeof setInterval> };

/**
 * Every minute: make the daily backup when its time has come (also later the same day if the PC was off at that time),
 * make the hourly quick copy, fill the second backup folder, send waiting backups to Google Drive when there is internet,
 * and write the bill PDFs that are still waiting. Set BACKUP_SCHEDULER=off to turn it off.
 */
export function startBackupScheduler() {
  if (g.__qhBackupTimer || process.env.BACKUP_SCHEDULER === "off") return;
  const log = (what: string) => (e: unknown) => console.error(`[${what}]`, e instanceof Error ? e.message : e);
  const tick = () => {
    runScheduledWork(getDb()).catch(log("backup")).then(() => runCopies(getDb())).catch(log("backup copy"));
    saveWaitingPdfs(getDb()).catch(log("bill pdf"));
  };
  g.__qhBackupTimer = setInterval(tick, 60_000);
  g.__qhBackupTimer.unref?.();
  setTimeout(tick, 15_000).unref?.();

  // Closing the black window on Windows arrives as SIGHUP; Ctrl+C and Ctrl+Break as SIGINT and SIGBREAK.
  let done = false;
  for (const signal of ["SIGHUP", "SIGINT", "SIGTERM", "SIGBREAK"] as const) {
    process.prependOnceListener(signal, () => {
      if (!done) {
        done = true;
        try { copyBeforeExit(getDb()); } catch (e) { log("backup copy")(e); }
      }
      // Next.js closes the server itself on SIGINT and SIGTERM; for the others nobody else would.
      if (process.listenerCount(signal) === 0) process.exit(0);
    });
  }
}
