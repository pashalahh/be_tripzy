import { escapeHtml } from '../../common/utils/text.util.js';

export interface OtpEmailInput {
  name: string;
  otp: string;
  expiresMinutes: number;
}

// Isi email OTP lupa password (versi teks biasa + versi HTML)
export function buildOtpEmail({ name, otp, expiresMinutes }: OtpEmailInput) {
  const subject = 'Kode OTP reset password Tripzy';

  const text = [
    `Halo ${name},`,
    '',
    `Kode OTP untuk reset password Tripzy Anda: ${otp}`,
    `Kode berlaku ${expiresMinutes} menit dan hanya dapat dipakai sekali.`,
    '',
    'Jika Anda tidak meminta reset password, abaikan email ini. Password Anda tetap aman.',
    'Jangan bagikan kode ini kepada siapa pun, termasuk yang mengaku dari Tripzy.',
  ].join('\n');

  // Nama berasal dari user -> wajib di-escape (anti penyisipan HTML)
  const html = `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;">
      <tr><td>
        <h2 style="margin:0 0 16px;color:#0f766e;">Tripzy</h2>
        <p>Halo ${escapeHtml(name)},</p>
        <p>Gunakan kode berikut untuk mereset password Anda:</p>
        <p style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;margin:24px 0;">${otp}</p>
        <p>Kode berlaku <strong>${expiresMinutes} menit</strong> dan hanya dapat dipakai sekali.</p>
        <p style="font-size:13px;color:#6b7280;">Jika Anda tidak meminta reset password, abaikan email ini.
        Jangan bagikan kode ini kepada siapa pun, termasuk yang mengaku dari Tripzy.</p>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
