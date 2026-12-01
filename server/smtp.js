// Node-only delivery through any SMTP server (nodemailer).
import nodemailer from 'nodemailer';

export function smtpTransport(env = process.env) {
  if (!env.SMTP_HOST) return null;
  const t = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return {
    provider: 'SMTP',
    verify: () => t.verify(),
    async deliver({ from, replyTo, to, subject, html, text, unsubUrl }) {
      await t.sendMail({
        from: from.name ? { name: from.name, address: from.address } : from.address,
        replyTo: replyTo || undefined,
        to,
        subject,
        html,
        text,
        headers: unsubUrl ? { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined,
      });
    },
  };
}
