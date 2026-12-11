export type BadgeTone = "neutral" | "info" | "live" | "success" | "warning" | "danger";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-cp-bg-elevated text-cp-muted border-cp-border",
  info: "bg-cp-selected text-cp-action-hover border-cp-selected-strong",
  live: "bg-cp-success-bg text-cp-success border-cp-success-border",
  success: "bg-cp-success-bg text-cp-success border-cp-success-border",
  warning: "bg-cp-warning-bg text-cp-warning border-cp-warning-border",
  danger: "bg-cp-danger-bg text-cp-danger border-cp-danger-border",
};

export function badgeClass(tone: BadgeTone = "neutral") {
  return `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-tight whitespace-nowrap ${BADGE_TONES[tone]}`;
}

export const ui = {
  surface: "rounded-2xl border border-cp-border bg-cp-surface p-5 sm:p-6 shadow-cp-sm min-w-0",
  feedback: "rounded-xl border border-cp-border bg-cp-surface-subtle px-5 py-4 text-sm text-cp-muted",
  tableWrap: "overflow-x-auto rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm",
  pageHeader: "flex flex-wrap items-end justify-between gap-3.5",
  hero: "relative overflow-hidden rounded-[20px] bg-gradient-to-br from-[#173350] via-[#254f7a] to-[#34689b] p-5 sm:p-9 text-white shadow-[0_10px_30px_-10px_rgba(23,51,80,0.42)]",
  heroEyebrow: "inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-medium text-cp-selected backdrop-blur-xs",
  heroStat: "rounded-xl border border-white/15 bg-white/10 px-4 py-3.5",
  btnPrimary: "inline-flex items-center justify-center gap-2 min-h-11 rounded-[10px] border border-transparent bg-cp-action px-4.5 py-2.5 text-sm font-medium text-white no-underline shadow-[0_1px_2px_rgba(22,42,62,0.12),0_4px_10px_rgba(39,83,128,0.18)] hover:bg-cp-action-hover disabled:opacity-50",
  btnSecondary: "inline-flex items-center justify-center gap-2 min-h-11 rounded-[10px] border border-cp-border-strong bg-cp-surface px-4 py-2 text-sm font-medium text-cp-ink no-underline shadow-cp-sm hover:border-cp-action hover:bg-cp-selected hover:text-cp-action-hover disabled:opacity-50",
  btnSecondarySm: "inline-flex items-center justify-center gap-1.5 min-h-9 rounded-[10px] border border-cp-border bg-cp-surface-subtle px-3 py-1.5 text-xs font-medium text-cp-action-hover no-underline hover:border-cp-selected-strong hover:bg-cp-selected disabled:opacity-50",
  btnDanger: "inline-flex items-center justify-center gap-2 min-h-11 rounded-[10px] border border-cp-danger-border bg-cp-surface px-4 py-2 text-sm font-medium text-cp-danger no-underline hover:border-cp-danger hover:bg-cp-danger-bg disabled:opacity-50",
  btnDangerSm: "inline-flex items-center justify-center gap-1.5 min-h-9 rounded-[10px] border border-cp-danger-border bg-cp-surface px-3 py-1.5 text-xs font-medium text-cp-danger no-underline hover:border-cp-danger hover:bg-cp-danger-bg disabled:opacity-50",
  backLink: "inline-flex items-center gap-2 min-h-10 rounded-[10px] border border-cp-border bg-cp-surface px-3.5 py-1.5 text-sm font-medium text-cp-action-hover no-underline shadow-cp-sm hover:border-cp-selected-strong hover:bg-cp-selected",
  fieldLabel: "grid content-start gap-1.5 min-w-0 text-sm font-medium text-cp-ink",
  dateToolbar: "flex flex-wrap items-center gap-2.5 rounded-[14px] border border-cp-border bg-cp-surface px-4 py-3 shadow-cp-sm",
  dateToolbarBtn: "min-h-10 rounded-[10px] border border-cp-border bg-cp-surface-subtle px-3.5 py-1.5 text-sm font-medium text-cp-ink hover:border-cp-selected-strong hover:bg-cp-selected",
  codePill: "inline-flex items-center justify-center rounded-lg bg-cp-selected px-2.5 py-1 text-xs font-semibold text-cp-action-hover",
  toolLink: "flex items-center justify-between gap-3 border-t border-cp-border py-3.5 px-2 -mx-2 rounded-lg font-medium text-cp-ink no-underline min-h-12 hover:bg-cp-surface-subtle hover:text-cp-action-hover",
};

