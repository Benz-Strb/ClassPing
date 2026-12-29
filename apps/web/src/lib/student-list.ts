export interface ListedStudent {
  code: string;
  name: string;
}

// รหัสนักศึกษามี 8 หลักพอดี ต่อท้ายด้วยเลขตรวจสอบหรือเป็นอีเมลก็ได้
const codeIn = (text: string) => text.match(/\d+/g)?.find((digits) => digits.length === 8);
// เลขยาวแต่ไม่ครบ 8 หลัก น่าจะพิมพ์รหัสผิด เบอร์โทรไม่นับ
const looksMistyped = (text: string) => /\d{5,}/.test(text) && !/^0\d{8,9}$/.test(text.replace(/-/g, ""));
const hasLetter = (text: string) => /\p{L}/u.test(text);

// บรรทัดละคน มีชื่อต่อท้ายรหัสได้ หรือเป็นรหัสล้วนหลายคนในบรรทัดเดียวก็ได้
export function studentList(text: string): { students: ListedStudent[]; unread: string[] } {
  const students = new Map<string, ListedStudent>();
  const unread = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const codes: string[] = [];
    const words: string[] = [];
    for (const token of line.split(/[\s,;]+/)) {
      const code = codeIn(token);
      if (code) codes.push(code);
      else if (looksMistyped(token)) unread.add(token);
      else if (hasLetter(token)) words.push(token);
    }
    const name = codes.length === 1 ? words.join(" ") : "";
    for (const code of codes) if (!students.get(code)?.name) students.set(code, { code, name });
  }
  return { students: [...students.values()], unread: [...unread] };
}

const CODE_HEAD = /^(?:รหัส(?!วิชา|กลุ่ม|สาขา|คณะ|หลักสูตร|ไปรษณีย์)|เลขทะเบียน|เลขประจำตัว(?!ประชาชน)|เลขนักศึกษา|student\s?(?:id|code|no|number))/i;
const NAME_HEAD = /^(?:คำนำหน้า|ชื่อ(?!วิชา|เล่น)|นามสกุล|สกุล|(?:full|first|last)?\s?name|surname)/i;
const cellText = (cell: unknown) => (typeof cell === "string" || typeof cell === "number" ? String(cell).replace(/\s+/g, " ").trim() : "");

// ตารางที่มีหลายคอลัมน์ เหลือบรรทัดละคน เฉพาะรหัสกับชื่อ
function tableText(data: unknown[][]): string {
  const rows = data.map((row) => Array.from(row, cellText));
  const head = rows.findIndex((row) => row.some((cell) => CODE_HEAD.test(cell)));
  if (head >= 0) {
    const codeAt = rows[head].findIndex((cell) => CODE_HEAD.test(cell));
    const nameAt = rows[head].flatMap((cell, index) => (NAME_HEAD.test(cell) ? [index] : []));
    const below = rows.slice(head + 1);
    if (below.some((row) => codeIn(row[codeAt] ?? ""))) {
      return below.flatMap((row) => {
        const cell = row[codeAt] ?? "";
        const code = codeIn(cell) ?? (looksMistyped(cell) ? cell : null);
        return code ? [[code, ...nameAt.map((index) => row[index])].filter(Boolean).join(" ")] : [];
      }).join("\n");
    }
  }
  return rows.flatMap((row) => {
    const at = row.findIndex(codeIn);
    if (at < 0) return row.filter((cell) => /^\d+$/.test(cell) && looksMistyped(cell)).slice(0, 1);
    const name = row.slice(at + 1).find(hasLetter);
    return [[codeIn(row[at]), name].filter(Boolean).join(" ")];
  }).join("\n");
}

// ก๊อปจาก Excel คั่นช่องด้วยแท็บ ช่องที่มีขึ้นบรรทัดใหม่ข้างในครอบด้วยเครื่องหมายคำพูด
function copiedCells(text: string): string[][] {
  const rows: string[][] = [[]];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^\t\r\n]*))(\t|\r?\n|$)/g)) {
    rows.at(-1)!.push(quoted?.replaceAll('""', '"') ?? plain);
    if (end && end !== "\t") rows.push([]);
  }
  return rows;
}

const hasStudent = (text: string) => studentList(text).students.length > 0;

export function tidyPaste(text: string): string {
  if (!text.includes("\t")) return text;
  const tidy = tableText(copiedCells(text));
  return hasStudent(tidy) ? tidy : text;
}

export function sheetText(sheets: { data: unknown[][] }[]): string {
  return sheets.map((sheet) => tableText(sheet.data)).find(hasStudent) ?? "";
}
