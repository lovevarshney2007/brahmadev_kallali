import crypto from 'crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ah } from '../utils/asyncHandler.js';
import { Admin, PASSWORD_COMPLEXITY } from '../models/Admin.js';
import { COOKIE_NAME, cookieOptions, requireAdmin, signToken } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { sendMail, mailEnabled } from '../services/mailer.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' },
});

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many reset requests. Please wait 15 minutes and try again.' },
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait 15 minutes and try again.' },
});

const RESET_TTL_MS = 30 * 60 * 1000;
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

router.post('/login', loginLimiter, ah(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const password = String(req.body.password || '');
  const admin = email && (await Admin.findOne({ email }));
  if (!admin || !(await admin.checkPassword(password))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  // Update last login timestamp
  admin.lastLoginAt = new Date();
  await admin.save();
  res.cookie(COOKIE_NAME, signToken(admin), cookieOptions);
  res.json({ admin: { id: admin._id, name: admin.name, email: admin.email } });
}));

router.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
  res.json({ ok: true });
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ admin: { id: req.admin._id, name: req.admin.name, email: req.admin.email } });
});

router.post('/change-password', requireAdmin, ah(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const admin = await Admin.findById(req.admin._id);
  if (!(await admin.checkPassword(String(currentPassword || '')))) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  // Enforce strong password: 12+ chars, uppercase, lowercase, number, special char
  if (!PASSWORD_COMPLEXITY.test(String(newPassword || ''))) {
    return res.status(400).json({ error: 'New password must be at least 12 characters long and contain uppercase, lowercase, a number, and a special character (@$!%*?&._-).' });
  }
  admin.passwordHash = await Admin.hashPassword(newPassword);
  admin.passwordChangedAt = new Date();
  await admin.save();
  // Keep the current browser signed in; every other session is signed out.
  res.cookie(COOKIE_NAME, signToken(admin), cookieOptions);
  res.json({ ok: true });
}));

// ---- Forgot / reset password ----
router.post('/forgot-password', forgotLimiter, ah(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const admin = email && (await Admin.findOne({ email }));
  if (!admin) {
    // Only trustees with an admin account can reset a password.
    return res.status(403).json({ error: 'You are not an admin. This email is not registered for admin access.' });
  }
  {
    const token = crypto.randomBytes(32).toString('hex');
    admin.resetTokenHash = hashToken(token);
    admin.resetTokenExpires = new Date(Date.now() + RESET_TTL_MS);
    await admin.save();
    const link = `${env.siteUrl.replace(/\/+$/, '')}/admin/reset-password?token=${token}`;
    try {
      const { sent } = await sendMail({
        to: admin.email,
        subject: 'Reset your admin password - Shri Kshetra Brahmadev Devasthan',
        text: `Namaskar ${admin.name},\n\nUse this link to set a new admin password. It works once and expires in 30 minutes:\n${link}\n\nIf you did not ask for this, you can ignore this email; your password will not change.`,
        html: `<p>Namaskar ${admin.name},</p><p>Use this link to set a new admin password. It works once and expires in 30 minutes:</p><p><a href="${link}">Reset my password</a></p><p>If you did not ask for this, you can ignore this email; your password will not change.</p>`,
      });
      if (!sent) {
        if (env.isProd) console.warn('Password reset requested but SMTP is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS).');
        else console.log(`[dev] SMTP not configured. Password reset link for ${admin.email}: ${link}`);
      }
    } catch (err) {
      console.error('Could not send password reset email:', err.message);
    }
  }
  res.json({ ok: true, message: 'A password reset link has been sent to your email.' });
}));

router.post('/reset-password', resetLimiter, ah(async (req, res) => {
  const token = String(req.body.token || '');
  const password = String(req.body.password || '');
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired. Please request a new one.' });
  }
  if (!PASSWORD_COMPLEXITY.test(password)) {
    return res.status(400).json({ error: 'Password must be at least 12 characters long and contain uppercase, lowercase, a number, and a special character (@$!%*?&._-).' });
  }
  const admin = await Admin.findOne({
    resetTokenHash: hashToken(token),
    resetTokenExpires: { $gt: new Date() },
  }).select('+resetTokenHash +resetTokenExpires');
  if (!admin) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired. Please request a new one.' });
  }
  admin.passwordHash = await Admin.hashPassword(password);
  admin.passwordChangedAt = new Date();
  admin.resetTokenHash = undefined;
  admin.resetTokenExpires = undefined;
  await admin.save();
  res.json({ ok: true, message: 'Password updated. You can now sign in.' });
}));

export default router;
