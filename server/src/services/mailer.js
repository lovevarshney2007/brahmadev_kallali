import nodemailer from 'nodemailer';

// Optional SMTP settings. With a Gmail account use smtp.gmail.com, port 465 and an App Password.
const host = process.env.SMTP_HOST || '';
const port = Number(process.env.SMTP_PORT) || 465;
const user = process.env.SMTP_USER || '';
const pass = process.env.SMTP_PASS || '';
const from = process.env.MAIL_FROM || (user ? `Shri Kshetra Brahmadev Devasthan <${user}>` : '');

export const mailEnabled = Boolean(host && user && pass);

const transport = mailEnabled
  ? nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
  : null;

/**
 * Sends an email. When SMTP is not configured nothing is sent; the caller gets
 * { sent: false } so it can fall back (e.g. print the link in development).
 */
export async function sendMail({ to, subject, text, html }) {
  if (!transport) return { sent: false };
  await transport.sendMail({ from, to, subject, text, html });
  return { sent: true };
}
