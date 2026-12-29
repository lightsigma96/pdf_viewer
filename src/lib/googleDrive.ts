import type { Annotation } from '../types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
const LIBRARY_FOLDER_NAME = 'research_papers_pdfs';

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
};

export type SavedDriveDocument = {
  folderId: string;
  fileId: string;
  name: string;
  modifiedTime?: string;
  legacyLocation?: boolean;
};

type GoogleTokenResponse = {
  access_token?: string;
  error?: string;
  error_description?: string;
};

declare global {
  interface Window {
    google?: any;
  }
}

function getClientId(): string | undefined {
  return import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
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
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(script);
  });
}

async function loadGoogleIdentity(): Promise<void> {
  await loadScript('https://accounts.google.com/gsi/client', 'google-identity-services');
}

export async function connectGoogle(): Promise<string> {
  const clientId = getClientId();
  if (!clientId) throw new Error('Set VITE_GOOGLE_CLIENT_ID in your .env file.');

  await loadGoogleIdentity();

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
      error_callback: (error: { message?: string }) => {
        reject(new Error(error.message || 'Google sign-in failed.'));
      },
    });

    client.requestAccessToken({ prompt: 'consent' });
  });
}

async function driveRequest<T>(
  accessToken: string,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + accessToken,
      ...(init.headers ?? {}),
    },
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(
      'Google Drive API (' + response.status + '): ' +
      (responseText || response.statusText),
    );
  }

  return (responseText ? JSON.parse(responseText) : undefined) as T;
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function listFiles(
  accessToken: string,
  query: string,
): Promise<DriveFile[]> {
  const params = new URLSearchParams({
    q: query,
    spaces: 'drive',
    pageSize: '100',
    orderBy: 'name',
    fields: 'files(id,name,mimeType,modifiedTime)',
  });
  const result = await driveRequest<{ files?: DriveFile[] }>(
    accessToken,
    DRIVE_API + '/files?' + params.toString(),
  );
  return result.files ?? [];
}

async function findFile(
  accessToken: string,
  query: string,
): Promise<DriveFile | null> {
  const files = await listFiles(accessToken, query);
  return files[0] ?? null;
}

function folderNameForPdf(fileName: string): string {
  const withoutExtension = fileName.replace(/\\.pdf$/i, '').trim();
  return withoutExtension || 'PDF Document';
}

async function findLibraryFolder(accessToken: string): Promise<DriveFile | null> {
  return findFile(
    accessToken,
    "'root' in parents and name = '" + escapeDriveQuery(LIBRARY_FOLDER_NAME) +
    "' and mimeType = '" + FOLDER_MIME_TYPE + "' and trashed = false",
  );
}

async function ensureLibraryFolder(accessToken: string): Promise<DriveFile> {
  const existing = await findLibraryFolder(accessToken);
  if (existing) return existing;

  return driveRequest<DriveFile>(
    accessToken,
    DRIVE_API + '/files?fields=id,name,mimeType',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: LIBRARY_FOLDER_NAME,
        mimeType: FOLDER_MIME_TYPE,
        parents: ['root'],
      }),
    },
  );
}

async function findDocumentFolder(
  accessToken: string,
  libraryFolderId: string,
  folderName: string,
): Promise<DriveFile | null> {
  return findFile(
    accessToken,
    "'" + libraryFolderId + "' in parents and name = '" +
    escapeDriveQuery(folderName) + "' and mimeType = '" +
    FOLDER_MIME_TYPE + "' and trashed = false",
  );
}

async function ensureDocumentFolder(
  accessToken: string,
  libraryFolderId: string,
  folderName: string,
): Promise<DriveFile> {
  const existing = await findDocumentFolder(accessToken, libraryFolderId, folderName);
  if (existing) return existing;

  return driveRequest<DriveFile>(
    accessToken,
    DRIVE_API + '/files?fields=id,name,mimeType',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: folderName,
        mimeType: FOLDER_MIME_TYPE,
        parents: [libraryFolderId],
      }),
    },
  );
}

async function findChildFile(
  accessToken: string,
  folderId: string,
  fileName: string,
): Promise<DriveFile | null> {
  return findFile(
    accessToken,
    "'" + folderId + "' in parents and name = '" +
    escapeDriveQuery(fileName) + "' and trashed = false",
  );
}

