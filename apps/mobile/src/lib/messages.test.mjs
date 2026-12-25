import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { MESSAGES } from './messages';
import { createTranslate } from './translate';

const THAI = /[\u0e00-\u0e7f]/;
const translate = createTranslate(MESSAGES);

// ชื่อวันกับวันที่มีตัวแปลของตัวเองอยู่แล้ว
const NOT_TEXT = new Set(['วัน{0}', 'วัน{0}ที่ {1} {2}']);

it('ข้อความไทยทุกคำในแอปมีคำแปล', () => {
  const missing = [];
  for (const entry of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(entry) || /(messages|translate|programs)\.ts$|\.(spec|test)\./.test(entry)) continue;
    const file = ts.createSourceFile(entry, readFileSync(join('src', entry), 'utf8'), ts.ScriptTarget.Latest, true, entry.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      const text = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node) ? node.text
        : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((span, index) => `{${index}}${span.literal.text}`).join('') : '';
      if (THAI.test(text) && !NOT_TEXT.has(text)) {
        const sample = text.replace(/\{(\d+)\}/g, (_all, index) => String(Number(index) + 2));
        if ([translate(sample, 'en'), translate(sample, 'zh')].some(result => THAI.test(result))) missing.push(`${entry}: ${text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  expect(missing).toEqual([]);
});
