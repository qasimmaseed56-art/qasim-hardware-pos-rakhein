import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isLoopback } from "@/lib/gdrive";
import { makeT, type LabelKey } from "@/lib/i18n";
import { backupDir, backupSettings, driveState, KEEP_LOCAL, listBackups } from "@/lib/services/backup";
import { copySettings, KEEP_QUICK, listCopies, otherDrives, secondState } from "@/lib/services/backup-copies";
import { formatDateTime } from "@/lib/time";
import { Badge } from "@/components/ui";
import { BackupNow, BackupSettingsForm, CopyList, CopySettingsForm, DisconnectDrive, DriveRestoreList, OldSoftwareImport, RestoreButton, SendNow } from "./BackupForms";
import { Icon } from "@/components/Icon";

const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// New SRS section 6.2: backup (database file + Excel) on this PC and on the owner's Google Drive, and restore.
export default async function BackupPage({ searchParams }: PageProps<"/backup">) {
  const user = await requireUser("backup.manage");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const db = getDb();
  const drive = driveState(db);
  const settings = backupSettings(db);
  const rows = listBackups(db, user);
  const second = secondState(db);
  const copies = (place: "pc" | "second") => listCopies(db, user, place).map((c) => ({ ...c, when: formatDateTime(c.at) }));
  const host = (await headers()).get("host") ?? "";
  const flash = typeof sp.drive === "string" ? sp.drive : "";
  const flashKey: Record<string, LabelKey> = {
    connected: "driveConnectedMsg", failed: "driveFailedMsg", cancelled: "driveCancelledMsg",
    not_configured: "driveNotConfigured", use_localhost: "driveUseLocalhost",
  };
  const pending = rows.filter((r) => r.drive_status === "pending").length;

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title !mb-0 me-auto">{tr("backupTitle")}</h1>
        <a href="/api/backup/excel" download className="btn-light"><Icon name="download" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("downloadExcel")}</a>
        <BackupNow />
      </div>
      {flash && flashKey[flash] && (
        <div className={`rounded-lg border px-4 py-3 ${flash === "connected" ? "bg-green-50 border-green-200 text-green-800" : "bg-amber-50 border-amber-200 text-amber-900"}`}>
          {tr(flashKey[flash])}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {/* Google Drive (DT-07: the owner's own account, shared with nobody) */}
        <div className="card space-y-2">
          <h2 className="section-title"><Icon name="cloud" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />Google Drive</h2>
          {!drive.configured ? (
            <>
              <p className="text-sm text-slate-700">{tr("driveNotConfigured")}</p>
              <p className="text-sm text-slate-500">{tr("driveSetupSee")}</p>
            </>
          ) : !drive.connected ? (
            <>
              <p className="text-sm text-slate-700">{tr("driveConnectInfo")}</p>
              {isLoopback(host)
                ? <a href="/api/google/connect" className="btn-primary inline-block"><Icon name="link" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("driveConnect")}</a>
                : <p className="text-sm font-semibold text-amber-800">{tr("driveUseLocalhost")}</p>}
            </>
          ) : (
            <>
              <div className="flex items-center gap-2"><Badge color="green"><Icon name="check" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("driveConnected")}</Badge><span className="text-sm" dir="ltr">{drive.email}</span></div>
              <p className="text-sm text-slate-600">{tr("driveFolderInfo")}</p>
              {drive.error && (
                <div className="rounded bg-amber-50 border border-amber-200 p-2 text-sm text-amber-900">
                  {drive.error.startsWith("auth:") ? tr("driveAuthProblem") : drive.error === "No internet" ? tr("driveNoInternet", { n: pending }) : drive.error}
                </div>
              )}
              <div className="flex flex-wrap gap-2 items-center">
                {pending > 0 && <SendNow n={pending} />}
                <DisconnectDrive />
              </div>
            </>
          )}
        </div>
        <BackupSettingsForm auto={settings.auto} time={settings.time} />
        <CopySettingsForm key={second.dir} hourly={copySettings(db).hourly} state={second} drives={otherDrives()} checked={second.okAt ? formatDateTime(second.okAt) : ""} keep={KEEP_QUICK} />
      </div>

      <div className="card !p-0 overflow-x-auto">
        <div className="px-5 pt-4 pb-3">
          <h2 className="section-title">{tr("backupList")}</h2>
          <p className="text-xs text-slate-500">{tr("backupFolderInfo", { dir: backupDir(), n: KEEP_LOCAL })}</p>
        </div>
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th>{tr("type")}</th><th>{tr("files")}</th><th>Google Drive</th><th></th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td>{formatDateTime(b.created_at)}<div className="text-xs text-slate-500">{b.user_name ?? (b.kind === "auto" ? tr("automatic") : "")}</div></td>
                <td>{tr(`bk_${b.kind}` as LabelKey)}</td>
                <td className="text-sm">
                  {b.on_this_pc ? (
                    <div className="flex flex-col">
                      <a className="link" href={`/api/backup/${b.id}/db`}><Icon name="database" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("databaseFile")} ({size(b.db_size)})</a>
                      <a className="link" href={`/api/backup/${b.id}/xlsx`}><Icon name="chart" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />Excel ({size(b.xlsx_size)})</a>
                    </div>
                  ) : <span className="text-slate-500">{tr("notOnThisPc")}</span>}
                </td>
                <td>
                  {b.drive_status === "uploaded" && <Badge color="green"><Icon name="check" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("driveUploaded")}</Badge>}
                  {b.drive_status === "pending" && <Badge color="amber"><Icon name="clock" className="size-3" />{tr("driveWaiting")}</Badge>}
                  {b.drive_status === "failed" && <Badge color="red">{tr("driveFailedShort")}</Badge>}
                  {b.drive_status === "off" && <span className="text-xs text-slate-400">—</span>}
                  {b.drive_error && b.drive_status !== "uploaded" && <div className="text-xs text-slate-500">{b.drive_error}</div>}
                </td>
                <td>{b.on_this_pc && <RestoreButton backupId={b.id} label={formatDateTime(b.created_at)} />}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="text-slate-500">{tr("noBackups")}</td></tr>}
          </tbody>
        </table>
      </div>

      <CopyList title={tr("copyQuickList")} files={copies("pc")} />
      <CopyList title={tr("copySecondList")} files={copies("second")} />

      {drive.connected && <DriveRestoreList />}

      <OldSoftwareImport />

      <div className="card text-sm text-slate-700 space-y-1">
        <h2 className="section-title"><Icon name="refresh" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("restoreHelpTitle")}</h2>
        <p>{tr("restoreHelp1")}</p>
        <p>{tr("restoreHelp2")}</p>
        <p>{tr("restoreHelp3")}</p>
      </div>
    </div>
  );
}
