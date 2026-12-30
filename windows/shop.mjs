// Runs the installed Windows version: starts the shop software hidden, opens it in a window of its own, and shuts it
// (with a last backup copy) when that window is closed. MeezanPOS.exe (launcher.cs) starts this file.
//
// Everything of the shop is beside the program, never inside it: C:\MeezanPOS\data, backups, bill-pdf, .env.local.
// An update replaces only the "app" folder.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

const app = path.dirname(fileURLToPath(import.meta.url));
const home = path.resolve(process.env.MEEZAN_HOME ?? path.join(app, ".."));
/** Exit codes that launcher.cs explains to the person. */
const PORT_BUSY = 3, NOT_STARTED = 4;

for (const d of ["data", "backups", "logs"]) fs.mkdirSync(path.join(home, d), { recursive: true });
logToFile(path.join(home, "logs", "shop.log"));

process.env.DATABASE_FILE = path.join(home, "data", "shop.db");
process.env.BACKUP_DIR = path.join(home, "backups");
process.env.BILL_PDF_DIR = path.join(home, "bill-pdf");
process.env.MEEZAN_WINDOW = "1";
// Google Drive keys and other settings of this PC. The places above stay as they are: a value already set is not replaced.
const env = path.join(home, ".env.local");
if (fs.existsSync(env)) process.loadEnvFile(env);
process.env.PORT ||= "3000";
const url = `http://localhost:${process.env.PORT}`;

if (await isOurs()) {
  // Already running (the icon was clicked twice): only show the window.
  console.log("already running");
  openWindow()?.unref();
  process.exit(0);
}
if (await portBusy()) {
  console.error(`port ${process.env.PORT} is used by another program`);
  process.exit(PORT_BUSY);
}

console.log(`starting, data in ${home}`);
await import(pathToFileURL(path.join(app, "server.js")).href);
const until = Date.now() + 60_000;
while (!(await isOurs())) {
  if (Date.now() > until) { console.error("did not start in a minute"); process.exit(NOT_STARTED); }
  await new Promise((r) => setTimeout(r, 200));
}
console.log("ready");

const opened = Date.now();
const win = openWindow();
if (!win) {
  // No Edge or Chrome: the usual browser. Nobody can tell when that is closed, so the software stays on until the PC is shut.
  console.log("no Edge or Chrome found, using the default browser");
  spawn("cmd", ["/c", "start", "", url], { windowsHide: true, detached: true, stdio: "ignore" }).unref();
} else {
  win.on("error", (e) => console.error("window:", e.message));
  win.on("exit", () => {
    // Gone at once means a window of ours that was still open took over: then it is not closed, so stay on.
    if (Date.now() - opened < 4000) return console.log("window handed over");
    console.log("window closed");
    // The same as closing the black window of START.bat: lib/scheduler.ts makes a last copy and ends the program.
    process.emit("SIGHUP", "SIGHUP");
    process.exit(0);
  });
}

async function isOurs() {
  try {
    const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok && (await r.json()).app === "meezan-pos";
  } catch { return false; }
}

function portBusy() {
  return new Promise((resolve) => {
    const s = net.connect({ port: Number(process.env.PORT), host: "127.0.0.1" });
    s.on("connect", () => { s.destroy(); resolve(true); });
    s.on("error", () => resolve(false));
  });
}

/** Edge (part of Windows) or Chrome, without tabs and address bar, with a profile of its own. */
function openWindow() {
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const exe = [process.env.MEEZAN_BROWSER, ...["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"]
    .flatMap((p) => roots.map((r) => path.join(r, p)))].find((p) => p && fs.existsSync(p));
  if (!exe) return null;
  return spawn(exe, [
    `--app=${url}`, `--user-data-dir=${path.join(home, "window")}`, "--start-maximized",
    "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--disable-sync",
    ...(directPrint() ? ["--kiosk-printing"] : []),   // prints at once on the PC's default printer, without asking
    ...(process.env.MEEZAN_BROWSER_ARGS?.split(" ") ?? []),
  ], { stdio: "ignore", detached: true });
}

/** Settings → "Print straight away". On until the Owner turns it off. */
function directPrint() {
  try {
    const db = new DatabaseSync(process.env.DATABASE_FILE, { readOnly: true });
    try { return db.prepare("SELECT value FROM app_settings WHERE key = 'direct_print'").get()?.value !== "0"; } finally { db.close(); }
  } catch { return true; }
}

/** There is no black window to read, so what the software says goes to a file (started again when it gets long). */
function logToFile(file) {
  try { if (fs.statSync(file).size > 1_000_000) fs.renameSync(file, `${file}.old`); } catch { /* first start */ }
  const write = (chunk) => { try { fs.appendFileSync(file, chunk); } catch { /* disk full: go on without a log */ } return true; };
  for (const s of [process.stdout, process.stderr]) s.write = (chunk, enc, cb) => { write(chunk); (typeof enc === "function" ? enc : cb)?.(); return true; };
  write(`\n--- ${new Date().toISOString()} ---\n`);
}
