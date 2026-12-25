"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { SearchInput } from "./controls";
import { Icon } from "./icon";
import { Popover, usePopover } from "./popover";

interface Option { value: string; label: string; detail: string }

// เลือกได้หลายรายการ ไม่เลือกเลยคือทั้งหมด
export function MultiSelect({ label, empty, search, chosen, options, value, onChange }: { label: string; empty: string; search?: string; chosen: (count: number) => string; options: Option[]; value: string[]; onChange: (value: string[]) => void }) {
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = usePopover();
  const text = !value.length ? empty : value.length === 1 ? options.find((option) => option.value === value[0])?.label ?? chosen(1) : chosen(value.length);
  const close = (byKeyboard = false) => {
    pop.hide(byKeyboard);
    button.current?.focus({ preventScroll: true });
  };
  return (
    <span ref={wrap} className={`cp-control w-full ${value.length ? "is-on" : ""}`}>
      <button ref={button} type="button" className="cp-field" aria-label={`${label} ${text}`} aria-haspopup="dialog" aria-expanded={pop.open} onClick={(event) => { if (pop.open) pop.hide(); else pop.show(event.detail === 0); }}>
        <span className="truncate">{text}</span>
      </button>
      <Icon name="down" />
      {pop.open && (
        <Popover anchor={wrap} boxRef={pop.boxRef} keyboard={pop.keyboard} onDismiss={() => pop.hide()} matchWidth label={label}>
          <Choices search={search} status={value.length ? chosen(value.length) : empty} options={options} value={value} onChange={onChange} onClose={close} />
        </Popover>
      )}
    </span>
  );
}

function Choices({ search, status, options, value, onChange, onClose }: { search?: string; status: string; options: Option[]; value: string[]; onChange: (value: string[]) => void; onClose: (byKeyboard?: boolean) => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const visible = options.filter((option) => `${option.label} ${option.detail}`.toLowerCase().includes(words));

  useEffect(() => {
    // จอสัมผัสไม่เด้งแป้นพิมพ์ขึ้นมาเอง
    const fine = window.matchMedia("(pointer: fine)").matches;
    box.current?.querySelector<HTMLElement>(fine ? "input" : "input[type=checkbox]")?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
      } else if (event.key === "Tab") {
        // กล่องอยู่ท้ายหน้า ให้ Tab วนอยู่ในกล่อง
        const items = [...(box.current?.querySelectorAll<HTMLElement>("input, button") ?? [])];
        const at = items.indexOf(document.activeElement as HTMLElement);
        if (event.shiftKey ? at <= 0 : at === items.length - 1) {
          event.preventDefault();
          items.at(event.shiftKey ? -1 : 0)?.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div ref={box} className="w-[min(22rem,calc(100vw-28px))] min-w-full">
      {search && <SearchInput className="mb-1.5 !flex !w-full" label={search} value={query} onChange={setQuery} />}
      <div className="cp-options cp-choices">
        {visible.map((option) => (
          <label key={option.value}>
            <input type="checkbox" checked={value.includes(option.value)} onChange={(event) => onChange(event.target.checked ? [...value, option.value] : value.filter((item) => item !== option.value))} />
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            <span className="text-sm text-cp-muted tabular-nums">{option.detail}</span>
          </label>
        ))}
        {!visible.length && <p className="px-2.5 py-2 text-cp-muted">{t("ไม่พบ")}</p>}
      </div>
      <div className="mt-1.5 flex items-center justify-between border-t border-cp-border pt-1.5">
        <span role="status" className="px-2.5 text-sm">{status}</span>
        <span>
          {value.length > 0 && <button type="button" className="cp-link" onClick={() => onChange([])}>{t("ล้าง")}</button>}
          <button type="button" className="cp-link" onClick={() => onClose()}>{t("เสร็จ")}</button>
        </span>
      </div>
    </div>
  );
}
