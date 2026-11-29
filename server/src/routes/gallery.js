import { Router } from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { ah } from '../utils/asyncHandler.js';
import { Photo } from '../models/Photo.js';
import {
  uploadMiddleware,
  uploadBuffer,
  deleteFromCloudinary,
  computeHash,
  getUploadSignature,
  getUploadLimits,
} from '../middleware/upload.js';
import { requireAdmin } from '../middleware/auth.js';
import { photoUploadInput } from '../utils/validate.js';

const router = Router();

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  message: { error: 'Too many uploads from this network. Please try again in 15 minutes.' },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});

const likeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  message: { error: 'Too many likes from this network. Please slow down.' },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});

// Public: the real upload limits, so the website never promises more than the server accepts
router.get('/upload-limits', (_req, res) => res.json(getUploadLimits()));

// 0. Public: Signed upload parameters for Cloudinary direct upload (bypasses Vercel 4.5 MB limit)
router.get('/upload-signature', uploadLimiter, (req, res) => {
  const folder = typeof req.query.folder === 'string' && req.query.folder.trim()
    ? req.query.folder.trim()
    : 'brahmadev_videos';

  const sigData = getUploadSignature(folder);
  if (!sigData) {
    return res.json({ directUpload: false });
  }
  res.json(sigData);
});

// 1. Public: List approved photos
router.get('/public/photos', ah(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 30, 200);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const skip = (page - 1) * limit;

  const filter = { approved: true };
  if (typeof req.query.event === 'string') {
    const event = req.query.event.trim();
    if (event && event !== 'All') {
      filter.event = event;
    }
  }

  const [items, total] = await Promise.all([
    Photo.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Photo.countDocuments(filter),
  ]);

  res.json({
    items: items.map((p) => p.toPublic()),
    page,
    pages: Math.ceil(total / limit) || 1,
    total,
  });
}));

// 2. Public: Upload photo from mobile/gallery (with duplicate detection + idempotency)
router.post('/public/photos/upload', uploadLimiter, uploadMiddleware.single('photo'), ah(async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select an image file to upload.' });
  }

  // Validate form body with Zod schema before hitting Cloudinary
  const input = photoUploadInput(req.body);

  // --- Idempotency Key Support ---
  // Client can send an idempotency key to safely retry failed requests
  const idempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey;

  // --- Duplicate detection: reject if another photo with same SHA-256 hash exists ---
  const fileHash = computeHash(req.file.buffer);
  const existing = await Photo.findOne({ fileHash });
  if (existing) {
    // Return existing photo data so client can show success instead of error
    return res.status(409).json({
      error: 'This photo has already been uploaded. Please choose a different image.',
      duplicate: true,
      photo: existing.toPublic(),
    });
  }

  let imageUrl = '';
  let publicId = '';

  try {
    // Upload buffer directly to Cloudinary (works on Vercel serverless - no disk needed)
    const result = await uploadBuffer(req.file.buffer, req.file.mimetype);
    imageUrl = result.imageUrl;
    publicId = result.publicId;
  } catch (err) {
    console.error('Upload error:', err);
    return res.status(500).json({ error: 'Image upload failed. Please try again.' });
  }

  const photo = await Photo.create({
    imageUrl,
    publicId,
    fileHash,
    caption: input.caption,
    uploaderName: input.uploaderName,
    uploaderPhone: input.uploaderPhone,
    event: input.event,
    approved: false, // Pending admin moderation
    // Store idempotency key if provided for audit trail
    ...(idempotencyKey && { idempotencyKey }),
  });

  res.status(201).json({
    message: 'Dhanyawad! Photo received successfully. It will appear on the website once approved by the temple trust.',
    photo: photo.toPublic(),
  });
}));

// 3. Public: Like a photo
router.post('/public/photos/:id/like', likeLimiter, ah(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Photo not found.' });
  const photo = await Photo.findByIdAndUpdate(req.params.id, { $inc: { likes: 1 } }, { new: true });
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });
  res.json({ likes: photo.likes });
}));

// ---- ADMIN ROUTES ----

// 4. Admin: Get all photos (pending & approved)
router.get(['/admin/photos', '/photos'], requireAdmin, ah(async (req, res) => {
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const filter = {};
  if (statusFilter === 'pending') filter.approved = false;
  if (statusFilter === 'approved') filter.approved = true;

  const items = await Photo.find(filter).sort({ createdAt: -1 }).populate('approvedBy', 'name');
  const pendingCount = await Photo.countDocuments({ approved: false });

  res.json({ items, pendingCount });
}));

// 5. Admin: Approve a photo
router.patch(['/admin/photos/:id/approve', '/photos/:id/approve'], requireAdmin, ah(async (req, res) => {
  const photo = await Photo.findByIdAndUpdate(
    req.params.id,
    { approved: true, approvedBy: req.admin._id },
    { new: true }
  );
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });
  res.json(photo);
}));

// 6. Admin: Delete / Reject a photo
router.delete(['/admin/photos/:id', '/photos/:id'], requireAdmin, ah(async (req, res) => {
  const photo = await Photo.findByIdAndDelete(req.params.id);
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });

  // Also delete from Cloudinary if publicId exists
  if (photo.publicId) {
    await deleteFromCloudinary(photo.publicId, 'image');
  }

  res.json({ message: 'Photo deleted successfully.' });
}));

export default router;
