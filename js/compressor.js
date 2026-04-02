/**
 * Image compression using Canvas API.
 * No WASM, no external libs — pure browser.
 *
 * SHARED CODE — this file is the source of truth.
 * Desktop app (spaceknight-desktop/renderer/js/compressor.js) extends this with video/audio.
 * When editing compressImage or loadImage, apply the same change to desktop.
 * Run sync-check.sh from spaceknight-desktop/ to verify.
 */

const COMPRESSION_PRESETS = {
  light:  { quality: 0.85, maxDimension: 4000, label: 'Light',  description: '~30% smaller' },
  medium: { quality: 0.70, maxDimension: 2000, label: 'Medium', description: '~55% smaller' },
  heavy:  { quality: 0.50, maxDimension: 1200, label: 'Heavy',  description: '~75% smaller' },
};

/**
 * Compress an image buffer using Canvas.
 * @param {ArrayBuffer} inputBuffer - Original image data
 * @param {string} mimeType - Original MIME type
 * @param {string} presetKey - 'light' | 'medium' | 'heavy'
 * @returns {Promise<{buffer: ArrayBuffer, mimeType: string, width: number, height: number}>}
 */
async function compressImage(inputBuffer, mimeType, presetKey = 'medium') {
  const preset = COMPRESSION_PRESETS[presetKey];

  // Load image
  const blob = new Blob([inputBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const img = await loadImage(url);
  URL.revokeObjectURL(url);

  // Calculate new dimensions
  let { width, height } = img;
  if (width > preset.maxDimension || height > preset.maxDimension) {
    const ratio = Math.min(preset.maxDimension / width, preset.maxDimension / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  // Draw to canvas
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  // Output format: preserve the original format
  // - JPEG → JPEG (Drive thumbnails break with WebP)
  // - PNG → PNG (preserves alpha/transparency)
  // - Everything else → JPEG (safe default)
  let outputMime = 'image/jpeg';
  if (mimeType === 'image/png') {
    outputMime = 'image/png';
  } else if (mimeType === 'image/webp') {
    outputMime = 'image/webp';
  }

  const outputBlob = await new Promise((resolve) => {
    canvas.toBlob(resolve, outputMime, preset.quality);
  });

  const outputBuffer = await outputBlob.arrayBuffer();

  return {
    buffer: outputBuffer,
    mimeType: outputMime,
    width,
    height,
  };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
