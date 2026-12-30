export type BadgeTone = "neutral" | "info" | "live" | "success" | "warning" | "danger";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-cp-bg-elevated text-cp-muted",
  info: "bg-cp-selected text-cp-link",
  live: "bg-cp-action text-cp-on-action",
  success: "bg-cp-success-bg text-cp-success",
  warning: "bg-cp-warning-bg text-cp-warning",
  danger: "bg-cp-danger-bg text-cp-danger",
};

export function badgeClass(tone: BadgeTone = "neutral") {
  return `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] leading-tight whitespace-nowrap ${BADGE_TONES[tone]}`;
}

const button = "cp-press inline-flex items-center justify-center gap-2 rounded-xl border font-medium no-underline whitespace-nowrap disabled:opacity-50";

export const ui = {
  surface: "rounded-[18px] bg-cp-surface px-4 py-4.5 sm:px-7 sm:py-6 shadow-cp-card min-w-0",
  feedback: "rounded-[18px] bg-cp-surface px-7 py-6 text-cp-muted shadow-cp-card",
  tableWrap: "relative overflow-x-auto",
  // หัวหน้าวางบนแถบฟ้า
  pageHeader: "cp-band flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-3",
  sectionHeader: "mb-2.5 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2",
  btnPrimary: `${button} min-h-11 border-transparent bg-cp-action px-4.5 py-2 text-cp-on-action hover:bg-cp-action-hover`,
  btnApprove: `${button} min-h-11 border-transparent bg-cp-approve px-4.5 py-2 text-white hover:bg-cp-approve-hover`,
  btnSecondary: `${button} min-h-11 border-cp-border-strong bg-cp-surface px-4.5 py-2 text-cp-ink hover:border-cp-hint hover:bg-cp-surface-subtle`,
  btnSecondarySm: `${button} min-h-10 border-cp-border-strong bg-cp-surface px-3.5 py-1.5 text-cp-ink hover:border-cp-hint hover:bg-cp-surface-subtle`,
  btnDanger: `${button} min-h-11 border-cp-danger-border bg-cp-surface px-4.5 py-2 text-cp-danger hover:border-cp-danger hover:bg-cp-danger-bg`,
  btnDangerSm: `${button} min-h-10 border-cp-danger-border bg-cp-surface px-3.5 py-1.5 text-cp-danger hover:border-cp-danger hover:bg-cp-danger-bg`,
  // ปุ่มลูกศรบนแถบฟ้า
  arrow: "cp-press grid size-11 shrink-0 place-items-center rounded-xl bg-cp-raise/60 text-cp-ink hover:bg-cp-raise disabled:opacity-40",
  backLink: "-ml-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-[15px] text-cp-nav no-underline hover:bg-cp-raise/45",
  fieldLabel: "grid content-start gap-1.5 min-w-0 font-medium text-cp-ink",
  link: "cp-link",
  count: "inline-grid h-6.5 min-w-6.5 place-items-center rounded-lg bg-cp-action px-1.5 font-display text-sm font-semibold text-cp-on-action",
};
