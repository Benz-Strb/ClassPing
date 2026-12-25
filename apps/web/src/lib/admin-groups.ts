import type { AdminUser, Room } from "./types";

export function roomParts(name: string) {
  const code = name.trim().replace(/^ห้อง(?:เรียน)?\s*/, "").toUpperCase();
  // ตึก 3 ใช้เลขห้องหนึ่งหลักถึงชั้น 10 ส่วนตึก 5–7 ใช้สองหลักในรหัสยาว
  const match = /^(\d)(\d)(\d[A-Z]?)$/.exec(code)
    ?? /^(3)(1\d)(\d[A-Z]?)$/.exec(code)
    ?? /^([5-7])(\d{1,2})(\d{2}[A-Z]?)$/.exec(code)
    ?? /^([12]\d)(\d)(\d{1,2}[A-Z]?)$/.exec(code);
  if (!match) return { building: null, floor: null, sequence: code };
  return { building: Number(match[1]), floor: Number(match[2]), sequence: match[3] };
}

const numeric = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity);
const collator = new Intl.Collator("th", { numeric: true });

export function roomGroups(rooms: Room[]) {
  const entries = rooms.map(room => ({ ...room, ...roomParts(room.name) }));
  const buildings = Map.groupBy(entries, room => room.building);
  return [...buildings].sort(([a], [b]) => numeric(a, b)).map(([building, items]) => ({
    building, count: items.length,
    floors: [...Map.groupBy(items, item => item.floor)]
      .sort(([a], [b]) => numeric(a, b))
      .map(([floor, list]) => ({
        floor, rooms: list.sort((a, b) => collator.compare(a.sequence, b.sequence)),
      })),
  }));
}

// ปีการศึกษาเริ่มเดือนสิงหาคม ม.ค.–ก.ค. ยังเป็นปีการศึกษาก่อนหน้า (date แบบ YYYY-MM-DD ตอบเป็น พ.ศ.)
export function academicYearOf(date: string) {
  const [year, month] = date.split("-").map(Number);
  return year + 543 - (month < 8 ? 1 : 0);
}

export function studentYear(id: string | null, academicYear: number) {
  if (!id || !/^\d{7,12}$/.test(id.trim())) return null;
  const year = academicYear % 100 - Number(id.trim().slice(0, 2)) + 1;
  return year > 0 ? year : null;
}

export function userGroups(users: AdminUser[], academicYear: number) {
  const roles = Map.groupBy(users, user => user.role);
  const years = Map.groupBy(roles.get("student") ?? [], user => studentYear(user.studentId, academicYear));
  return [
    ...[...years].sort(([a], [b]) => numeric(a, b)).map(([year, members]) => ({
      key: String(year), title: year === null ? "นักศึกษา · ไม่ระบุชั้นปี" : `นักศึกษา · ชั้นปีที่ ${year}`, members,
    })),
    { key: "teacher", title: "อาจารย์", members: roles.get("teacher") ?? [] },
    { key: "admin", title: "ผู้ดูแลระบบ", members: roles.get("admin") ?? [] },
  ];
}
