const roomKey = (name: string) => name.trim().normalize('NFKC').toUpperCase();

export function readRoomNames(data: unknown[][]) {
  const header = data.findIndex(row => row.some(cell => String(cell).trim() === 'เลขห้อง'));
  if (header < 0) throw new Error('ไม่พบคอลัมน์ “เลขห้อง”');
  const column = data[header].findIndex(cell => String(cell).trim() === 'เลขห้อง');
  const names: string[] = [];
  for (let i = header + 1; i < data.length; i++) {
    const cell = data[i][column];
    if (cell == null || String(cell).trim() === '') continue;
    const name = String(cell).trim();
    if (!['string', 'number'].includes(typeof cell) || name.length > 100 || /^[=+@]/.test(name))
      throw new Error(`กรุณาตรวจเลขห้องแถวที่ ${i + 1}`);
    names.push(name);
  }
  if (!names.length) throw new Error('ไม่พบเลขห้องใต้หัวคอลัมน์');
  if (names.length > 1000) throw new Error('นำเข้าได้ไม่เกิน 1,000 รายการต่อครั้ง');
  return names;
}

export function newRoomNames(names: string[], rooms: { name: string }[]) {
  const seen = new Set(rooms.map(room => roomKey(room.name)));
  return names.filter(name => {
    const key = roomKey(name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
