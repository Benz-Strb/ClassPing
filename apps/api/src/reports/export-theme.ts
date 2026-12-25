import type { Ink } from './export-tables.js';
import type { Result } from './export-options.js';

// สีชุดเดียวกับเว็บโหมดสว่าง
export const COLOR = {
  ink: '#17293b',
  muted: '#566879',
  line: '#e2e9f0',
  headLine: '#9fbad3',
  band: '#cfe2f3',
  onBand: '#3d5a75',
  bar: '#cfe2f3',
  foot: '#f4f7fa',
} as const;

export const INKS: Record<Ink, string> = {
  late: '#75552b',
  absent: '#b3362a',
  muted: '#6b7d8f',
  strong: COLOR.ink,
};

export const TONES: Record<Result, { fill: string | null; ink: string }> = {
  present: { fill: '#e6f0f9', ink: '#1f5c94' },
  late: { fill: '#f8f2e7', ink: '#75552b' },
  absent: { fill: '#fbeceb', ink: '#b3362a' },
  leave: { fill: '#edf2f7', ink: '#566879' },
  pending: { fill: '#dbe3eb', ink: '#17293b' },
  unrecorded: { fill: null, ink: '#6b7d8f' },
};

export const STACK = [
  ['present', '#5b95cc'],
  ['late', '#dfab5c'],
  ['absent', '#d9695a'],
  ['leave', '#b5c4d3'],
] as const;
