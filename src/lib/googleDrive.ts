import type { Annotation } from '../types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DATA_FOLDER = 'PDF Reader Data';

type PickerFile = { id: string; name: string; mimeType?: string };
type GoogleTokenResponse = { access_token?: string; error?: string; error_description?: string };

declare global {
  interface Window {
    google?: any;
    gapi?: any;
  }
}

function getConfig() {
  return {
    clientId: import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined,
    apiKey: import.meta.env.VITE_GOOGLE_API_KEY as string | undefined,
    appId: import.meta.env.VITE_GOOGLE_APP_ID as string | undefined,
  };
}

function loadScript(src: string, id: string): Promise<void> {
  const existing = document.getElementById(id) as HTMLScriptElement | null;
  if (existing?.dataset.loaded === 'true') return Promise.resolve();
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Could not load ' + src)), { once: true });
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => { script.dataset.loaded = 'true'; resolve(); };
    script.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(script);
  });
}

async function loadGoogleLibraries() {
  await Promise.all([
    loadScript('https://accounts.google.com/gsi/client', 'google-identity-services'),
    loadScript('https://apis.google.com/js/api.js', 'google-api-client'),
  ]);
  await new Promise<void>((resolve) => window.gapi.load('picker', resolve));
}

export async function connectGoogle(): Promise<string> {
  const { clientId } = getConfig();
  if (!clientId) throw new Error('Set VITE_GOOGLE_CLIENT_ID in your .env file.');
  await loadGoogleLibraries();

  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (result: GoogleTokenResponse) => {
        if (result.error || !result.access_token) {
          reject(new Error(result.error_description || result.error || 'Google sign-in failed.'));
        } else {
          resolve(result.access_token);
        }
      },
      error_callback: (error: { message?: string }) => reject(new Error(error.message || 'Google sign-in failed.')),
    });
    client.requestAccessToken({ prompt: 'consent' });
  });
}

export async function pickPdfFromDrive(accessToken: string): Promise<PickerFile | null> {
  const { apiKey, appId } = getConfig();
  if (!apiKey || !appId) throw new Error('Set VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID in .env.');
  await loadGoogleLibraries();

  return new Promise((resolve, reject) => {
    const picker = new window.google.picker.PickerBuilder()
      .setAppId(appId)
      .setOAuthToken(accessToken)
      .setDeveloperKey(apiKey)
      .setOrigin(window.location.protocol + '//' + window.location.host)
      .addView(new window.google.picker.DocsView(window.google.picker.ViewId.DOCS).setMimeTypes('application/pdf').setIncludeFolders(false))
      .setTitle('Choose a PDF from Google Drive')
      .setCallback((data: any) => {
        if (data.action === window.google.picker.Action.CANCEL) resolve(null);
        if (data.action === window.google.picker.Action.PICKED) {
          const file = data.docs?.[0] as PickerFile | undefined;
          resolve(file ?? null);
        }
      })
      .build();
    try {
      picker.setVisible(true);
    } catch (error) {
      reject(error instanceof Error ? error : new Error('Could not open Google Picker.'));
    }
  });
}

async function driveRequest<T>(accessToken: string, url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: 'Bearer ' + accessToken, ...(init.headers ?? {}) },
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error('Google Drive API (' + response.status + '): ' + (detail || response.statusText));
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

type DriveFile = { id: string; name: string; mimeType: string };

async function findFile(accessToken: string, q: string): Promise<DriveFile | null> {
  const url = DRIVE_API + '/files?q=' + encodeURIComponent(q) + '&spaces=drive&pageSize=10&fields=files(id,name,mimeType)';
  const result = await driveRequest<{ files?: DriveFile[] }>(accessToken, url);
  return result.files?.[0] ?? null;
}

async function ensureDataFolder(accessToken: string): Promise<string> {
  const escaped = DATA_FOLDER.replace(/'/g, "\\'");
  const existing = await findFile(accessToken, "name = '" + escaped + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
  if (existing) return existing.id;
  const created = await driveRequest<{ id: string }>(accessToken, DRIVE_API + '/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: DATA_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return created.id;
}

async function readJson<T>(accessToken: string, fileId: string): Promise<T> {
  const response = await fetch(DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media', {
    headers: { Authorization: 'Bearer ' + accessToken },
  });
  if (!response.ok) throw new Error('Could not read annotations from Google Drive (' + response.status + ').');
  return response.json() as Promise<T>;
}

async function writeJson(accessToken: string, folderId: string, name: string, value: unknown): Promise<void> {
  const escaped = name.replace(/'/g, "\\'");
  const existing = await findFile(accessToken, "'" + folderId + "' in parents and name = '" + escaped + "' and trashed = false");
  if (existing) {
    await driveRequest<unknown>(accessToken, UPLOAD_API + '/files/' + encodeURIComponent(existing.id) + '?uploadType=media', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(value),
    });
    return;
  }

  const boundary = 'margin_' + crypto.randomUUID().replace(/-/g, '');
  const metadata = { name, mimeType: 'application/json', parents: [folderId] };
  const body = [
    '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(metadata),
    '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(value),
    '--' + boundary + '--', '',
  ].join('\\r\\n');
  await driveRequest<unknown>(accessToken, UPLOAD_API + '/files?uploadType=multipart', {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
    body,
  });
}

export async function getDrivePdf(accessToken: string, fileId: string): Promise<Uint8Array> {
  const response = await fetch(DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media', {
    headers: { Authorization: 'Bearer ' + accessToken },
  });
  if (!response.ok) throw new Error('Could not download PDF from Drive (' + response.status + ').');
  return new Uint8Array(await response.arrayBuffer());
}

export async function loadAnnotations(accessToken: string, documentId: string): Promise<Annotation[]> {
  const folderId = await ensureDataFolder(accessToken);
  const file = await findFile(accessToken, "'" + folderId + "' in parents and name = 'annotations-" + documentId + ".json' and trashed = false");
  if (!file) return [];
  const data = await readJson<{ documentId: string; annotations: Annotation[] }>(accessToken, file.id);
  if (data.documentId !== documentId || !Array.isArray(data.annotations)) return [];
  return data.annotations;
}

export async function saveAnnotations(accessToken: string, documentId: string, annotations: Annotation[]): Promise<void> {
  const folderId = await ensureDataFolder(accessToken);
  await writeJson(accessToken, folderId, 'annotations-' + documentId + '.json', {
    version: 1,
    documentId,
    updatedAt: new Date().toISOString(),
    annotations,
  });
}
