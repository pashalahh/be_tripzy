import { escapeHtml } from '../../common/utils/text.util.js';

export interface NotificationEmailInput {
  name: string;
  title: string;
  body: string | null;
}

const sanitizeHeader = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();
const formatHtmlBody = (value: string) => escapeHtml(value).replace(/\r?\n/g, '<br>');

// Email notifikasi umum (pembayaran, pengingat, refund, dst.). Semua teks dari luar di-escape.
export function buildNotificationEmail({ name, title, body }: NotificationEmailInput) {
  const safeTitle = sanitizeHeader(title);
  const subject = `Tripzy: ${safeTitle}`;
  const text = [`Halo ${name},`, '', safeTitle, ...(body ? ['', body] : []), '', 'Buka aplikasi Tripzy untuk detail lengkap.'].join('\n');

  const html = `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;">
      <tr><td>
        <h2 style="margin:0 0 16px;color:#0f766e;">Tripzy</h2>
        <p>Halo ${escapeHtml(name)},</p>
        <p style="font-weight:bold;">${escapeHtml(safeTitle)}</p>
        ${body ? `<p>${formatHtmlBody(body)}</p>` : ''}
        <p style="font-size:13px;color:#6b7280;">Buka aplikasi Tripzy untuk detail lengkap.</p>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}