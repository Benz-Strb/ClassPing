import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { shuffleTints, TINTS } from './course-tint.ts';

test('สุ่มสีใหม่แล้วทุกวิชาได้สีไม่ซ้ำกันและไม่ใช่สีเดิม', () => {
  let previous: string[] = [];
  for (let round = 0; round < 200; round += 1) {
    const next = shuffleTints(previous);
    assert.equal(new Set(next).size, Object.keys(TINTS).length);
    assert.ok(next.every((name, index) => name !== previous[index]));
    previous = next;
  }
});

test('สีในภาพตารางตรงกับสีบนหน้าเว็บ และมีสีของโหมดมืดครบ', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  for (const [name, hex] of Object.entries(TINTS)) {
    const found = [...css.matchAll(new RegExp(`--color-cp-tint-${name}: (#\\w+);`, 'g'))].map((match) => match[1]);
    assert.equal(found.length, 2, name);
    assert.equal(found[0], hex, name);
  }
});
