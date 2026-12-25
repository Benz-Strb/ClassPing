"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type RefObject } from "react";
import { addDays, bangkokDate, formatBuddhistDate, formatDateRange } from "@/lib/time";
import { Icon } from "./icon";
import { Popover, usePopover } from "./popover";
import { useLang, useT } from "@/lib/i18n";

const pad = (value: number) => String(value).padStart(2, "0");
const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

// ตั้งค่าให้ element จริงแล้วส่ง event ต่อ onChange ของ React จะทำงานเหมือนกรอกเอง
function setNativeValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function labelOf(element: HTMLInputElement | HTMLSelectElement | null) {
  if (!element) return "";
  const own = element.getAttribute("aria-label");
  if (own) return own;
  const label = element.labels?.[0];
  if (!label) return "";
  return [...label.childNodes]
    .filter((node) => !node.contains(element))
    .map((node) => node.textContent?.trim())
    .filter(Boolean)
    .join(" ");
}

type SearchProps = Omit<ComponentProps<"input">, "type" | "value" | "onChange"> & { label: string; value?: string; onChange?: (value: string) => void };

// ช่องค้นหาแบบเดียวกันทุกหน้า พิมพ์แล้วกรองทันที
export function SearchInput({ label, value = "", onChange, className = "", ref, ...props }: SearchProps) {
  const t = useT();
  const own = useRef<HTMLInputElement>(null);
  const input = (ref as RefObject<HTMLInputElement | null> | undefined) ?? own;
  return (
    <span className={`cp-search ${className}`}>
      <Icon name="search" />
      <input placeholder={label} aria-label={label} {...props} ref={input} type="search" value={value} onChange={(event) => onChange?.(event.target.value)} />
      {value && <button type="button" aria-label={t("ล้างคำค้น")} onClick={() => { onChange?.(""); input.current?.focus({ preventScroll: true }); }}><Icon name="close" /></button>}
    </span>
  );
}

// รายการเลือก: select จริงยังอยู่ เปลี่ยนแค่กล่องที่เด้งออกมา
export function Select({ className = "", style, children, ...props }: ComponentProps<"select">) {
  const t = useT();
  const wrap = useRef<HTMLSpanElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const pop = usePopover();
  const [label, setLabel] = useState("");

  function show(byKeyboard = false) {
    setLabel(labelOf(select.current));
    pop.show(byKeyboard);
  }

  function onKeyDown(event: KeyboardEvent<HTMLSelectElement>) {
    if (pop.open) return;
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      show(true);
    }
  }

  return (
    <span ref={wrap} className={`cp-control ${className}`} style={style}>
      <select {...props} ref={select} data-open={pop.open} onKeyDown={onKeyDown} onMouseDown={(event) => event.preventDefault()}>
        {children}
      </select>
      <button
        type="button"
        className="cp-hit"
        tabIndex={-1}
        aria-hidden="true"
        disabled={props.disabled}
        onClick={() => {
          select.current?.focus({ preventScroll: true });
          if (pop.open) pop.hide();
          else show();
        }}
      />
      <Icon name="down" />
      {pop.open && (
        <Popover anchor={wrap} boxRef={pop.boxRef} keyboard={pop.keyboard} onDismiss={() => pop.hide()} matchWidth label={label || t("ตัวเลือก")}>
          <Options select={select} onClose={pop.hide} />
        </Popover>
      )}
    </span>
  );
}

