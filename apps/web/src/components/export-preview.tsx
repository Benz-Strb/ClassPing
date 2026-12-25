"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PARTS, type ExportPreview, type Format, type Part, type PreviewCell, type PreviewTable } from "@/lib/export";
import { useT } from "@/lib/i18n";
import { Icon } from "./icon";
import { Notices } from "./notifications";
import { reducedMotion } from "./popover";
import { TextBone, times } from "./skeleton";
import { Tabs } from "./tabs";

const PAGE_WIDTH = 842;

// เนื้อหาในไฟล์เป็นภาษาไทยเสมอ แปลเฉพาะปุ่มและข้อความรอบ ๆ
export function ExportPreviewDialog({ open, preview, format, filters, onClose, children }: { open: boolean; preview: ExportPreview | null; format: Format; filters: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [mounted, setMounted] = useState(open);
  const titleId = useId();
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open) {
      if (!element.open) element.showModal();
      title.current?.focus({ preventScroll: true });
      return;
    }
    element.close();
    const timer = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(timer);
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="cp-dialog cp-preview"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClose={() => { if (open) onClose(); }}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      {mounted && (
        <>
          <div className="cp-preview-head">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} ref={title} tabIndex={-1} className="outline-none [overflow-wrap:anywhere]">{preview ? preview.fileName : t("ตัวอย่างไฟล์")}</h2>
              <p className="text-cp-muted">
                {preview ? [t(`${preview.students} คน`), t(`${preview.sessions} คาบ`), ...(preview.pageCount ? [t(`${preview.pageCount} หน้า`)] : []), ...(filters ? [filters] : [])].join(" · ") : <TextBone className="w-40" />}
              </p>
            </div>
            <div className="cp-export-actions">{children}</div>
            <button type="button" aria-label={t("ปิดตัวอย่าง")} className="-mr-2 grid size-11 shrink-0 place-items-center text-cp-muted hover:bg-cp-selected hover:text-cp-ink" onClick={onClose}><Icon name="close" /></button>
          </div>
          {preview ? <FileView key={preview.fileName} preview={preview} format={format} /> : (
            <div role="status" aria-label={t("กำลังโหลด...")} className="cp-stage p-6"><div data-fade="true" className="grid gap-4">{times(9, (index) => <TextBone key={index} className={index % 2 ? "w-full" : "w-4/5"} />)}</div></div>
          )}
          <Notices className="!absolute max-md:!bottom-[calc(76px+env(safe-area-inset-bottom))]" />
        </>
      )}
    </dialog>
  );
}

function FileView({ preview, format }: { preview: ExportPreview; format: Format }) {
  const t = useT();
  const stage = useRef<HTMLDivElement>(null);
  const [part, setPart] = useState<Part>(preview.parts[0]);
  const pdf = format === "pdf";

  function choose(next: Part) {
    if (next === part) return;
    setPart(next);
    const box = stage.current;
    if (!box) return;
    if (pdf) {
      const page = box.querySelector<HTMLElement>(`[data-part=${next}]`);
      if (page) box.scrollTop += page.getBoundingClientRect().top - box.getBoundingClientRect().top - 20;
    } else box.scrollTo(0, 0);
    if (!reducedMotion()) box.firstElementChild?.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
  }

  // เลื่อนอ่านไปถึงส่วนไหน แท็บด้านบนตามไปด้วย
  function follow() {
    const box = stage.current;
    if (!pdf || !box) return;
    const { top, bottom, height } = box.getBoundingClientRect();
    const pages = [...box.querySelectorAll<HTMLElement>("[data-part]")];
    // ส่วนสุดท้ายสั้นกว่าจอ เลื่อนไปไม่ถึงขอบบน ให้คงตามที่กดไว้
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    if (atEnd && pages.find((page) => page.dataset.part === part)!.getBoundingClientRect().top < bottom) return;
    const current = pages.findLast((page) => page.getBoundingClientRect().top <= top + height / 3);
    if (current) setPart(current.dataset.part as Part);
  }

  const table = preview.tables.find((item) => item.part === part);
  return (
    <>
      {preview.parts.length > 1 && (
        <div className="cp-preview-tabs"><Tabs plain label={t(pdf ? "ไปที่ส่วน" : "แผ่นในไฟล์")} value={part} onChange={choose} options={preview.parts.map((key) => ({ value: key, label: t(PARTS[key]) }))} /></div>
      )}
      <div ref={stage} className="cp-stage" tabIndex={0} role="region" aria-label={t("ตัวอย่างไฟล์")} data-format={format} onScroll={follow} lang="th">
        {pdf ? <Pages preview={preview} /> : (
          <div className="cp-sheet">
            {table ? <Sheet table={table} plain={format === "csv"} /> : <SummarySheet preview={preview} />}
            {table && table.total > table.rows.length && <p className="cp-sheet-more" lang="">{t(`ตัวอย่างแสดง ${table.rows.length} แถวแรก ไฟล์จริงมีครบ ${table.total.toLocaleString("en-US")} แถว`)}</p>}
          </div>
        )}
      </div>
    </>
  );
}

