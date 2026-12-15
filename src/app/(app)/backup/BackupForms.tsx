"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import {
  backupNowAction, disconnectDriveAction, listDriveBackupsAction, restoreBackupAction, saveBackupSettingsAction, sendBackupsNowAction,
} from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";
import { Icon } from "@/components/Icon";

export function BackupNow() {
  const tr = useT();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button className="btn-primary" disabled={pending} onClick={() => start(async () => {
        setMsg(null);
        const r = await backupNowAction();
        if (!r.ok) return setMsg({ ok: false, text: r.error });
        const d = r.data.drive;
        setMsg({
          ok: true,
          text: !d ? tr("backupDoneLocal") : d.error ? tr("backupDoneDriveLater") : tr("backupDoneDrive"),
        });
      })}>{pending ? tr("backupMaking") : <><Icon name="database" className="size-4" />{tr("backupNow")}</>}</button>
      {msg && <div className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</div>}
    </div>
  );
}

export function SendNow({ n }: { n: number }) {
  const tr = useT();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <button className="btn-light" disabled={pending} onClick={() => start(async () => {
        const r = await sendBackupsNowAction();
        setMsg(!r.ok ? r.error : r.data.error ? r.data.error : tr("backupDoneDrive"));
      })}>{pending ? tr("saving") : <><Icon name="cloud" className="size-4" />{tr("sendNow")} ({n})</>}</button>
      {msg && <span className="text-sm">{msg}</span>}
    </>
  );
}

export function DisconnectDrive() {
  const tr = useT();
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  if (!sure) return <button className="text-sm text-red-700 underline" onClick={() => setSure(true)}>{tr("driveDisconnect")}</button>;
  return (
    <span className="flex gap-2 items-center text-sm">
      {tr("driveDisconnectSure")}
      <button className="btn-danger !py-1 !px-2" disabled={pending} onClick={() => start(async () => { await disconnectDriveAction(); setSure(false); })}>{tr("yesRemove")}</button>
      <button className="btn-light !py-1 !px-2" onClick={() => setSure(false)}>{tr("back")}</button>
    </span>
  );
}

export function BackupSettingsForm({ auto, time }: { auto: boolean; time: string }) {
  const tr = useT();
  const [state, action, pending] = useActionState(saveBackupSettingsAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title"><Icon name="clock" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("autoBackup")}</h2>
      <label className="flex items-center gap-2"><input type="checkbox" name="auto" value="1" defaultChecked={auto} /> {tr("autoBackupOn")}</label>
      <div>
        <label className="label" htmlFor="bk-time">{tr("autoBackupTime")}</label>
        <input id="bk-time" type="time" name="time" className="input !w-40" defaultValue={time} required />
      </div>
      <p className="text-xs text-slate-500">{tr("autoBackupHint")}</p>
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700 text-sm"><Icon name="check" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("saved")}</div>}
      <button className="btn-primary" disabled={pending}>{pending ? tr("saving") : tr("save")}</button>
    </form>
  );
}

/** Restore asks for the Owner's password and says clearly what happens. */
export function RestoreButton({ backupId, driveFileId, label }: { backupId?: number; driveFileId?: string; label: string }) {
  const tr = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="text-sm text-amber-800 underline" onClick={() => setOpen(true)}><Icon name="refresh" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("restore")}</button>;
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 space-y-2 min-w-64 text-sm">
      <div className="font-semibold text-amber-900">{tr("restoreConfirm", { label })}</div>
      <div className="text-amber-900">{tr("restoreWarn")}</div>
      <input type="password" className="input !py-1" autoFocus placeholder={tr("yourPassword")} value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <div className="text-red-700">{error}</div>}
      <div className="flex gap-2">
        <button className="btn-danger !py-1 !px-2" disabled={pending || !password} onClick={() => start(async () => {
          setError(null);
          const r = await restoreBackupAction({ backupId, driveFileId, password });
          if (!r.ok) return setError(r.error);
          router.replace("/login?restored=1");
        })}>{pending ? tr("restoring") : tr("yesRestore")}</button>
        <button className="btn-light !py-1 !px-2" onClick={() => { setOpen(false); setPassword(""); setError(null); }}>{tr("back")}</button>
      </div>
    </div>
  );
}

export function DriveRestoreList() {
  const tr = useT();
  const [files, setFiles] = useState<{ id: string; name: string; size?: string; createdTime?: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="section-title me-auto"><Icon name="cloud" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("driveBackups")}</h2>
        <button className="btn-light" disabled={pending} onClick={() => start(async () => {
          setError(null);
          const r = await listDriveBackupsAction();
          if (r.ok) setFiles(r.data); else setError(r.error);
        })}>{pending ? tr("loading") : tr("showDriveBackups")}</button>
      </div>
      <ErrorBox error={error} />
      {files && (
        files.length ? (
          <table className="table">
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td dir="ltr">{f.name}</td>
                  <td className="text-sm text-slate-500">{f.size ? `${(Number(f.size) / 1048576).toFixed(1)} MB` : ""}</td>
                  <td><RestoreButton driveFileId={f.id} label={f.name} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-slate-500">{tr("noBackups")}</p>
      )}
    </div>
  );
}