async function uploadOrReplaceFile(
  accessToken: string,
  folderId: string,
  fileName: string,
  content: Blob,
  mimeType: string,
  existingFileId?: string,
): Promise<DriveFile> {
  const isUpdate = Boolean(existingFileId);
  const endpoint = isUpdate
    ? UPLOAD_API + '/files/' + encodeURIComponent(existingFileId!) + '?uploadType=resumable&fields=id,name,mimeType'
    : UPLOAD_API + '/files?uploadType=resumable&fields=id,name,mimeType';

  const metadata = isUpdate
    ? {}
    : { name: fileName, mimeType, parents: [folderId] };

  const sessionResponse = await fetch(endpoint, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(content.size),
    },
    body: JSON.stringify(metadata),
  });

  if (!sessionResponse.ok) {
    const detail = await sessionResponse.text();
    throw new Error(
      'Could not start Drive upload (' + sessionResponse.status + '): ' +
      (detail || sessionResponse.statusText),
    );
  }

  const uploadUrl = sessionResponse.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return a resumable upload URL.');
  }

  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': mimeType,
    },
    body: content,
  });

  const responseText = await uploadResponse.text();
  if (!uploadResponse.ok) {
    throw new Error(
      'Could not upload ' + fileName + ' (' + uploadResponse.status + '): ' +
      (responseText || uploadResponse.statusText),
    );
  }

  return JSON.parse(responseText) as DriveFile;
}

async function readJson<T>(accessToken: string, fileId: string): Promise<T> {
  const response = await fetch(
    DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media',
    { headers: { Authorization: 'Bearer ' + accessToken } },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error('Could not read Drive JSON (' + response.status + '): ' + detail);
  }

  return response.json() as Promise<T>;
}

async function downloadPdf(accessToken: string, file: DriveFile): Promise<File> {
  const response = await fetch(
    DRIVE_API + '/files/' + encodeURIComponent(file.id) + '?alt=media',
    { headers: { Authorization: 'Bearer ' + accessToken } },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error('Could not download ' + file.name + ' (' + response.status + '): ' + detail);
  }

  const blob = await response.blob();
  return new File([blob], file.name, { type: 'application/pdf' });
}

async function listFolderContents(
  accessToken: string,
  folderId: string,
): Promise<DriveFile[]> {
  return listFiles(
    accessToken,
    "'" + folderId + "' in parents and trashed = false",
  );
}

