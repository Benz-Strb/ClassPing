"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { useT } from "@/lib/i18n";
import { evidenceFileName, type LeaveRequest } from "@/lib/leave";
import type { Drawing, PdfFile, PdfPage } from "@/lib/pdf";
import { ui } from "@/lib/ui";
import { Icon } from "./icon";
import { Bone, Skeleton } from "./skeleton";
import { ViewerDialog, ZoomBox } from "./viewer";

type Content = { pdf: PdfFile } | { src: string; width: number; height: number };
type File = { url: string; content: Content | null };

const PAGE_GAP = 16;

// ปุ่มเปิดหลักฐานการลา ดูในหน้านี้เลย เปิดซ้ำใช้ไฟล์เดิมไม่โหลดใหม่
export function EvidenceButton({ request }: { request: LeaveRequest }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = useRef<AbortController | null>(null);
  const { fileName, mime } = request.attachments[0];
  const student = request.student.fullName || request.student.studentId;
  const title = t(student ? `หลักฐานการลาของ ${student}` : "หลักฐานการลา");

  useEffect(() => () => loading.current?.abort(), []);
  useEffect(() => () => {
    if (!file) return;
    URL.revokeObjectURL(file.url);
    if (file.content && "pdf" in file.content) file.content.pdf.close();
  }, [file]);

  async function load() {
    loading.current?.abort();
    const { signal } = loading.current = new AbortController();
    setError(null);
    setFile(null);
    try {
      const { url: link } = await apiFetch<{ url: string }>(`/leave-requests/${request.id}/evidence`, { signal });
      const response = await fetch(link, { signal });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      // ไฟล์มาแล้วแต่แสดงไม่ได้ ยังดาวน์โหลดไปเปิดเองได้
      const content = await read(blob, url, mime).catch((reason: unknown) => {
        if (!signal.aborted) setError(reason instanceof Error && reason.name === "PasswordException" ? "ไฟล์นี้ตั้งรหัสผ่านไว้ ดาวน์โหลดแล้วใส่รหัสเพื่อเปิด" : "แสดงไฟล์นี้ไม่ได้ ลองดาวน์โหลดไปเปิดในเครื่อง");
        return null;
      });
      if (signal.aborted) {
        URL.revokeObjectURL(url);
        if (content && "pdf" in content) content.pdf.close();
        return;
      }
      setFile({ url, content });
    } catch (reason) {
      if (signal.aborted) return;
      const message = reason instanceof ApiError ? await handleApiError(reason, router) : "โหลดไฟล์ไม่ได้ ลองใหม่อีกครั้ง";
      if (message) setError(message);
      else setOpen(false);
    }
  }

  function show() {
    setOpen(true);
    if (!file) void load();
  }

  function hide() {
    setOpen(false);
    // ปิดก่อนโหลดเสร็จ ไม่ต้องโหลดต่อ
    if (!file) loading.current?.abort();
  }

  const content = file?.content;
  return (
    <>
      <button type="button" className={ui.btnSecondarySm} onClick={show}>{t("เปิดไฟล์")}</button>
      <ViewerDialog open={open} title={title} onClose={hide} actions={file && (
        <a href={file.url} download={evidenceFileName(fileName, mime)} className={ui.btnSecondarySm}><Icon name="download" className="size-4.5" /><span className="cp-wide-label">{t("ดาวน์โหลด")}</span></a>
      )}>
        {error ? (
          <div className="grid flex-1 place-content-center justify-items-center gap-4 text-center">
            <p role="alert">{t(error)}</p>
            {!file && <button type="button" className={ui.btnSecondary} onClick={() => void load()}>{t("ลองใหม่")}</button>}
          </div>
        ) : !content ? (
          <div className="grid min-h-0 flex-1 place-items-center rounded-xl bg-cp-bg"><Skeleton label="กำลังเปิดไฟล์..."><Bone className="aspect-[1/1.414] h-[min(66dvh,100vw)] !rounded-lg" /></Skeleton></div>
        ) : "pdf" in content ? <PdfView title={title} pages={content.pdf.pages} /> : (
          <ZoomBox paper title={title} width={content.width} height={content.height} fit={(room) => {
            const whole = Math.min(room.width / content.width, room.height / content.height, 2);
            return { whole, start: whole, max: Math.max(1, whole * 4) };
          }}>
            {(scale) => <Image unoptimized src={content.src} width={content.width} height={content.height} alt={title} draggable={false}
              className="max-w-none rounded-lg bg-white shadow-cp-card" style={{ width: Math.floor(content.width * scale), height: Math.floor(content.height * scale) }} />}
          </ZoomBox>
        )}
      </ViewerDialog>
    </>
  );
}

async function read(blob: Blob, url: string, mime: string): Promise<Content> {
  if (mime === "application/pdf") {
    // ตัวอ่าน PDF ใหญ่ โหลดเมื่อเจอไฟล์ PDF เท่านั้น
    const { openPdf } = await import("@/lib/pdf");
    return { pdf: await openPdf(await blob.arrayBuffer()) };
  }
  const image = new window.Image();
  image.src = url;
  await image.decode();
  return { src: url, width: image.naturalWidth, height: image.naturalHeight };
}

function PdfView({ title, pages }: { title: string; pages: PdfPage[] }) {
  const t = useT();
  const width = Math.max(...pages.map((page) => page.width));
  const tallest = Math.max(...pages.map((page) => page.height));
  return (
    <ZoomBox paper title={title} width={width} height={pages.reduce((sum, page) => sum + page.height, 0)} note={pages.length > 1 ? t(`${pages.length} หน้า`) : undefined} fit={(room) => {
      // เปิดมาให้ตัวหนังสืออ่านออก ย่อสุดคือเห็นครบหนึ่งหน้า
      const wide = room.width / width;
      const whole = Math.min(wide, room.height / tallest, 1.5);
      return { whole, start: Math.max(whole, Math.min(wide, 1.15)), max: 4 };
    }}>
      {(scale) => (
        <div className="grid justify-items-center" style={{ gap: PAGE_GAP }}>
          {pages.map((page, index) => <Page key={index} page={page} scale={scale} label={t(`หน้า ${index + 1}`)} />)}
        </div>
      )}
    </ZoomBox>
  );
}

// วาดเฉพาะหน้าที่ใกล้จอ ไฟล์หลายสิบหน้าจะได้ไม่หนักเครื่อง
function Page({ page, scale, label }: { page: PdfPage; scale: number; label: string }) {
  const paper = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = paper.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: element.closest(".cp-viewer-box"), rootMargin: "100% 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = paper.current;
    if (!element) return;
    if (!near) {
      element.replaceChildren();
      return;
    }
    // ระหว่างขยายใช้ภาพเดิมยืดไปก่อน หยุดแล้วค่อยวาดใหม่ให้คม
    let drawing: Drawing | null = null;
    const timer = setTimeout(() => {
      drawing = page.draw(scale);
      const { canvas, done } = drawing;
      canvas.className = "block size-full";
      done.then(() => element.replaceChildren(canvas), () => {});
    }, element.childElementCount ? 150 : 0);
    return () => { clearTimeout(timer); drawing?.cancel(); };
  }, [near, page, scale]);

  return <div ref={paper} role="img" aria-label={label} className="overflow-hidden rounded-lg bg-white shadow-cp-card" style={{ width: Math.floor(page.width * scale), height: Math.floor(page.height * scale) }} />;
}
