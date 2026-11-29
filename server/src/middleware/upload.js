import crypto from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import multer from 'multer';
import { env, cloudinaryEnabled } from '../config/env.js';

// Configure Cloudinary
if (cloudinaryEnabled) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
  });
}

// --- HASH UTILITY ---

/** Compute SHA-256 hash of a buffer — used for server-side duplicate detection */
export function computeHash(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// --- UPLOAD LIMITS (single source of truth; the website shows and enforces exactly these) ---
const MB = 1024 * 1024;
export const PHOTO_MAX_MB = 10;
export const VIDEO_MAX_MB = 15;
export const VIDEO_MAX_BYTES = VIDEO_MAX_MB * MB;
// Without Cloudinary videos pass through this server and are stored in the database, so the cap is small.
const VIDEO_NO_CLOUD_MAX_MB = 4;
// Vercel rejects request bodies over ~4.5 MB, so on Vercel the browser shrinks photos to fit under it.
const ON_VERCEL = Boolean(process.env.VERCEL);
export const PHOTO_TARGET_MB = ON_VERCEL ? 3.5 : 9;

export function getUploadLimits() {
  return {
    photoMaxMB: PHOTO_MAX_MB,
    photoTargetMB: PHOTO_TARGET_MB,
    // Without Cloudinary, videos must pass through this server (and be stored in the database), so keep them small.
    videoMaxMB: cloudinaryEnabled ? VIDEO_MAX_MB : VIDEO_NO_CLOUD_MAX_MB,
    directVideoUpload: cloudinaryEnabled,
  };
}

/**
 * Direct-to-Cloudinary videos never pass through this server, so the browser cannot be trusted
 * about their size. Ask Cloudinary for the real size; returns { ok, bytes }.
 */
export async function verifyCloudinaryVideoSize(publicId) {
  if (!cloudinaryEnabled || !publicId) return { ok: true, bytes: 0 };
  const info = await cloudinary.api.resource(publicId, { resource_type: 'video' });
  return { ok: info.bytes <= VIDEO_MAX_BYTES, bytes: info.bytes };
}

// --- IMAGE UPLOAD (10 MB max) ---

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'image/gif'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, WEBP and GIF image files are allowed.'));
    }
  },
  limits: { fileSize: PHOTO_MAX_MB * MB },
});

/**
 * Upload an image buffer to Cloudinary.
 * Applies automatic WebP/AVIF formatting, quality compression, and 1600px dimension ceiling.
 */
export async function uploadBuffer(buffer, mimetype) {
  if (!cloudinaryEnabled) {
    // Dev fallback: return a base64 data URL (not for production)
    const b64 = buffer.toString('base64');
    return { imageUrl: `data:${mimetype};base64,${b64}`, publicId: '' };
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'brahmadev_gallery',
        resource_type: 'image',
        timeout: 180000,
        transformation: [
          { width: 1600, height: 1600, crop: 'limit', quality: 'auto', fetch_format: 'auto' },
        ],
      },
      (error, result) => {
        if (error) {
          if (error.name === 'TimeoutError' || error.http_code === 499) {
            return reject(new Error('Cloudinary upload timed out. Please try again with a compressed or smaller image.'));
          }
          return reject(error);
        }
        resolve({ imageUrl: result.secure_url, publicId: result.public_id });
      }
    );
    stream.end(buffer);
  });
}

// --- VIDEO UPLOAD (small fallback for direct server uploads) ---

export const uploadVideoMiddleware = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'video/mp4', 'video/quicktime', 'video/webm',
      'video/x-msvideo', 'video/mpeg', 'video/3gpp', 'video/3gpp2',
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only MP4, MOV, WebM, AVI, MPEG and 3GP video files are allowed.'));
    }
  },
  limits: { fileSize: (cloudinaryEnabled ? VIDEO_MAX_MB : VIDEO_NO_CLOUD_MAX_MB) * MB },
});

/**
 * Generate signed parameters for Cloudinary direct client uploads.
 * Bypasses Vercel's 4.5 MB request payload limit entirely.
 * @param {string} folder - target folder (defaults to 'brahmadev_videos')
 */
export function getUploadSignature(folder = 'brahmadev_videos') {
  if (!cloudinaryEnabled) return null;
  const timestamp = Math.round(Date.now() / 1000);
  const signature = cloudinary.utils.api_sign_request(
    { folder, timestamp },
    env.cloudinary.apiSecret
  );
  return {
    directUpload: true,
    signature,
    timestamp,
    apiKey: env.cloudinary.apiKey,
    cloudName: env.cloudinary.cloudName,
    folder,
  };
}

/**
 * Upload a video buffer to Cloudinary.
 * Cloudinary auto-generates a thumbnail from the first frame.
 */
export async function uploadVideoBuffer(buffer, mimetype) {
  if (!cloudinaryEnabled) {
    // Dev fallback
    const b64 = buffer.toString('base64');
    return { videoUrl: `data:${mimetype};base64,${b64}`, publicId: '', thumbnailUrl: '' };
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'brahmadev_videos',
        resource_type: 'video',
        // Generate a thumbnail jpg from the first frame at upload time
        eager: [{ format: 'jpg', transformation: [{ width: 640, crop: 'scale', quality: 'auto' }] }],
        eager_async: false,
      },
      (error, result) => {
        if (error) return reject(error);
        // Use eager thumbnail if generated, else derive from the video URL
        const thumbnailUrl =
          result.eager?.[0]?.secure_url ||
          result.secure_url
            .replace('/video/upload/', '/video/upload/f_jpg,w_640/')
            .replace(/\.[^.]+$/, '.jpg');
        resolve({ videoUrl: result.secure_url, publicId: result.public_id, thumbnailUrl });
      }
    );
    stream.end(buffer);
  });
}

// --- DELETE ---

/**
 * Delete a media asset from Cloudinary.
 * @param {string} publicId - Cloudinary public ID
 * @param {'image'|'video'} resourceType - defaults to 'image'
 */
export async function deleteFromCloudinary(publicId, resourceType = 'image') {
  if (!cloudinaryEnabled || !publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
  } catch (err) {
    console.error('Cloudinary delete error:', err);
  }
}
