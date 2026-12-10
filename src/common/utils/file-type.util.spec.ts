import { detectFileType } from './file-type.util.js';

describe('detectFileType', () => {
  it('mengenali PDF', () => {
    expect(detectFileType(Buffer.from('%PDF-1.7 isi'))?.ext).toBe('pdf');
  });

  it('mengenali JPG', () => {
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))?.ext).toBe('jpg');
  });

  it('mengenali PNG', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(detectFileType(png)?.ext).toBe('png');
  });

  it('menolak file lain (misalnya script yang diganti namanya jadi .pdf)', () => {
    expect(detectFileType(Buffer.from('<?php echo 1; ?>'))).toBeNull();
    expect(detectFileType(Buffer.from(''))).toBeNull();
  });
});
