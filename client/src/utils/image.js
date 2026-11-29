// Shrinks a photo in the browser so it fits the server's upload limit.
// Phone photos are often 5-12 MB; resizing to ~2500px keeps them sharp for a gallery.
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

function canvasToBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * Returns a File that is at most `maxBytes`. Files that already fit (and are JPEG/PNG/WebP)
 * are returned untouched. Throws if the image cannot be read or cannot be made small enough.
 */
export async function fitImageToLimit(file, maxBytes) {
  if (ALLOWED.includes(file.type) && file.size <= maxBytes) return file;

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('UNREADABLE');
  }

  let scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
  let quality = 0.88;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // PNG transparency -> white when saved as JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // eslint-disable-next-line no-await-in-loop
    const blob = await canvasToBlob(canvas, quality);
    if (blob && blob.size <= maxBytes) {
      bitmap.close?.();
      const name = (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
      return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
    }
    if (quality > 0.6) quality -= 0.1; else scale *= 0.8;
  }
  bitmap.close?.();
  throw new Error('TOO_BIG');
}
