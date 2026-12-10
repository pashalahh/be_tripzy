// Mengubah karakter khusus HTML menjadi teks biasa. WAJIB dipakai untuk data dari user
// (mis. nama) sebelum dimasukkan ke isi email HTML, supaya tidak bisa menyelipkan tag/script.
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// rani@email.com -> r***@email.com (untuk log, supaya alamat email lengkap tidak tersimpan)
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.charAt(0)}***@${domain}`;
}