const letter = (index: number): string => (index < 26 ? "" : letter(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));

function Letters({ count }: { count: number }) {
  return <tr className="letters" aria-hidden="true"><th />{times(count, (index) => <th key={index}>{letter(index)}</th>)}</tr>;
}

function cellProps(cell: PreviewCell, align: string): { children: string; "data-tone"?: string; "data-ink"?: string; "data-align": string; style?: CSSProperties } {
  if (typeof cell === "string") return { children: cell, "data-align": align };
  const [text, tone, ink, rate] = cell;
  return { children: text, "data-align": align, "data-tone": tone || undefined, "data-ink": ink || undefined, ...(rate === undefined ? {} : { style: { "--rate": `${rate}%` } as CSSProperties }) };
}

function Sheet({ table, plain }: { table: PreviewTable; plain: boolean }) {
  const { columns, rows, foot, note } = table;
  return (
    <table data-plain={plain} data-part={table.part}>
      <thead>
        <Letters count={columns.length} />
        <tr className="heads"><td className="row-number" aria-hidden="true">1</td>{columns.map((column, index) => <th key={index} scope="col" className={index === 1 ? "frozen" : undefined} data-align={column.align}>{column.label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            <td className="row-number" aria-hidden="true">{index + 2}</td>
            {row.map((cell, at) => <td key={at} className={at === 1 ? "frozen" : undefined} {...cellProps(cell, columns[at].align)} />)}
          </tr>
        ))}
      </tbody>
      {foot.length > 0 && (
        <tfoot>
          {foot.map((row, index) => (
            <tr key={index}>
              <td className="row-number" aria-hidden="true">{rows.length + index + 2}</td>
              {row.map((cell, at) => !plain && at === 1 ? null : <td key={at} colSpan={!plain && at === 0 ? 2 : undefined} {...cellProps(cell, columns[at].align)} />)}
            </tr>
          ))}
        </tfoot>
      )}
      {note && <caption>{note}</caption>}
    </table>
  );
}

const nameOf = ({ course }: ExportPreview) => `${course.code} ${course.name}${course.section ? ` · กลุ่ม ${course.section}` : ""}`;

function SummarySheet({ preview }: { preview: ExportPreview }) {
  const { kpis, info, rules } = preview.summary;
  const width = kpis.length;
  const lines: ReactNode[] = [
    <td key="a" colSpan={width} className="title">รายงานการเข้าเรียน</td>,
    <td key="b" colSpan={width} className="course">{nameOf(preview)}</td>,
    <td key="c" colSpan={width} />,
    kpis.map((item) => <td key={item.label} className="kpi" data-ink={item.ink}>{item.value}</td>),
    kpis.map((item) => <td key={item.label} className="kpi-name">{item.label}</td>),
    ...([["ข้อมูลในไฟล์นี้", info], ["เกณฑ์ของวิชา", rules]] as const).flatMap(([title, list]) => [
      <td key={`${title}-gap`} colSpan={width} />,
      <td key={title} colSpan={width} className="section">{title}</td>,
      ...list.map(([key, value]) => [<td key="key" data-ink="muted">{key}</td>, <td key="value" colSpan={width - 1}>{value}</td>]),
    ]),
  ];
  return (
    <table className="summary">
      <thead><Letters count={width} /></thead>
      <tbody>{lines.map((line, index) => <tr key={index}><td className="row-number" aria-hidden="true">{index + 1}</td>{line}</tr>)}</tbody>
    </table>
  );
}

