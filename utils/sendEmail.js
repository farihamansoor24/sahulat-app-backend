import nodemailer from 'nodemailer';

function isSmtpConfigured() {
  return Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
  );
}

export async function sendEmail({ to, subject, text, html }) {
  if (!isSmtpConfigured()) {
    console.log('------------------------------------------------------------');
    console.log('[Sahulat Mail Fallback - SMTP env vars not configured]');
    console.log(`To: ${to}`);
    console.log(`Subject: ${subject}`);
    console.log(`Body:\n${text}`);
    console.log('------------------------------------------------------------');
    return { delivered: false, fallback: 'console' };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  const info = await transporter.sendMail({
    from: process.env.SMTP_FROM || 'Sahulat Platform <noreply@sahulat.pk>',
    to,
    subject,
    text,
    html,
  });

  return { delivered: true, messageId: info.messageId };
}

export default sendEmail;
