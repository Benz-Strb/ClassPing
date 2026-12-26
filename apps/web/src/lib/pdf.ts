import { getDocument, GlobalWorkerOptions, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();

// ตัวแกะรูปสแกนใน PDF โหลดเฉพาะไฟล์ที่ต้องใช้
const DECODERS: Record<string, URL> = {
  "jbig2.wasm": new URL("pdfjs-dist/wasm/jbig2.wasm", import.meta.url),
  "openjpeg.wasm": new URL("pdfjs-dist/wasm/openjpeg.wasm", import.meta.url),
};
class Decoders {
  async fetch({ filename }: { filename: string }) {
    const url = DECODERS[filename];
    const response = url && await fetch(url);
    if (!response?.ok) throw new Error(`Missing ${filename}`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

// PDF วัดเป็น 72 จุดต่อนิ้ว จอวัดเป็น 96
const SCREEN = 96 / 72;
// จอมือถือวาดภาพใหญ่กว่านี้ไม่ได้
const MAX_PIXELS = 16_000_000;

export type Drawing = { canvas: HTMLCanvasElement; done: Promise<void>; cancel: () => void };
export type PdfPage = { width: number; height: number; draw: (scale: number) => Drawing };
export type PdfFile = { pages: PdfPage[]; close: () => void };

export async function openPdf(data: ArrayBuffer): Promise<PdfFile> {
  const task = getDocument({ data: new Uint8Array(data), BinaryDataFactory: Decoders });
  try {
    const file = await task.promise;
    const pages = await Promise.all(Array.from({ length: file.numPages }, async (_, index): Promise<PdfPage> => {
      const page = await file.getPage(index + 1);
      const { width, height } = page.getViewport({ scale: SCREEN });
      return { width, height, draw: (scale) => draw(page, width * height, scale) };
    }));
    return { pages, close: () => void task.destroy() };
  } catch (error) {
    void task.destroy();
    throw error;
  }
}

function draw(page: PDFPageProxy, area: number, scale: number): Drawing {
  const sharp = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / area) / scale);
  const viewport = page.getViewport({ scale: SCREEN * scale * sharp });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const task = page.render({ canvas, viewport });
  return { canvas, done: task.promise, cancel: () => task.cancel() };
}