function Options({ select, onClose }: { select: RefObject<HTMLSelectElement | null>; onClose: (byKeyboard?: boolean) => void }) {
  const t = useT();
  const [options] = useState(() =>
    [...(select.current?.options ?? [])]
      .map((option, index) => ({ index, text: option.text, value: option.value, disabled: option.disabled, hidden: option.hidden }))
      .filter((option) => !option.hidden),
  );
  const [selected] = useState(() => select.current?.selectedIndex ?? -1);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(selected);
  const searchable = options.length > 12;
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const visible = options.filter((option) => option.text.toLowerCase().includes(query.trim().toLowerCase()));
  const current = visible.some((option) => option.index === cursor) ? cursor : (visible.find((option) => !option.disabled)?.index ?? -1);

  useLayoutEffect(() => {
    list.current?.querySelector("[data-cursor=true]")?.scrollIntoView({ block: "nearest" });
  }, [current]);
  useEffect(() => {
    if (searchable && window.matchMedia("(pointer: fine)").matches) search.current?.focus({ preventScroll: true });
  }, [searchable]);

  function pick(index: number, byKeyboard = false) {
    const element = select.current;
    const option = options.find((item) => item.index === index);
    onClose(byKeyboard);
    if (!element || !option || option.disabled) return;
    element.focus({ preventScroll: true });
    if (element.selectedIndex !== index || option.value !== element.value) setNativeValue(element, option.value);
  }

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      const inSearch = event.target === search.current;
      const stop = () => { event.preventDefault(); event.stopPropagation(); };
      if (event.key === "Escape") { stop(); onClose(true); select.current?.focus({ preventScroll: true }); return; }
      if (event.key === "Tab") { onClose(true); return; }
      const enabled = visible.filter((option) => !option.disabled);
      const at = enabled.findIndex((option) => option.index === current);
      const next = ({ ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + 7, PageUp: at - 7, Home: 0, End: enabled.length - 1 } as Record<string, number>)[event.key];
      if (next !== undefined && !(inSearch && (event.key === "Home" || event.key === "End"))) {
        stop();
        setCursor(enabled[Math.max(0, Math.min(enabled.length - 1, next))]?.index ?? -1);
      } else if (event.key === "Enter" || (event.key === " " && !inSearch)) {
        stop();
        if (current >= 0) pick(current, true);
      } else if (event.key.length === 1 && !inSearch && !event.metaKey && !event.ctrlKey) {
        stop();
        typed.current = { text: event.timeStamp - typed.current.at < 600 ? typed.current.text + event.key : event.key, at: event.timeStamp };
        const match = enabled.find((option) => option.text.toLowerCase().startsWith(typed.current.text.toLowerCase()));
        if (match) setCursor(match.index);
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  return (
    <>
      {searchable && (
        <SearchInput ref={search} className="mb-1.5 !flex" label={t("ค้นหาในรายการ")} placeholder={t("ค้นหา")} aria-controls={id} aria-activedescendant={`${id}-${current}`} value={query} onChange={setQuery} />
      )}
      <div ref={list} id={id} className="cp-options" role="listbox">
        {visible.map((option) => (
          <button
            key={option.index}
            id={`${id}-${option.index}`}
            type="button"
            role="option"
            tabIndex={-1}
            disabled={option.disabled}
            aria-selected={option.index === selected}
            data-cursor={option.index === current}
            onPointerMove={() => setCursor(option.index)}
            onClick={() => pick(option.index)}
          >
            {option.text}
            {option.index === selected && <Icon name="check" />}
          </button>
        ))}
        {!visible.length && <p className="px-2.5 py-2 text-cp-muted">{t("ไม่พบ")}</p>}
      </div>
    </>
  );
}

type FieldProps = Omit<ComponentProps<"input">, "type" | "value"> & { value: string };

function useField(props: FieldProps) {
  const wrap = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = usePopover();
  const [label, setLabel] = useState("");
  const ariaLabel = props["aria-label"];
  useEffect(() => {
    // ชื่อช่องอ่านได้หลังวางลงหน้าแล้ว
    setLabel(labelOf(input.current));
  }, [ariaLabel]);
  const set = (value: string) => {
    if (input.current && input.current.value !== value) setNativeValue(input.current, value);
  };
  const close = (byKeyboard = false) => {
    pop.hide(byKeyboard);
    button.current?.focus({ preventScroll: true });
  };
  return { wrap, input, button, pop, label, set, close };
}

function Field({ field, text, icon, className = "", style, type, children, ...props }: FieldProps & { field: ReturnType<typeof useField>; text: string; icon: "calendar" | "clock"; type: "date" | "time" }) {
  const t = useT();
  const { wrap, input, button, pop, label } = field;
  return (
    <span ref={wrap} className={`cp-control ${className}`} style={style}>
      <input {...props} ref={input} type={type} className="cp-native" tabIndex={-1} onFocus={() => button.current?.focus({ preventScroll: true })} />
      <button
        ref={button}
        type="button"
        className={`cp-field ${props.value ? "" : "text-cp-muted"}`}
        disabled={props.disabled}
        aria-label={`${label} ${text}`.trim()}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={(event) => {
          if (pop.open) pop.hide();
          else pop.show(event.detail === 0);
        }}
      >
        <span className="tabular-nums">{text}</span>
      </button>
      <Icon name={icon} />
      {pop.open && (
        <Popover anchor={wrap} boxRef={pop.boxRef} keyboard={pop.keyboard} onDismiss={() => pop.hide()} label={label || t("เลือก")}>
          {children}
        </Popover>
      )}
    </span>
  );
}

export function DateInput({ text, ...props }: FieldProps & { text?: string }) {
  const t = useT();
  const field = useField(props);
  return (
    <Field {...props} field={field} type="date" icon="calendar" text={props.value ? text ?? t(formatBuddhistDate(props.value)) : t("เลือกวันที่")}>
      <Calendar value={props.value} min={props.min as string | undefined} max={props.max as string | undefined} clearable={!props.required} onPick={(value, byKeyboard) => { field.set(value); field.close(byKeyboard); }} onClose={field.close} />
    </Field>
  );
}

// เลือกช่วงวันในปฏิทินเดียว กดวันแรกแล้วกดวันสุดท้าย
export function DateRangeInput({ from, to, onChange, label, empty, presets, className = "" }: { from: string; to: string; onChange: (from: string, to: string) => void; label: string; empty: string; presets?: { label: string; from: string; to: string }[]; className?: string }) {
  const t = useT();
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = usePopover();
  const [first, setFirst] = useState("");
  const text = from && to ? t(formatDateRange(from, to)) : from ? `${t("ตั้งแต่")} ${t(formatBuddhistDate(from))}` : to ? `${t("ถึง")} ${t(formatBuddhistDate(to))}` : empty;
  const close = (byKeyboard = false) => {
    pop.hide(byKeyboard);
    button.current?.focus({ preventScroll: true });
  };
  function pick(date: string, byKeyboard = false) {
    if (date && !first) { setFirst(date); return; }
    const [start, end] = [first, date].sort();
    if (date) onChange(start, end); else onChange("", "");
    close(byKeyboard);
  }
  return (
    <span ref={wrap} className={`cp-control ${className}`}>
      <button
        ref={button}
        type="button"
        className="cp-field"
        aria-label={`${label} ${text}`}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={(event) => {
          if (pop.open) { pop.hide(); return; }
          setFirst("");
          pop.show(event.detail === 0);
        }}
      >
        <span className="truncate tabular-nums">{text}</span>
      </button>
      <Icon name="calendar" />
      {pop.open && (
        <Popover anchor={wrap} boxRef={pop.boxRef} keyboard={pop.keyboard} onDismiss={() => pop.hide()} label={label}>
          {presets && (
            <div className="flex w-[292px] flex-wrap gap-1.5 p-1.5">
              {presets.map((preset) => (
                <button key={preset.label} type="button" tabIndex={-1} className="cp-pick !min-h-9 !text-sm" aria-pressed={!first && preset.from === from && preset.to === to} onClick={() => { onChange(preset.from, preset.to); close(); }}>{t(preset.label)}</button>
              ))}
            </div>
          )}
          <Calendar value={first || from || to} until={first || to || from} clearable={!first} hint={first && t("เลือกวันสุดท้าย")} onPick={pick} onClose={close} />
        </Popover>
      )}
    </span>
  );
}

// ใส่ until แล้วระบายสีทั้งช่วง
function Calendar({ value, until = value, hint, min, max, clearable, onPick, onClose }: { value: string; until?: string; hint?: string; min?: string; max?: string; clearable: boolean; onPick: (value: string, byKeyboard?: boolean) => void; onClose: (byKeyboard?: boolean) => void }) {
  const t = useT();
  const today = bangkokDate(new Date());
  const [cursor, setCursor] = useState(value || today);
  const [month, setMonth] = useState((value || today).slice(0, 7));
  const [view, setView] = useState<"days" | "months" | "years">("days");
  const body = useRef<HTMLDivElement>(null);
  const [year, monthNumber] = month.split("-").map(Number);
  const first = `${month}-01`;
  const start = addDays(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
  const all = Array.from({ length: 42 }, (_, index) => addDays(start, index));
  const days = all[35].startsWith(month) ? all : all.slice(0, 35);
  const firstYear = year - (year % 12);
  const years = Array.from({ length: 12 }, (_, index) => String(firstYear + index));
  // ใช้ได้ทั้งวัน เดือน และปี เพราะเทียบเท่าความยาวที่ส่งมา
  const blocked = (date: string) => Boolean((min && date < min.slice(0, date.length)) || (max && date > max.slice(0, date.length)));
  const clamp = (date: string) => (min && date < min ? min.slice(0, date.length) : max && date > max ? max.slice(0, date.length) : date);
  const shift = (from: string, by: number) => {
    const [y, m] = from.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
  };
  const pageMonths = { days: 1, months: 12, years: 144 }[view];
  const pageName = { days: "เดือน", months: "ปี", years: "ช่วงปี" }[view];
  // ไทยใช้ พ.ศ. ภาษาอื่นใช้ ค.ศ.
  const era = useLang() === "th" ? 543 : 0;
  const pageBlocked = (by: number) => {
    const to = shift(month, by * pageMonths);
    if (view === "days") return blocked(to);
    if (view === "months") return blocked(to.slice(0, 4));
    return by < 0 ? blocked(String(firstYear - 1)) : blocked(String(firstYear + 12));
  };

  function turn(by: number) {
    setMonth(clamp(shift(month, by * pageMonths)));
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      body.current?.animate([{ opacity: 0, transform: `translateX(${by * 10}px)` }, { opacity: 1, transform: "none" }], { duration: 150, easing: "ease-out" });
    }
  }

  // เลือกปีแล้วไปเลือกเดือน เลือกเดือนแล้วไปเลือกวัน
  function pick(next: string) {
    const target = clamp(next);
    setMonth(target);
    if (view === "years") { setView("months"); return; }
    setCursor(clamp(`${target}-${pad(Math.min(28, Number(cursor.slice(8))))}`));
    setView("days");
  }

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      const stop = () => { event.preventDefault(); event.stopPropagation(); };
      if (event.key === "Tab") { onClose(true); return; }
      if (view !== "days") {
        const step = ({ ArrowDown: 3, ArrowUp: -3, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
        if (step) { stop(); setMonth(clamp(shift(month, view === "years" ? step * 12 : step))); }
        else if (event.key === "Enter" || event.key === " ") { stop(); pick(month); }
        else if (event.key === "Escape") { stop(); setView(view === "years" ? "months" : "days"); }
        return;
      }
      if (event.key === "Escape") { stop(); onClose(true); return; }
      const step = ({ ArrowDown: 7, ArrowUp: -7, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
      if (step) { stop(); const next = addDays(cursor, step); setCursor(next); setMonth(next.slice(0, 7)); }
      else if (event.key === "PageDown" || event.key === "PageUp") {
        stop();
        const by = (event.key === "PageDown" ? 1 : -1) * (event.shiftKey ? 12 : 1);
        const next = `${shift(cursor.slice(0, 7), by)}-${pad(Math.min(28, Number(cursor.slice(8))))}`;
        setCursor(next);
        setMonth(next.slice(0, 7));
      } else if (event.key === "Enter" || event.key === " ") { stop(); if (!blocked(cursor)) onPick(cursor, true); }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const arrow = "grid size-10 min-h-0 place-items-center hover:enabled:bg-cp-selected disabled:opacity-35";
  return (
    <div className="cp-calendar">
      <div className="mb-1 flex items-center justify-between">
        <button type="button" tabIndex={-1} aria-label={t(`${pageName}ก่อน`)} className={arrow} disabled={pageBlocked(-1)} onClick={() => turn(-1)}><Icon name="left" /></button>
        <button type="button" tabIndex={-1} className="cp-calendar-title" aria-live="polite" disabled={view === "years"} onClick={() => setView(view === "days" ? "months" : "years")}>
          {view === "days" ? t(`${MONTHS[monthNumber - 1]} ${year + 543}`) : view === "months" ? year + era : `${firstYear + era} - ${firstYear + era + 11}`}
          {view !== "years" && <Icon name="down" />}
        </button>
        <button type="button" tabIndex={-1} aria-label={t(`${pageName}ถัดไป`)} className={arrow} disabled={pageBlocked(1)} onClick={() => turn(1)}><Icon name="right" /></button>
      </div>
      <div key={view} ref={body} className={view === "days" ? "days" : "months"}>
        {view === "days" && [t("อา"), t("จ"), t("อ"), t("พ"), t("พฤ"), t("ศ"), t("ส")].map((day) => <span key={day}>{day}</span>)}
        {view === "days" && days.map((date) => (
          <button key={date} type="button" tabIndex={-1} aria-label={t(formatBuddhistDate(date))} aria-pressed={date === value || date === until} data-in={date > value && date < until} disabled={blocked(date)} data-out={!date.startsWith(month)} data-today={date === today} data-cursor={date === cursor && date !== value && date !== until} onClick={() => onPick(date)}>
            {Number(date.slice(8))}
          </button>
        ))}
        {view === "months" && MONTHS.map((name, index) => {
          const key = `${year}-${pad(index + 1)}`;
          return <button key={key} type="button" tabIndex={-1} aria-pressed={key === month} disabled={blocked(key)} data-today={today.startsWith(key)} onClick={() => pick(key)}>{t(name)}</button>;
        })}
        {view === "years" && years.map((key) => (
          <button key={key} type="button" tabIndex={-1} aria-pressed={Number(key) === year} disabled={blocked(key)} data-today={today.startsWith(key)} onClick={() => pick(key + month.slice(4))}>{Number(key) + era}</button>
        ))}
      </div>
      <div className="mt-1 flex justify-between">
        {hint ? <p role="status" className="px-2.5 py-2 text-cp-muted">{hint}</p>
          : <button type="button" tabIndex={-1} className="cp-link" disabled={blocked(today)} onClick={() => onPick(today)}>{t("วันนี้")}</button>}
        {clearable && value && <button type="button" tabIndex={-1} className="cp-link" onClick={() => onPick("")}>{t("ล้าง")}</button>}
      </div>
    </div>
  );
}

export function TimeInput(props: FieldProps) {
  const t = useT();
  const field = useField(props);
  return (
    <Field {...props} field={field} type="time" icon="clock" text={props.value ? props.value.slice(0, 5) : t("เลือกเวลา")}>
      <Times value={props.value} onSet={field.set} onClose={field.close} />
    </Field>
  );
}

function Times({ value, onSet, onClose }: { value: string; onSet: (value: string) => void; onClose: (byKeyboard?: boolean) => void }) {
  const t = useT();
  const [hour, minute] = (value || "09:00").split(":").map(Number);
  const box = useRef<HTMLDivElement>(null);
  const digits = useRef("");

  useLayoutEffect(() => {
    for (const option of box.current?.querySelectorAll<HTMLElement>("[aria-selected=true]") ?? []) {
      const column = option.parentElement!;
      column.scrollTop = option.offsetTop - column.offsetTop - column.clientHeight / 2 + 18;
    }
  }, []);

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      const stop = () => { event.preventDefault(); event.stopPropagation(); };
      const go = (h: number, m: number) => {
        stop();
        onSet(`${pad((h + 24) % 24)}:${pad((m + 60) % 60)}`);
        requestAnimationFrame(() => box.current?.querySelectorAll("[aria-selected=true]").forEach((option) => option.scrollIntoView({ block: "nearest" })));
      };
      if (["Escape", "Enter", " "].includes(event.key)) { stop(); onClose(true); }
      else if (event.key === "Tab") onClose(true);
      else if (event.key === "ArrowDown") go(hour, minute + 1);
      else if (event.key === "ArrowUp") go(hour, minute - 1);
      else if (event.key === "ArrowRight") go(hour + 1, minute);
      else if (event.key === "ArrowLeft") go(hour - 1, minute);
      else if (/^\d$/.test(event.key)) {
        stop();
        digits.current = (digits.current + event.key).slice(-4);
        const [h, m] = [Number(digits.current.slice(0, 2)), Number(digits.current.slice(2))];
        if (digits.current.length === 4 && h < 24 && m < 60) { go(h, m); digits.current = ""; }
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  return (
    <div ref={box} className="cp-times">
      <div role="listbox" aria-label={t("ชั่วโมง")}>
        {Array.from({ length: 24 }, (_, h) => <button key={h} type="button" role="option" tabIndex={-1} aria-selected={h === hour} onClick={() => onSet(`${pad(h)}:${pad(minute)}`)}>{pad(h)}</button>)}
      </div>
      <span>:</span>
      <div role="listbox" aria-label={t("นาที")}>
        {Array.from({ length: 60 }, (_, m) => <button key={m} type="button" role="option" tabIndex={-1} aria-selected={m === minute} onClick={() => { onSet(`${pad(hour)}:${pad(m)}`); onClose(); }}>{pad(m)}</button>)}
      </div>
    </div>
  );
}

export function NumberInput({ className = "", ...props }: ComponentProps<"input">) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  function step(by: number) {
    const element = input.current;
    if (!element) return;
    const low = element.min === "" ? -Infinity : Number(element.min);
    const high = element.max === "" ? Infinity : Number(element.max);
    const size = Number(element.step) || 1;
    const next = (Number(element.value) || 0) + by * size;
    setNativeValue(element, String(Number(Math.max(low, Math.min(high, next)).toFixed(4))));
  }
  return (
    <span className={`cp-number ${className}`}>
      <input {...props} ref={input} type="number" />
      <button type="button" aria-label={t("ลด")} disabled={props.disabled} onClick={() => step(-1)}><Icon name="minus" /></button>
      <button type="button" aria-label={t("เพิ่ม")} disabled={props.disabled} onClick={() => step(1)}><Icon name="plus" /></button>
    </span>
  );
}

// ช่องเลือกไฟล์ ใช้ปุ่มของเราแทนปุ่มภาษาอังกฤษของเบราว์เซอร์
export function FileInput({ fileName, hint, className = "", ...props }: Omit<ComponentProps<"input">, "type"> & { fileName?: string | null; hint: string }) {
  const t = useT();
  return (
    <label className={`cp-file ${className}`}>
      <input {...props} type="file" className="sr-only" />
      <span className="cp-file-button">{t("เลือกไฟล์")}</span>
      <span className="min-w-0 font-normal text-cp-muted [overflow-wrap:anywhere]">{fileName || hint}</span>
    </label>
  );
}
