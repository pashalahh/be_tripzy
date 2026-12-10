import { escapeHtml } from '../../common/utils/text.util.js';

export interface NotificationEmailInput {
  name: string;
  title: string;
  body: string | null;
}

// Email notifikasi umum (pembayaran, pengingat, refund, dst.). Semua teks dari luar di-escape.
export function buildNotificationEmail({ name, title, body }: NotificationEmailInput) {
  const subject = `Tripzy: ${title}`;
  const text = [`Halo ${name},`, '', title, ...(body ? ['', body] : []), '', 'Buka aplikasi Tripzy untuk detail lengkap.'].join('\n');

  const html = `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;">
      <tr><td>
        <h2 style="margin:0 0 16px;color:#0f766e;">Tripzy</h2>
        <p>Halo ${escapeHtml(name)},</p>
        <p style="font-weight:bold;">${escapeHtml(title)}</p>
        ${body ? `<p>${escapeHtml(body)}</p>` : ''}
        <p style="font-size:13px;color:#6b7280;">Buka aplikasi Tripzy untuk detail lengkap.</p>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
