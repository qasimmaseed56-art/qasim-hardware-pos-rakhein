// Runs once when the server starts. Starts the backup timer (new SRS DT-01, DT-05) on the shop PC.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { startBackupScheduler } = await import("./lib/scheduler");
    startBackupScheduler();
  }
}
