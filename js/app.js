/**
 * SpaceKnight — main app logic.
 */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// ── State ────────────────────────────────────────────────────────────

let currentFolderId = 'root';
let currentFolderName = 'My Drive';
let images = [];
let selectedIds = new Set();
let compressionResult = null;

// ── Helpers ──────────────────────────────────────────────────────────

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(1) + ' ' + units[i];
}

function savingsPercent(original, compressed) {
  if (original === 0) return 0;
  return Math.round((1 - compressed / original) * 100);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function compressedExtension(mimeType) {
  const map = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  return map[mimeType] || 'jpg';
}

// ── Auth callbacks ───────────────────────────────────────────────────

function onSignIn(user) {
  console.log('[SK] Signed in:', user.email);
  $('#login-screen').style.display = 'none';
  $('#dashboard').style.display = 'block';
  $('#user-info').textContent = user.email || user.name || '';
  loadStorageQuota();
  loadFolders('root');
}

function onSignOut() {
  console.log('[SK] Signed out');
  $('#login-screen').style.display = 'flex';
  $('#dashboard').style.display = 'none';
}

// ── Init ─────────────────────────────────────────────────────────────

async function initApp() {
  console.log('[SK] Initializing...');
  $('#btn-signin').addEventListener('click', signIn);
  $('#btn-signout').addEventListener('click', signOut);

  await waitForGIS();
  initAuth();

  if (isSignedIn()) {
    const valid = await verifyToken();
    if (valid) {
      onSignIn(getCurrentUser());
    }
  }

  setupEvents();
  setupUpsellBanner();
  console.log('[SK] Ready');
}

function waitForGIS() {
  return new Promise((resolve) => {
    if (typeof google !== 'undefined' && google.accounts) {
      resolve();
      return;
    }
    const interval = setInterval(() => {
      if (typeof google !== 'undefined' && google.accounts) {
        clearInterval(interval);
        resolve();
      }
    }, 100);
  });
}

// ── Storage Quota ────────────────────────────────────────────────────

async function loadStorageQuota() {
  try {
    const quota = await driveGetStorageQuota();
    if (quota && quota.limit) {
      const used = parseInt(quota.usage);
      const limit = parseInt(quota.limit);
      const pct = Math.round((used / limit) * 100);
      $('#storage-info').textContent = `Drive: ${formatBytes(used)} / ${formatBytes(limit)} (${pct}% full)`;
      console.log('[SK] Storage:', formatBytes(used), '/', formatBytes(limit));
    }
  } catch (e) {
    console.error('[SK] Failed to get storage quota:', e);
  }
}

// ── Folders ──────────────────────────────────────────────────────────

async function loadFolders(parentId, container = null) {
  const target = container || $('#folder-list');
  target.innerHTML = '<div class="loading">Loading...</div>';

  try {
    const folders = await driveListFolders(parentId);
    console.log('[SK] Loaded', folders.length, 'folders for', parentId);
    target.innerHTML = '';

    if (!container) {
      const rootItem = createFolderItem({ id: 'root', name: 'My Drive' });
      rootItem.querySelector('.folder-item').classList.add('active');
      target.appendChild(rootItem);
    }

    for (const folder of folders) {
      target.appendChild(createFolderItem(folder));
    }

    if (folders.length === 0 && container) {
      target.innerHTML = '<div class="loading" style="padding:4px 0;font-size:12px">No subfolders</div>';
    }
  } catch (err) {
    console.error('[SK] Failed to load folders:', err);
    target.innerHTML = `<div class="loading">Error: ${err.message}</div>`;
  }
}

function createFolderItem(folder) {
  const div = document.createElement('div');

  const item = document.createElement('div');
  item.className = 'folder-item';
  item.dataset.folderId = folder.id;
  item.innerHTML = `<span class="folder-icon">&#128193;</span> ${escapeHtml(folder.name)}`;
  div.appendChild(item);

  const children = document.createElement('div');
  children.className = 'folder-children';
  children.style.display = 'none';
  div.appendChild(children);

  // Single click handler for both selecting and expanding
  item.addEventListener('click', async () => {
    selectFolder(folder.id, folder.name, item);

    if (!children.dataset.loaded) {
      children.dataset.loaded = 'true';
      children.style.display = 'block';
      await loadFolders(folder.id, children);
    } else {
      children.style.display = children.style.display === 'none' ? 'block' : 'none';
    }
  });

  return div;
}

async function selectFolder(folderId, folderName, element) {
  currentFolderId = folderId;
  currentFolderName = folderName;
  $('#folder-title').textContent = folderName;

  $$('.folder-item.active').forEach((el) => el.classList.remove('active'));
  if (element) element.classList.add('active');

  await loadImages(folderId);
}

// ── Images ───────────────────────────────────────────────────────────

async function loadImages(folderId) {
  const grid = $('#image-grid');
  grid.innerHTML = '<div class="loading">Scanning for images...</div>';
  selectedIds.clear();
  updateCompressButton();

  try {
    const imgs = await driveListImages(folderId);
    images = imgs;
    console.log('[SK] Found', images.length, 'images in folder', folderId);
    // Log file IDs to check for duplicates
    images.forEach((img) => console.log('[SK]  -', img.name, img.id, formatBytes(parseInt(img.size || 0))));

    if (images.length === 0) {
      grid.innerHTML = '<div class="empty-state"><p>No images in this folder</p></div>';
      return;
    }

    grid.innerHTML = '';
    const presetKey = $('#preset-select').value;
    const preset = COMPRESSION_PRESETS[presetKey];

    for (const image of images) {
      grid.appendChild(createImageCard(image, preset));
    }
  } catch (err) {
    console.error('[SK] Failed to load images:', err);
    grid.innerHTML = `<div class="empty-state"><p>Error: ${err.message}</p></div>`;
  }
}

function createImageCard(image, preset) {
  const size = parseInt(image.size || 0);
  const estRatio = preset.quality;
  const estSize = Math.round(size * estRatio);
  const savings = size - estSize;

  const resolution = image.imageMediaMetadata
    ? `${image.imageMediaMetadata.width || '?'}x${image.imageMediaMetadata.height || '?'}`
    : '';

  const card = document.createElement('div');
  card.className = 'image-card';
  card.dataset.fileId = image.id;
  card.innerHTML = `
    <div class="image-thumb">
      <input type="checkbox" class="image-checkbox" data-id="${image.id}">
      ${image.thumbnailLink
        ? `<img src="${image.thumbnailLink}" alt="" referrerpolicy="no-referrer" loading="lazy">`
        : '<span class="thumb-placeholder">&#128444;</span>'}
    </div>
    <div class="image-info">
      <div class="image-name" title="${escapeHtml(image.name)}">${escapeHtml(image.name)}</div>
      <div class="image-meta">
        <span>${formatBytes(size)}</span>
        <span>${resolution}</span>
      </div>
      <div class="image-estimate">~${formatBytes(savings)} savings (est. ${savingsPercent(size, estSize)}%)</div>
    </div>
    <div class="image-actions">
      <button class="btn btn-primary btn-compress" data-id="${image.id}">Compress</button>
    </div>
  `;

  const checkbox = card.querySelector('.image-checkbox');
  checkbox.addEventListener('change', (e) => {
    if (e.target.checked) {
      selectedIds.add(image.id);
      card.classList.add('selected');
    } else {
      selectedIds.delete(image.id);
      card.classList.remove('selected');
    }
    updateCompressButton();
  });

  card.querySelector('.btn-compress').addEventListener('click', () => {
    compressOneImage(image);
  });

  return card;
}

function updateCompressButton() {
  const btn = $('#btn-compress-all');
  btn.disabled = selectedIds.size === 0;
  btn.textContent = selectedIds.size > 0
    ? `Compress Selected (${selectedIds.size})`
    : 'Compress Selected';
}

// ── Compression ──────────────────────────────────────────────────────

async function compressOneImage(image) {
  console.log('[SK] Compressing:', image.name, '(' + formatBytes(parseInt(image.size || 0)) + ')');
  const overlay = $('#overlay');
  overlay.style.display = 'flex';
  $('#modal-title').textContent = `Compressing: ${image.name}`;
  $('#progress-text').textContent = 'Downloading from Drive...';
  $('#progress-fill').style.width = '10%';

  try {
    const originalBuffer = await driveDownloadFile(image.id);
    console.log('[SK] Downloaded:', formatBytes(originalBuffer.byteLength));
    $('#progress-text').textContent = 'Compressing image...';
    $('#progress-fill').style.width = '40%';

    const presetKey = $('#preset-select').value;
    const result = await compressImage(originalBuffer, image.mimeType, presetKey);
    console.log('[SK] Compressed:', formatBytes(result.buffer.byteLength), '(' + result.mimeType + ')', result.width + 'x' + result.height);

    $('#progress-text').textContent = 'Compression complete!';
    $('#progress-fill').style.width = '100%';

    const originalSize = originalBuffer.byteLength;
    const compressedSize = result.buffer.byteLength;

    if (compressedSize >= originalSize) {
      console.log('[SK] No savings — skipping');
      $('#progress-text').textContent = 'Image is already optimized — no savings possible.';
      setTimeout(() => { overlay.style.display = 'none'; }, 2000);
      return;
    }

    console.log('[SK] Savings:', formatBytes(originalSize - compressedSize), '(' + savingsPercent(originalSize, compressedSize) + '%)');

    const ext = compressedExtension(result.mimeType);
    compressionResult = {
      originalBuffer,
      compressedBuffer: result.buffer,
      fileId: image.id,
      metadata: {
        name: image.name.replace(/\.[^.]+$/, '') + '_compressed.' + ext,
        mimeType: result.mimeType,
      },
      folderId: currentFolderId,
      originalSize,
      compressedSize,
    };

    overlay.style.display = 'none';
    showCompareModal(originalBuffer, result.buffer, originalSize, compressedSize, image.mimeType, result.mimeType);
  } catch (err) {
    console.error('[SK] Compression failed:', err);
    $('#progress-text').textContent = `Error: ${err.message}`;
    $('#progress-fill').style.width = '0%';
    setTimeout(() => { overlay.style.display = 'none'; }, 3000);
  }
}

function showCompareModal(originalBuffer, compressedBuffer, originalSize, compressedSize, origMime, compMime) {
  console.log('[SK] Showing compare modal');
  const overlay = $('#compare-overlay');
  overlay.style.display = 'flex';

  const saved = originalSize - compressedSize;
  $('#compare-original').textContent = formatBytes(originalSize);
  $('#compare-compressed').textContent = formatBytes(compressedSize);
  $('#compare-saved').textContent = `${formatBytes(saved)} (${savingsPercent(originalSize, compressedSize)}%)`;

  const originalBlob = new Blob([originalBuffer], { type: origMime });
  const compressedBlob = new Blob([compressedBuffer], { type: compMime });

  $('#img-original').src = URL.createObjectURL(originalBlob);
  $('#img-compressed').src = URL.createObjectURL(compressedBlob);
}

async function approveCompression(keepOriginal) {
  if (!compressionResult) {
    console.warn('[SK] approveCompression called but compressionResult is null');
    return;
  }

  console.log('[SK] Approving compression, keepOriginal:', keepOriginal);
  const overlay = $('#overlay');
  overlay.style.display = 'flex';
  $('#modal-title').textContent = 'Uploading compressed image...';
  $('#progress-text').textContent = 'Uploading to Drive...';
  $('#progress-fill').style.width = '50%';

  try {
    const uploaded = await driveUploadFile(
      compressionResult.compressedBuffer,
      compressionResult.metadata,
      compressionResult.folderId
    );
    console.log('[SK] Uploaded:', uploaded.name, uploaded.id);

    if (!keepOriginal) {
      console.log('[SK] Trashing original:', compressionResult.fileId);
      await driveTrashFile(compressionResult.fileId);
    }

    $('#progress-text').textContent = 'Done!';
    $('#progress-fill').style.width = '100%';

    // Cleanup
    URL.revokeObjectURL($('#img-original').src);
    URL.revokeObjectURL($('#img-compressed').src);
    compressionResult = null;
    $('#compare-overlay').style.display = 'none';

    setTimeout(() => {
      overlay.style.display = 'none';
      loadImages(currentFolderId);
    }, 1000);
  } catch (err) {
    console.error('[SK] Upload failed:', err);
    $('#progress-text').textContent = `Error: ${err.message}`;
  }
}

// ── Events ───────────────────────────────────────────────────────────

function setupUpsellBanner() {
  const banner = $('#upsell-banner');
  if (localStorage.getItem('sk_upsell_dismissed')) {
    banner.style.display = 'none';
    return;
  }
  $('#upsell-close').addEventListener('click', () => {
    banner.style.display = 'none';
    localStorage.setItem('sk_upsell_dismissed', '1');
  });
}

function setupEvents() {
  $('#preset-select').addEventListener('change', () => {
    if (images.length > 0) loadImages(currentFolderId);
  });

  $('#btn-compress-all').addEventListener('click', async () => {
    for (const id of selectedIds) {
      const image = images.find((img) => img.id === id);
      if (image) await compressOneImage(image);
    }
  });

  $('#btn-approve').addEventListener('click', () => approveCompression(false));
  $('#btn-keep-both').addEventListener('click', () => approveCompression(true));
  $('#btn-discard').addEventListener('click', () => {
    console.log('[SK] Discarding compression result');
    URL.revokeObjectURL($('#img-original').src);
    URL.revokeObjectURL($('#img-compressed').src);
    $('#img-original').src = '';
    $('#img-compressed').src = '';
    compressionResult = null;
    $('#compare-overlay').style.display = 'none';
  });
}

// ── Dev Panel ────────────────────────────────────────────────────────

const IS_DEV = location.hostname === 'localhost' || location.hostname === '127.0.0.1' || new URLSearchParams(location.search).has('dev');

function devLog(msg) {
  console.log('[SK-DEV]', msg);
  const log = $('#dev-log');
  if (log) {
    log.textContent += msg + '\n';
    log.scrollTop = log.scrollHeight;
  }
}

function setupDevPanel() {
  if (!IS_DEV) return;

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'D') {
      const panel = $('#dev-panel');
      panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
    }
  });

  $('#dev-close').addEventListener('click', () => {
    $('#dev-panel').style.display = 'none';
  });

  $('#dev-delete-compressed').addEventListener('click', async () => {
    devLog('Scanning for *_compressed.* files...');
    const compressed = images.filter((img) => /_compressed\./i.test(img.name));
    if (compressed.length === 0) {
      devLog('No compressed files found in current folder.');
      return;
    }
    devLog(`Found ${compressed.length} compressed files. Deleting...`);
    for (const file of compressed) {
      try {
        await driveDeleteFile(file.id);
        devLog(`  Deleted: ${file.name}`);
      } catch (e) {
        devLog(`  FAILED: ${file.name} — ${e.message}`);
      }
    }
    devLog('Done. Reloading...');
    await loadImages(currentFolderId);
    await loadStorageQuota();
  });

  $('#dev-restore-trash').addEventListener('click', async () => {
    devLog('Loading trashed files...');
    try {
      const trashed = await driveListTrashed();
      if (trashed.length === 0) {
        devLog('Trash is empty.');
        return;
      }
      devLog(`Found ${trashed.length} trashed files. Restoring...`);
      for (const file of trashed) {
        try {
          await driveUntrashFile(file.id);
          devLog(`  Restored: ${file.name}`);
        } catch (e) {
          devLog(`  FAILED: ${file.name} — ${e.message}`);
        }
      }
      devLog('Done. Reloading...');
      await loadImages(currentFolderId);
      await loadStorageQuota();
    } catch (e) {
      devLog('Error: ' + e.message);
    }
  });

  $('#dev-empty-trash').addEventListener('click', async () => {
    devLog('Emptying Drive trash...');
    try {
      await driveEmptyTrash();
      devLog('Trash emptied.');
      await loadStorageQuota();
    } catch (e) {
      devLog('Error: ' + e.message);
    }
  });

  $('#dev-reload-images').addEventListener('click', async () => {
    devLog('Reloading images...');
    await loadImages(currentFolderId);
    await loadStorageQuota();
    devLog('Done.');
  });
}

// ── Boot ─────────────────────────────────────────────────────────────

initApp();
setupDevPanel();