export async function listSavedDocuments(
  accessToken: string,
): Promise<SavedDriveDocument[]> {
  const library = await findLibraryFolder(accessToken);

  // Include the new library plus legacy per-PDF folders created by the earlier
  // version directly under My Drive. Legacy folders are recognized by the
  // presence of both a PDF and annotations.json.
  const libraryFolders = library
    ? (await listFolderContents(accessToken, library.id)).filter(file => file.mimeType === FOLDER_MIME_TYPE)
    : [];
  const rootFolders = (await listFiles(
    accessToken,
    "'root' in parents and mimeType = '" + FOLDER_MIME_TYPE +
    "' and trashed = false",
  )).filter(folder => folder.name !== LIBRARY_FOLDER_NAME);

  const [libraryDocuments, legacyDocuments] = await Promise.all([
    Promise.all(libraryFolders.map(async folder => {
      const contents = await listFolderContents(accessToken, folder.id);
      const pdf = contents.find(file =>
        file.mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'),
      );
      if (!pdf) return null;

      return {
        folderId: folder.id,
        fileId: pdf.id,
        name: pdf.name,
        modifiedTime: pdf.modifiedTime ?? folder.modifiedTime,
      } satisfies SavedDriveDocument;
    })),
    Promise.all(rootFolders.map(async folder => {
      const contents = await listFolderContents(accessToken, folder.id);
      const pdf = contents.find(file =>
        file.mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'),
      );
      const annotations = contents.find(file => file.name === 'annotations.json');
      if (!pdf || !annotations) return null;

      return {
        folderId: folder.id,
        fileId: pdf.id,
        name: pdf.name,
        modifiedTime: pdf.modifiedTime ?? folder.modifiedTime,
        legacyLocation: true,
      } satisfies SavedDriveDocument;
    })),
  ]);

  // Prefer the new library entry when a legacy copy with the same PDF name
  // is also present. The next save writes the document into the new location.
  const byName = new Map<string, SavedDriveDocument>();
  libraryDocuments.forEach(document => {
    if (document) byName.set(document.name.toLocaleLowerCase(), document);
  });
  legacyDocuments.forEach(document => {
    if (document && !byName.has(document.name.toLocaleLowerCase())) {
      byName.set(document.name.toLocaleLowerCase(), document);
    }
  });

  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadDocumentFromDrive(
  accessToken: string,
  document: SavedDriveDocument,
): Promise<{ file: File; annotations: Annotation[] }> {
  const contents = await listFolderContents(accessToken, document.folderId);
  const pdf = contents.find(file => file.id === document.fileId);
  if (!pdf) throw new Error('The PDF no longer exists in its Drive folder.');

  const annotationFile = contents.find(file => file.name === 'annotations.json');
  const [file, saved] = await Promise.all([
    downloadPdf(accessToken, pdf),
    annotationFile
      ? readJson<{ pdfName: string; annotations: Annotation[] }>(accessToken, annotationFile.id)
      : Promise.resolve({ pdfName: pdf.name, annotations: [] as Annotation[] }),
  ]);

  if (saved.pdfName !== pdf.name || !Array.isArray(saved.annotations)) {
    throw new Error('The annotation file does not match this PDF.');
  }

  return { file, annotations: saved.annotations };
}

export async function loadDocumentAnnotations(
  accessToken: string,
  pdfName: string,
): Promise<Annotation[]> {
  const folderName = folderNameForPdf(pdfName);
  const library = await findLibraryFolder(accessToken);

  // Prefer the new library location, then fall back to the old My Drive root
  // folder so earlier saves remain available and can be migrated on next save.
  let jsonFile: DriveFile | null = null;

  if (library) {
    const libraryDocumentFolder = await findDocumentFolder(
      accessToken,
      library.id,
      folderName,
    );
    if (libraryDocumentFolder) {
      jsonFile = await findChildFile(accessToken, libraryDocumentFolder.id, 'annotations.json');
    }
  }

  // Fall back to the previous root-level folder if the new library does not
  // yet contain an annotation file for this PDF.
  if (!jsonFile) {
    const legacyFolder = await findDocumentFolder(accessToken, 'root', folderName);
    if (legacyFolder) {
      jsonFile = await findChildFile(accessToken, legacyFolder.id, 'annotations.json');
    }
  }
  if (!jsonFile) return [];

  const saved = await readJson<{
    version: number;
    pdfName: string;
    annotations: Annotation[];
  }>(accessToken, jsonFile.id);

  if (saved.pdfName !== pdfName || !Array.isArray(saved.annotations)) {
    return [];
  }

  return saved.annotations;
}

export async function saveDocumentToDrive(
  accessToken: string,
  pdf: File,
  annotations: Annotation[],
): Promise<string> {
  const library = await ensureLibraryFolder(accessToken);
  const folderName = folderNameForPdf(pdf.name);
  const folder = await ensureDocumentFolder(accessToken, library.id, folderName);

  const [existingPdf, existingAnnotations] = await Promise.all([
    findChildFile(accessToken, folder.id, pdf.name),
    findChildFile(accessToken, folder.id, 'annotations.json'),
  ]);

  const annotationData = {
    version: 1,
    pdfName: pdf.name,
    pdfSize: pdf.size,
    updatedAt: new Date().toISOString(),
    annotations,
  };
  const annotationBlob = new Blob(
    [JSON.stringify(annotationData, null, 2)],
    { type: 'application/json' },
  );

  await uploadOrReplaceFile(
    accessToken,
    folder.id,
    pdf.name,
    pdf,
    pdf.type || 'application/pdf',
    existingPdf?.id,
  );

  await uploadOrReplaceFile(
    accessToken,
    folder.id,
    'annotations.json',
    annotationBlob,
    'application/json',
    existingAnnotations?.id,
  );

  return LIBRARY_FOLDER_NAME + '/' + folderName;
}
