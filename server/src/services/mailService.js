import { env } from '../config/env.js';

/**
 * Dev mail adapter: prints verification/reset links to console and stores recent
 * messages in memory so tests and local development require zero SMTP credentials.
 * Swap with Nodemailer/Resend/SES for production.
 */
export const sentEmails = [];

export async function sendMail({ to, subject, text, url }) {
  const entry = { to, subject, text, url, sentAt: new Date().toISOString() };
  sentEmails.unshift(entry);
  if (sentEmails.length > 50) sentEmails.pop();

  if (env.NODE_ENV !== 'test') {
    console.log(`\n[MAIL] To: ${to} | Subject: ${subject}\n       ${text}${url ? `\n       Link: ${url}` : ''}\n`);
  }
  return entry;
}
