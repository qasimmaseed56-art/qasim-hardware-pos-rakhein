// Google Drive for the backup (new SRS 6.2), using Google's REST API directly (no extra package).
// Scope `drive.file`: the app can only see and change files it created itself, in the owner's own Drive (DT-07).
// The OAuth client is a "Desktop app" client, so the sign-in must be done on the shop PC at http://localhost.

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const DRIVE_FOLDER_NAME = "Meezan Hardware and Paint Store Backup";
/** The folder name used before the shop name was fixed (16 Dec 2026); an existing folder keeps being used. */
export const OLD_DRIVE_FOLDER_NAME = "Qasim Hardware POS Backup";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";

export type Fetch = typeof fetch;
export type DriveFile = { id: string; name: string; size?: string; createdTime?: string; mimeType?: string };

export class DriveError extends Error {
  constructor(message: string, public status?: number, public authProblem = false) {
    super(message);
    this.name = "DriveError";
  }
}

export function googleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Google only accepts plain http redirects to the computer itself (localhost / 127.0.0.1). */
export function isLoopback(host: string): boolean {
  const h = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

export function authUrl(clientId: string, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: DRIVE_SCOPE,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  });
  return `${AUTH_URL}?${q}`;
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text) as { error?: string | { message?: string }; error_description?: string };
    if (typeof j.error === "string") return `${j.error}${j.error_description ? ": " + j.error_description : ""}`;
    if (j.error?.message) return j.error.message;
  } catch { /* not JSON */ }
  return text.slice(0, 200) || `HTTP ${res.status}`;
}

/** Exchanges the sign-in code for a refresh token (kept on the shop PC) and an access token. */
export async function exchangeCode(f: Fetch, cfg: { clientId: string; clientSecret: string }, code: string, redirectUri: string) {
  const res = await f(TOKEN_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  if (!res.ok) throw new DriveError(await readError(res), res.status, true);
  const j = await res.json() as { access_token: string; expires_in: number; refresh_token?: string };
  if (!j.refresh_token) throw new DriveError("Google did not return a refresh token", 400, true);
  return j;
}

export class Drive {
  private token: { value: string; until: number } | null = null;

  constructor(private f: Fetch, private cfg: { clientId: string; clientSecret: string }, private refreshToken: string) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.until > Date.now() + 60_000) return this.token.value;
    const res = await this.f(TOKEN_URL, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, refresh_token: this.refreshToken, grant_type: "refresh_token" }),
    });
    if (!res.ok) {
      const msg = await readError(res);
      // invalid_grant = the owner removed access, or the sign-in expired: connect again.
      throw new DriveError(msg, res.status, res.status === 400 || res.status === 401);
    }
    const j = await res.json() as { access_token: string; expires_in: number };
    this.token = { value: j.access_token, until: Date.now() + j.expires_in * 1000 };
    return j.access_token;
  }

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.f(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${await this.accessToken()}` } });
    if (!res.ok) throw new DriveError(await readError(res), res.status, res.status === 401);
    return res;
  }

  async userEmail(): Promise<string | null> {
    try {
      const res = await this.call(`${API}/about?fields=user(emailAddress)`);
      return ((await res.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? null;
    } catch { return null; }
  }

  /** Finds the backup folder this app made (also after a reinstall, same Google client), or makes it. */
  async ensureFolder(knownId?: string | null): Promise<string> {
    if (knownId) {
      try {
        const res = await this.call(`${API}/files/${encodeURIComponent(knownId)}?fields=id,trashed`);
        const j = await res.json() as { id: string; trashed?: boolean };
        if (!j.trashed) return j.id;
      } catch (e) { if (!(e instanceof DriveError) || e.status !== 404) throw e; }
    }
    // The new name first, then the old one, so backups already on Drive stay in the same folder.
    for (const name of [DRIVE_FOLDER_NAME, OLD_DRIVE_FOLDER_NAME]) {
      const q = `name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const found = await this.call(`${API}/files?${new URLSearchParams({ q, fields: "files(id,name)", spaces: "drive" })}`);
      const files = ((await found.json()) as { files: DriveFile[] }).files;
      if (files.length) return files[0].id;
    }
    const res = await this.call(`${API}/files?fields=id`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
    });
    return ((await res.json()) as { id: string }).id;
  }

  /** Resumable upload: works for large database files too. */
  async upload(folderId: string, name: string, mimeType: string, data: Buffer): Promise<string> {
    const start = await this.call(`${UPLOAD}/files?uploadType=resumable&fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mimeType, "X-Upload-Content-Length": String(data.length) },
      body: JSON.stringify({ name, parents: [folderId], mimeType }),
    });
    const location = start.headers.get("location");
    if (!location) throw new DriveError("Upload session was not started");
    const res = await this.f(location, {
      method: "PUT", headers: { "Content-Type": mimeType }, body: new Uint8Array(data),
    });
    if (!res.ok) throw new DriveError(await readError(res), res.status);
    return ((await res.json()) as { id: string }).id;
  }

  async list(folderId: string): Promise<DriveFile[]> {
    const q = `'${folderId}' in parents and trashed = false`;
    const out: DriveFile[] = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({ q, fields: "nextPageToken,files(id,name,size,createdTime,mimeType)", orderBy: "createdTime desc", pageSize: "200" });
      if (pageToken) params.set("pageToken", pageToken);
      const res = await this.call(`${API}/files?${params}`);
      const j = await res.json() as { files: DriveFile[]; nextPageToken?: string };
      out.push(...j.files);
      pageToken = j.nextPageToken ?? "";
    } while (pageToken && out.length < 2000);
    return out;
  }

  async download(fileId: string): Promise<Buffer> {
    const res = await this.call(`${API}/files/${encodeURIComponent(fileId)}?alt=media`);
    return Buffer.from(await res.arrayBuffer());
  }
}