function Pages({ preview }: { preview: ExportPreview }) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  const { pages, pageCount } = preview;
  // ย่อขยายทั้งหน้าให้พอดีจอ สัดส่วนเท่ากระดาษจริง
  useLayoutEffect(() => {
    const pages = list.current!;
    const fit = () => pages.style.setProperty("--zoom", String(Math.min(1.25, (pages.clientWidth - (pages.clientWidth < 700 ? 20 : 48)) / PAGE_WIDTH)));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(pages);
    return () => watch.disconnect();
  }, []);

  return (
    <div ref={list} className="cp-pages">
      {pages.map((page, index) => (
        <article key={index} className="cp-page" data-part={page.part} aria-label={t(`หน้า ${index + 1}`)}>
          <header data-first={index === 0}>{index === 0 && <strong>รายงานการเข้าเรียน</strong>}<span>{nameOf(preview)}</span></header>
          {"columns" in page ? <PageTable table={page} /> : <SummaryPage preview={preview} />}
          <footer><span>ClassPing · ส่งออกเมื่อ {preview.exportedAt}</span><span>หน้า {index + 1} / {pageCount}</span></footer>
        </article>
      ))}
      {pageCount > pages.length && <p className="cp-sheet-more" lang="">{t(`ตัวอย่างแสดง ${pages.length} หน้าแรก ไฟล์จริงมีครบ ${pageCount} หน้า`)}</p>}
    </div>
  );
}

function PageTable({ table }: { table: PreviewTable }) {
  const { columns, rows, foot, note, title, part } = table;
  const grid = part === "grid";
  const natural = columns.reduce((sum, column) => sum + column.width, 0);
  const width = natural * Math.min((PAGE_WIDTH - 64) / natural, grid ? 1.05 : 2);
  const draw = (cell: PreviewCell, at: number, span?: number) => {
    const { children, "data-tone": tone, ...props } = cellProps(cell, columns[at].align);
    return <td key={at} colSpan={span} {...props}>{tone ? <span data-tone={tone}>{children}</span> : children}</td>;
  };
  return (
    <>
      <h3>{title}</h3>
      <table style={{ width }} data-grid={grid}>
        <colgroup>{columns.map((column, index) => <col key={index} style={{ width: `${(column.width / natural) * 100}%` }} />)}</colgroup>
        <thead><tr>{columns.map((column, index) => <th key={index} scope="col" data-align={column.align}>{column.label}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, at) => draw(cell, at))}</tr>)}</tbody>
        {foot.length > 0 && <tfoot>{foot.map((row, index) => <tr key={index}>{row.map((cell, at) => (at === 1 ? null : draw(cell, at, at === 0 ? 2 : undefined)))}</tr>)}</tfoot>}
      </table>
      {!rows.length && <p className="note">ไม่มีรายการ</p>}
      {note && <p className="note">{note}</p>}
    </>
  );
}

const STACK = ["present", "late", "absent", "leave"] as const;

function SummaryPage({ preview }: { preview: ExportPreview }) {
  const { kpis, counts, info, rules, lowest } = preview.summary;
  return (
    <div className="cp-page-summary">
      <dl className="kpis">{kpis.map((item) => <div key={item.label}><dt>{item.label}</dt><dd data-ink={item.ink}>{item.value}</dd></div>)}</dl>
      <div className="stack" aria-hidden="true">{STACK.filter((key) => counts[key]).map((key) => <i key={key} data-status={key} style={{ flexGrow: counts[key] }} />)}</div>
      <div className="halves">
        <div>
          {([["ข้อมูลในรายงานนี้", info], ["เกณฑ์ของวิชา", rules]] as const).map(([title, list]) => (
            <div key={title}><h3>{title}</h3><dl className="facts">{list.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></div>
          ))}
        </div>
        <div>
          <h3>อัตราเข้าเรียนต่ำสุด</h3>
          {lowest.length ? (
            <table><tbody>{lowest.map((student) => <tr key={student.code}><td>{student.code}</td><td data-ink="strong">{student.name}</td><td data-align="right" data-ink="muted">ขาด {student.absent}</td><td data-align="right" data-ink="strong">{student.rate}</td></tr>)}</tbody></table>
          ) : <p className="note">ยังไม่มีผล</p>}
        </div>
      </div>
    </div>
  );
}
