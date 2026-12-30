"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "./icon";
import { reducedMotion } from "./popover";
import { useT } from "@/lib/i18n";

type Confirmation = { id: number; message: string; title: string; confirmLabel: string; danger: boolean; resolve: (value: boolean) => void };
type Notice = { id: number; message: string; kind: 'success' | 'error'; leaving?: boolean };
const listeners = new Set<() => void>();
const pending: Confirmation[] = [];
let notices: Notice[] = [];
let nextId = 0;
const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const getConfirmation = () => pending[0] ?? null;
const getNotices = () => notices;
const emptyNotices: Notice[] = [];

export function confirmAction(message: string, options: { title?: string; confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise(resolve => {
    pending.push({ id: ++nextId, message, title: options.title ?? 'ยืนยันการดำเนินการ', confirmLabel: options.confirmLabel ?? 'ยืนยัน', danger: options.danger ?? false, resolve });
    emit();
  });
}
function settle(id: number, confirmed: boolean) {
  if (pending[0]?.id !== id) return;
  pending.shift()!.resolve(confirmed);
  emit();
}
export function notify(message: string, kind: Notice['kind'] = 'success') {
  notices = [...notices, { id: ++nextId, message, kind }];
  emit();
}
// เลือนหายก่อนแล้วค่อยเอาออก
function dismiss(id: number) {
  if (!notices.some(notice => notice.id === id && !notice.leaving)) return;
  notices = notices.map(notice => notice.id === id ? { ...notice, leaving: true } : notice);
  emit();
  setTimeout(() => { notices = notices.filter(notice => notice.id !== id); emit(); }, reducedMotion() ? 0 : 220);
}

function NoticeItem({ notice }: { notice: Notice }) {
  const t = useT();
  useEffect(() => {
    if (notice.kind === 'error' || notice.leaving) return;
    const timer = setTimeout(() => dismiss(notice.id), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const isError = notice.kind === 'error';
  return (
    <div
      className="notification-toast pointer-events-auto flex items-start gap-3 rounded-[14px] bg-cp-surface py-3 pr-3 pl-4 text-cp-ink shadow-cp-float"
      data-kind={notice.kind}
      data-leaving={notice.leaving}
      role={isError ? 'alert' : 'status'}
    >
      <Icon name={isError ? "close" : "check"} className={`mt-1 size-5 shrink-0 ${isError ? "text-cp-danger" : "text-cp-link"}`} />
      <p className="min-w-0 flex-1 py-0.5 [overflow-wrap:anywhere]">{t(notice.message)}</p>
      <button
        type="button"
        aria-label={t("ปิดการแจ้งเตือน")}
        onClick={() => dismiss(notice.id)}
        className="-my-1 grid size-9 min-h-0 shrink-0 place-items-center text-cp-muted hover:bg-cp-selected hover:text-cp-ink"
      >
        <Icon name="close" className="size-4.5" />
      </button>
    </div>
  );
}

// กล่องที่เปิดเต็มจอบังข้อความของหน้า ให้วางตัวนี้ในกล่องด้วย
export function Notices({ className = "" }: { className?: string }) {
  const t = useT();
  const items = useSyncExternalStore(subscribe, getNotices, () => emptyNotices);
  return (
    <div
      className={`cp-notices pointer-events-none fixed right-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-90 grid max-h-[calc(100dvh-48px)] w-[min(400px,calc(100vw-32px))] gap-3 overflow-y-auto sm:right-6 sm:bottom-6 ${className}`}
      aria-label={t("การแจ้งเตือน")}
    >
      {items.map(item => <NoticeItem key={item.id} notice={item} />)}
    </div>
  );
}

export function Notifications() {
  const t = useT();
  const request = useSyncExternalStore(subscribe, getConfirmation, () => null);
  // เก็บข้อความเดิมไว้ระหว่างกล่องกำลังปิด
  const [shown, setShown] = useState<Confirmation | null>(null);
  if (request && request !== shown) setShown(request);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!request) return;
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => element?.close();
  }, [request]);
  return (
    <>
      <Notices />
      <dialog
        ref={dialog}
        className="confirmation-dialog inset-0 m-auto w-[min(440px,calc(100vw-32px))] rounded-[18px] bg-cp-surface p-5.5 text-cp-ink shadow-cp-float sm:p-6.5"
        aria-labelledby="confirmation-title"
        aria-describedby="confirmation-message"
        onCancel={event => { event.preventDefault(); if (request) settle(request.id, false); }}
      >
        {shown && (
          <>
            <h2 id="confirmation-title" className="mb-2">{t(shown.title)}</h2>
            <p id="confirmation-message" className="whitespace-pre-line text-cp-muted [overflow-wrap:anywhere]">
              {t(shown.message)}
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2.5 max-sm:[&>button]:flex-1">
              <button
                ref={cancel}
                type="button"
                className="cp-press min-h-11 rounded-xl border border-cp-border-strong bg-cp-surface px-4.5 py-2 font-medium text-cp-ink hover:bg-cp-bg"
                onClick={() => settle(shown.id, false)}
              >
                {t("ยกเลิก")}
              </button>
              <button
                type="button"
                data-danger={shown.danger}
                className={`cp-press min-h-11 rounded-xl border border-transparent px-4.5 py-2 font-medium ${
                  shown.danger ? 'bg-cp-danger text-cp-on-danger hover:bg-cp-danger/85' : 'bg-cp-action text-cp-on-action hover:bg-cp-action-hover'
                }`}
                onClick={() => settle(shown.id, true)}
              >
                {t(shown.confirmLabel)}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
