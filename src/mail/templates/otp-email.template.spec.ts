import { buildOtpEmail } from './otp-email.template.js';

describe('buildOtpEmail', () => {
  it('memuat kode OTP dan masa berlaku di versi teks dan HTML', () => {
    const email = buildOtpEmail({ name: 'Rani', otp: '123456', expiresMinutes: 15 });

    expect(email.text).toContain('123456');
    expect(email.text).toContain('15 menit');
    expect(email.html).toContain('123456');
  });

  it('nama dari user di-escape agar tidak bisa menyelipkan HTML', () => {
    const email = buildOtpEmail({
      name: '<img src=x onerror=alert(1)>',
      otp: '123456',
      expiresMinutes: 15,
    });

    expect(email.html).not.toContain('<img');
    expect(email.html).toContain('&lt;img');
  });
});
