import { escapeHtml, maskEmail } from './text.util.js';

describe('text util', () => {
  it('escapeHtml menetralkan tag dan tanda kutip', () => {
    expect(escapeHtml(`<script>alert("x")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
    expect(escapeHtml(`Tom & Jerry's`)).toBe('Tom &amp; Jerry&#39;s');
  });

  it('maskEmail menyembunyikan sebagian alamat', () => {
    expect(maskEmail('rani@email.com')).toBe('r***@email.com');
    expect(maskEmail('bukan-email')).toBe('***');
  });
});
