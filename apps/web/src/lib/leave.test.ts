import { describe, expect, it } from "vitest";
import { evidenceFileName, type LeaveRequest, pendingKey } from "./leave";

describe("evidenceFileName", () => {
  it("keeps the name the student gave", () => {
    expect(evidenceFileName("ใบรับรองแพทย์ 26 ธ.ค. 2569.pdf", "application/pdf")).toBe("ใบรับรองแพทย์ 26 ธ.ค. 2569.pdf");
    expect(evidenceFileName("IMG_0001.JPG", "image/jpeg")).toBe("IMG_0001.jpg");
    expect(evidenceFileName("scan", "image/png")).toBe("scan.png");
  });

  it("never lets the name choose the file type", () => {
    expect(evidenceFileName("ใบรับรอง.html", "application/pdf")).toBe("ใบรับรอง.pdf");
    expect(evidenceFileName("ใบรับรอง.pdf.exe", "application/pdf")).toMatch(/\.pdf$/);
    expect(evidenceFileName("รูป.png.command", "image/png")).toMatch(/\.png$/);
    // ตัวอักษรกลับทิศ ทำให้ cert\u202Efdp.exe ดูเหมือน certexe.pdf
    expect(evidenceFileName("cert\u202Efdp.exe", "application/pdf")).toBe("certfdp.pdf");
    expect(evidenceFileName("a\u0000b\n.pdf", "application/pdf")).toBe("ab.pdf");
  });

  it("still has a name when nothing is left", () => {
    expect(evidenceFileName(".html", "application/pdf")).toBe("หลักฐานการลา.pdf");
    expect(evidenceFileName("", "image/jpeg")).toBe("หลักฐานการลา.jpg");
  });
});

it("ใบที่รอตรวจเปลี่ยนเมื่อไร หน้ารายการรู้ ใบที่ตรวจแล้วและลำดับไม่เกี่ยว", () => {
  const leave = (id: string, more: Partial<LeaveRequest> = {}) => ({ id, status: "pending", ocrStatus: "done", checkIn: null, ...more }) as LeaveRequest;
  const key = pendingKey([leave("1"), leave("2")]);
  expect(pendingKey([leave("2"), leave("1"), leave("3", { status: "approved" })])).toBe(key);
  expect(pendingKey([leave("1")])).not.toBe(key);
  expect(pendingKey([leave("1", { ocrStatus: "pending" as never }), leave("2")])).not.toBe(key);
  expect(pendingKey([leave("1", { checkIn: { status: "late", firstSeenAt: null } }), leave("2")])).not.toBe(key);
  expect(pendingKey([])).toBe("");
});
