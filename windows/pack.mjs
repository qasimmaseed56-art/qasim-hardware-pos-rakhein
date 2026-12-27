// Puts the files of the Windows program together in dist/files, after `MEEZAN_STANDALONE=1 next build`:
//   app/  the built software, shop.mjs and take-old-data.mjs      node/  Node.js itself, named MeezanServer.exe
import fs from "node:fs";
import path from "node:path";

const out = path.join("dist", "files"), app = path.join(out, "app");
fs.rmSync(out, { recursive: true, force: true });
// Only what runs: Next.js also copies documents, tests and the like next to it.
for (const f of [".next", "node_modules", "package.json", "server.js"]) fs.cpSync(path.join(".next", "standalone", f), path.join(app, f), { recursive: true, dereference: true });
fs.cpSync(path.join(".next", "static"), path.join(app, ".next", "static"), { recursive: true });
fs.cpSync("public", path.join(app, "public"), { recursive: true });
for (const f of ["shop.mjs", "take-old-data.mjs"]) fs.copyFileSync(path.join("windows", f), path.join(app, f));
fs.mkdirSync(path.join(out, "node"));
fs.copyFileSync(process.execPath, path.join(out, "node", "MeezanServer.exe"));
// Nothing of a shop may ever travel inside the program.
for (const f of ["data", "backups", "bill-pdf", ".env.local", ".env"]) if (fs.existsSync(path.join(app, f))) throw new Error(`${f} must not be packed`);
console.log("packed", fs.readdirSync(app).join(" "));
