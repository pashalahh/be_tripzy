import { containsProfanity } from './profanity.util.js';

describe('containsProfanity', () => {
  it.each([
    ['Pelayanan bangsat!', true], // tanda baca tidak boleh mengubah kata
    ['dasar 4nj1ng', true], // angka sebagai huruf
    ['ANJIIIING', true], // huruf berulang
    ['bangsat', true],
    ['Trip seru, guide ramah, sangat puas', false],
    ['Tempatnya bagus sekali!', false],
    ['Makanan enak dan bersih', false], // "asu" tidak boleh cocok di dalam kata lain
    ['pasukan tentara', false],
    ['', false],
    [null, false],
  ])('%s -> %s', (text, expected) => {
    expect(containsProfanity(text as string | null)).toBe(expected);
  });
});
