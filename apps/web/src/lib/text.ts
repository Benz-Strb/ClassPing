// ชื่อห้องบางที่มีคำว่าห้องหรืออาคารอยู่แล้ว ไม่เติมซ้ำ
export function roomLabel(name: string | null | undefined): string {
  if (!name) return 'ยังไม่ระบุห้อง';
  return /ห้อง|อาคาร|ออนไลน์|online/i.test(name) ? name : `ห้อง ${name}`;
}

export function courseLabel(course: { code: string; section: string | null }): string {
  return course.section ? `${course.code} กลุ่ม ${course.section}` : course.code;
}
