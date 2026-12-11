"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

type Confirmation = { id: number; message: string; title: string; confirmLabel: string; danger: boolean; resolve: (value: boolean) => void };
type Notice = { id: number; message: string; kind: 'success' | 'error' };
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
function dismiss(id: number) { notices = notices.filter(notice => notice.id !== id); emit(); }

function NoticeItem({ notice }: { notice: Notice }) {
  useEffect(() => {
    if (notice.kind === 'error') return;
    const timer = setTimeout(() => dismiss(notice.id), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const isError = notice.kind === 'error';
  return (
    <div
      className="notification-toast pointer-events-auto flex items-start gap-3 rounded-[14px] border border-cp-border bg-cp-surface p-4 text-cp-ink shadow-cp-float"
      data-kind={notice.kind}
      role={isError ? 'alert' : 'status'}
    >
      <span
        className={`grid size-[34px] shrink-0 place-items-center rounded-[10px] ${
          isError ? 'bg-cp-danger-bg text-cp-danger' : 'bg-cp-success-bg text-cp-success'
        }`}
        aria-hidden="true"
      >
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="9" />
          {notice.kind === 'success' ? <path d="m8 12 3 3 5-6" /> : <path d="M12 7v6m0 3v1" />}
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <strong className="text-[14.5px] font-semibold">
          {notice.kind === 'success' ? 'สำเร็จแล้ว' : 'ดำเนินการไม่สำเร็จ'}
        </strong>
        <p className="mt-1 text-[13.5px] text-cp-muted [overflow-wrap:anywhere]">{notice.message}</p>
      </div>
      <button
        type="button"
        aria-label="ปิดการแจ้งเตือน"
        onClick={() => dismiss(notice.id)}
        className="-my-1.5 -mr-1.5 grid size-10 place-items-center rounded-lg text-cp-muted hover:bg-cp-bg hover:text-cp-ink"
      >
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="m6 6 12 12M6 18 18 6" />
        </svg>
      </button>
    </div>
  );
}

export function Notifications() {
  const request = useSyncExternalStore(subscribe, getConfirmation, () => null);
  const items = useSyncExternalStore(subscribe, getNotices, () => emptyNotices);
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
      <div
        className="pointer-events-none fixed right-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-90 grid max-h-[calc(100dvh-48px)] w-[min(400px,calc(100vw-32px))] gap-3 overflow-y-auto sm:right-6 sm:bottom-6"
        aria-label="การแจ้งเตือน"
      >
        {items.map(item => <NoticeItem key={item.id} notice={item} />)}
      </div>
      <dialog
        ref={dialog}
        className="confirmation-dialog inset-0 m-auto w-[min(440px,calc(100vw-32px))] rounded-[18px] border border-cp-border bg-cp-surface p-5.5 text-cp-ink shadow-cp-float sm:p-7"
        aria-labelledby="confirmation-title"
        aria-describedby="confirmation-message"
        onCancel={event => { event.preventDefault(); if (request) settle(request.id, false); }}
      >
        {request && (
          <>
            <div
              className={`mb-4.5 grid size-12 place-items-center rounded-xl ${
                request.danger ? 'bg-cp-danger-bg text-cp-danger' : 'bg-cp-selected text-cp-action-hover'
              }`}
              data-danger={request.danger}
              aria-hidden="true"
            >
              <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v6m0 3v1" />
              </svg>
            </div>
            <h2 id="confirmation-title" className="mb-2.5 text-xl font-semibold">{request.title}</h2>
            <p id="confirmation-message" className="whitespace-pre-line text-[14.5px] leading-relaxed text-cp-muted [overflow-wrap:anywhere]">
              {request.message}
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2.5 max-sm:[&>button]:flex-1">
              <button
                ref={cancel}
                type="button"
                className="min-h-11 rounded-[10px] border border-cp-border-strong bg-cp-surface px-4.5 py-2 font-medium text-cp-ink hover:bg-cp-bg"
                onClick={() => settle(request.id, false)}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                data-danger={request.danger}
                className={`min-h-11 rounded-[10px] border border-transparent px-4.5 py-2 font-medium text-white ${
                  request.danger ? 'bg-cp-danger hover:bg-[#961f1f]' : 'bg-cp-action hover:bg-cp-action-hover'
                }`}
                onClick={() => settle(request.id, true)}
              >
                {request.confirmLabel}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
