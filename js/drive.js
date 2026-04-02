/**
 * Google Drive API — direct browser calls, no backend.
 *
 * SHARED CODE — this file is the source of truth for Drive API functions.
 * Desktop app (spaceknight-desktop/renderer/js/drive.js) mirrors these functions
 * and adds driveListMedia, driveTrashFile, driveUntrashFile, driveListTrashed.
 * When editing shared functions, apply the same change to desktop.
 * Run sync-check.sh from spaceknight-desktop/ to verify.
 */

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

const IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/tiff',
];

async function driveRequest(path, options = {}) {
  const token = getAccessToken();
  if (!token) throw new Error('Not authenticated');

  const url = path.startsWith('http') ? path : `${DRIVE_API_BASE}${path}`;
  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  if (resp.status === 401) {
    // Token expired
    signOut();
    throw new Error('Session expired. Please sign in again.');
  }

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Drive API error ${resp.status}: ${text}`);
  }
  return options.raw ? resp : resp.json();
}

async function driveListFolders(parentId = 'root') {
  const q = `'${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const data = await driveRequest(
    `/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&orderBy=name&pageSize=100`
  );
  return data.files || [];
}

async function driveListImages(folderId = 'root') {
  const mimeQuery = IMAGE_MIME_TYPES.map((m) => `mimeType='${m}'`).join(' or ');
  const q = `'${folderId}' in parents and (${mimeQuery}) and trashed=false`;
  const data = await driveRequest(
    `/files?q=${encodeURIComponent(q)}&fields=files(id,name,size,mimeType,modifiedTime,thumbnailLink,imageMediaMetadata)&orderBy=modifiedTime desc&pageSize=100`
  );
  return data.files || [];
}

async function driveDownloadFile(fileId) {
  const resp = await driveRequest(`/files/${fileId}?alt=media`, { raw: true });
  return resp.arrayBuffer();
}

async function driveUploadFile(arrayBuffer, metadata, folderId) {
  const token = getAccessToken();
  if (!token) throw new Error('Not authenticated');

  const metaBlob = new Blob(
    [JSON.stringify({ name: metadata.name, parents: [folderId] })],
    { type: 'application/json' }
  );
  const fileBlob = new Blob([arrayBuffer], { type: metadata.mimeType });

  const form = new FormData();
  form.append('metadata', metaBlob);
  form.append('file', fileBlob);

  const resp = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,size`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }
  );
  if (!resp.ok) throw new Error(`Upload failed: ${resp.status}`);
  return resp.json();
}

async function driveDeleteFile(fileId) {
  const token = getAccessToken();
  if (!token) throw new Error('Not authenticated');

  const resp = await fetch(`${DRIVE_API_BASE}/files/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok && resp.status !== 204) {
    throw new Error(`Delete failed: ${resp.status}`);
  }
}

async function driveGetStorageQuota() {
  const data = await driveRequest('/about?fields=storageQuota');
  return data.storageQuota;
}

// ── Dev helpers ───────────────────────────────────────────────────────

async function driveTrashFile(fileId) {
  await driveRequest(`/files/${fileId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

async function driveUntrashFile(fileId) {
  await driveRequest(`/files/${fileId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: false }),
  });
}

async function driveListTrashed() {
  const data = await driveRequest(
    `/files?q=trashed=true&fields=files(id,name,size,mimeType,trashedTime)&orderBy=modifiedTime desc&pageSize=50`
  );
  return data.files || [];
}

async function driveEmptyTrash() {
  const token = getAccessToken();
  if (!token) throw new Error('Not authenticated');
  const resp = await fetch(`${DRIVE_API_BASE}/files/emptyTrash`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok && resp.status !== 204) {
    throw new Error(`Empty trash failed: ${resp.status}`);
  }
}

