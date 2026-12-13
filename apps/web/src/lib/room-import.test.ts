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
