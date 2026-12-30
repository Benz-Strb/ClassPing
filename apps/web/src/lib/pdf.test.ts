import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openPdf } from "./pdf";

const pdf = vi.hoisted(() => ({ open: vi.fn(), destroy: vi.fn(), render: vi.fn(), cancel: vi.fn() }));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ GlobalWorkerOptions: {}, getDocument: (options: unknown) => pdf.open(options) }));
const size = { width: 600, height: 800 };
const page = {
  getViewport: ({ scale }: { scale: number }) => ({ width: size.width * scale, height: size.height * scale }),
  render: (options: unknown) => { pdf.render(options); return { promise: Promise.resolve(), cancel: pdf.cancel }; },
};
const asked: number[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  asked.length = 0;
  Object.assign(size, { width: 600, height: 800 });
  pdf.open.mockReturnValue({ promise: Promise.resolve({ numPages: 3, getPage: async (number: number) => { asked.push(number); return page; } }), destroy: pdf.destroy });
  vi.stubGlobal("window", { devicePixelRatio: 2 });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0 }) });
});
afterEach(() => vi.unstubAllGlobals());

it("เปิดครบทุกหน้า ขนาดเท่าของจริงบนจอ และวาดคมตามจอ", async () => {
  const file = await openPdf(new ArrayBuffer(1));
  expect(asked).toEqual([1, 2, 3]);
  expect(file.pages.map(({ width, height }) => [width, Math.round(height)])).toEqual(Array(3).fill([800, 1067]));
  const drawing = file.pages[0].draw(1);
  expect([drawing.canvas.width, drawing.canvas.height]).toEqual([1600, 2133]);
  drawing.cancel();
  expect(pdf.cancel).toHaveBeenCalled();
  expect(pdf.destroy).not.toHaveBeenCalled();
  file.close();
  expect(pdf.destroy).toHaveBeenCalled();
});

it("ขยายมากภาพไม่ใหญ่เกินที่มือถือวาดได้ หน้าเล็กจิ๋วก็ยังวาดได้", async () => {
  const [first] = (await openPdf(new ArrayBuffer(1))).pages;
  const { width, height } = first.draw(8).canvas;
  expect(width * height).toBeLessThanOrEqual(16_000_000);
  expect(width * height).toBeGreaterThan(15_900_000);
  Object.assign(size, { width: 0.1, height: 0.1 });
  const { canvas } = (await openPdf(new ArrayBuffer(1))).pages[0].draw(1);
  expect([canvas.width, canvas.height]).toEqual([1, 1]);
});

it("ไฟล์เสียบอกข้อผิดพลาดและคืนหน่วยความจำ", async () => {
  pdf.open.mockReturnValue({ promise: Promise.reject(new Error("ไฟล์เสีย")), destroy: pdf.destroy });
  await expect(openPdf(new ArrayBuffer(1))).rejects.toThrow("ไฟล์เสีย");
  expect(pdf.destroy).toHaveBeenCalled();
});

it("ตัวแกะรูปสแกนโหลดเฉพาะที่รู้จัก โหลดไม่ได้บอกชื่อไฟล์", async () => {
  await openPdf(new ArrayBuffer(1));
  const { BinaryDataFactory } = pdf.open.mock.calls[0][0] as { BinaryDataFactory: new () => { fetch: (of: { filename: string }) => Promise<Uint8Array> } };
  const decoders = new BinaryDataFactory();
  const load = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([7]).buffer }));
  vi.stubGlobal("fetch", load);
  expect([...await decoders.fetch({ filename: "jbig2.wasm" })]).toEqual([7]);
  await expect(decoders.fetch({ filename: "อื่น.wasm" })).rejects.toThrow("อื่น.wasm");
  expect(load).toHaveBeenCalledTimes(1);
  load.mockResolvedValue({ ok: false, arrayBuffer: async () => new ArrayBuffer(0) });
  await expect(decoders.fetch({ filename: "openjpeg.wasm" })).rejects.toThrow("openjpeg.wasm");
});
