import { describe, expect, it } from 'vitest';
import { newRoomNames, readRoomNames } from './room-import';

describe('room workbook', () => {
  it('reads numeric and text room identifiers without losing suffixes or leading zeroes', () => {
    const rows = [['อาคาร', ' เลขห้อง '], [1, 141], [1, ' 213A '], [2, '001'], [2, null], [2, '1C']];
    expect(readRoomNames(rows)).toEqual(['141', '213A', '001', '1C']);
  });
  it('excludes existing rooms and duplicate cells', () => {
    expect(newRoomNames(['141', '213A', '213a', '1C'], [{ name: '141' }])).toEqual(['213A', '1C']);
  });
  it('rejects missing headers, empty lists and invalid cells', () => {
    expect(() => readRoomNames([['ชื่อ'], ['101']])).toThrow('ไม่พบคอลัมน์');
    expect(() => readRoomNames([['เลขห้อง'], [null]])).toThrow('ไม่พบเลขห้อง');
    expect(() => readRoomNames([['เลขห้อง'], [true]])).toThrow('แถวที่ 2');
  });
});

it('ชื่อยาวเกิน 100 ตัว สูตร และไฟล์เกิน 1,000 ห้อง ไม่รับ', () => {
  const sheet = (...names: string[]) => [['เลขห้อง'], ...names.map((name) => [name])];
  expect(readRoomNames(sheet('ก'.repeat(100)))).toHaveLength(1);
  expect(() => readRoomNames(sheet('ก'.repeat(101)))).toThrow('แถวที่ 2');
  for (const formula of ['=1+1', '+66', '@SUM(A1)']) expect(() => readRoomNames(sheet('593', formula))).toThrow('แถวที่ 3');
  const many = Array.from({ length: 1000 }, (_, index) => String(index));
  expect(readRoomNames(sheet(...many))).toHaveLength(1000);
  expect(() => readRoomNames(sheet(...many, 'เกิน'))).toThrow('1,000');
});
