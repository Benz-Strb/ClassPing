// ตรวจว่าทุกคำสั่งฐานข้อมูลใน apps/api ใช้ตาราง คอลัมน์ ความสัมพันธ์ และฟังก์ชันที่มีอยู่จริง
// เทสต์อื่นของ API ใช้ฐานข้อมูลปลอม พิมพ์ชื่อคอลัมน์ผิดก็ยังผ่าน รันหลัง supabase db start
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import ts from 'typescript';

const container = process.env.DB_CONTAINER ?? 'supabase_db_ClassPing';
const ask = (sql) => JSON.parse(execFileSync('docker', ['exec', '-e', 'PGPASSWORD=postgres', container, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-Atc', sql], { encoding: 'utf8' }));
const columns = ask(`select json_object_agg(table_name, cols) from (
  select table_name, json_agg(column_name) cols from information_schema.columns where table_schema = 'public' group by 1) t`);
const links = ask(`select json_agg(json_build_object('name', conname, 'a', conrelid::regclass::text, 'b', confrelid::regclass::text,
  'column', (select attname from pg_attribute where attrelid = conrelid and attnum = conkey[1])))
  from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace`);
const functions = ask(`select json_object_agg(proname, coalesce(proargnames, '{}')) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'`);

const FILTERS = new Set(['eq', 'neq', 'in', 'is', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'not', 'order', 'contains', 'overlaps']);
const WRITES = new Set(['insert', 'update', 'upsert']);
const problems = [];
const seen = { from: 0, select: 0, filter: 0, write: 0, rpc: 0 };

// "id, room:rooms!fk(name)" -> [['id'], ['room:rooms!fk', 'name']]
function split(text) {
  const parts = [];
  let depth = 0, part = '';
  for (const char of text + ',') {
    if (char === ',' && !depth) { if (part.trim()) parts.push(part.trim()); part = ''; continue; }
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    part += char;
  }
  return parts;
}

function checkSelect(table, text, report, embedded = new Map()) {
  for (const part of split(text)) {
    const nested = part.match(/^([^(]+)\((.*)\)$/s);
    if (!nested) {
      const name = part.split(':').at(-1);
      if (name !== '*' && !columns[table].includes(name)) report(`${table} ไม่มีคอลัมน์ ${name}`);
      continue;
    }
    const [head, ...hints] = nested[1].trim().split('!');
    const [target, alias = target] = head.split(':').reverse();
    if (!columns[target]) { report(`ไม่มีตาราง ${target}`); continue; }
    const between = links.filter(({ a, b }) => (a === table && b === target) || (a === target && b === table));
    const hint = hints.find((item) => item !== 'inner' && item !== 'left');
    // บอกทางเชื่อมด้วยชื่อ constraint หรือชื่อคอลัมน์ก็ได้
    if (hint ? between.filter(({ name, column }) => name === hint || column === hint).length !== 1 : between.length !== 1)
      report(`${table} ต่อกับ ${target} ไม่ได้ (${hint ?? `มี ${between.length} ความสัมพันธ์`})`);
    embedded.set(alias.trim(), target);
    checkSelect(target, nested[2], report, embedded);
  }
  return embedded;
}

for (const file of globSync('apps/api/src/**/*.ts').filter((name) => !name.endsWith('.spec.ts'))) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const constants = new Map();
  const text = (node) => {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) return constants.get(node.text);
    if (ts.isBinaryExpression(node)) { const both = [text(node.left), text(node.right)]; return both.includes(undefined) ? undefined : both.join(''); }
    return undefined;
  };
  const chains = [];
  const variables = new Map();
  // db.from('x').select('y').eq('z', 1) ไล่จากตัวนอกสุดเข้าไปหา from
  const unwind = (node) => {
    const calls = [];
    let at = node;
    while (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) { calls.unshift({ name: at.expression.name.text, args: at.arguments, node: at }); at = at.expression.expression; }
    return { calls, root: at };
  };
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) { const value = text(node.initializer); if (value !== undefined) constants.set(node.name.text, value); }
    const outer = ts.isCallExpression(node) && !(ts.isPropertyAccessExpression(node.parent) && ts.isCallExpression(node.parent.parent));
    if (outer) {
      const { calls, root } = unwind(node);
      const start = calls.findIndex(({ name }) => name === 'from' || name === 'rpc');
      const storage = ts.isPropertyAccessExpression(root) && root.name.text === 'storage';
      if (start >= 0 && !storage && /\bdb$/.test(root.getText())) {
        const chain = { calls: calls.slice(start) };
        chains.push(chain);
        let holder = node.parent;
        while (holder && !ts.isVariableDeclaration(holder) && !ts.isStatement(holder)) holder = holder.parent;
        if (holder && ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name) && !ts.isAwaitExpression(holder.initializer)) variables.set(holder.name.text, chain);
      } else if (ts.isIdentifier(root) && variables.has(root.text)) variables.get(root.text).calls.push(...calls);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  for (const { calls: [first, ...rest] } of chains) {
    const report = (message, at = first.node) => problems.push(`${file}:${source.getLineAndCharacterOfPosition(at.getEnd()).line + 1} ${message}`);
    const name = text(first.args[0]);
    // ชื่อตารางที่ส่งมาเป็นตัวแปร อ่านจากโค้ดไม่ได้
    if (name === undefined) continue;
    if (first.name === 'rpc') {
      seen.rpc += 1;
      if (!functions[name]) { report(`ไม่มีฟังก์ชัน ${name}`); continue; }
      for (const { name: arg } of first.args[1]?.properties ?? []) if (!functions[name].includes(arg.text)) report(`${name} ไม่รับ ${arg.text}`);
      continue;
    }
    seen.from += 1;
    if (!columns[name]) { report(`ไม่มีตาราง ${name}`); continue; }
    const embedded = new Map();
    for (const { name: call, args } of rest) if (call === 'select' && args[0]) {
      const wanted = text(args[0]);
      if (wanted === undefined) { report('อ่านคอลัมน์ที่เลือกจากโค้ดไม่ได้', args[0]); continue; }
      seen.select += 1;
      checkSelect(name, wanted, (message) => report(message, args[0]), embedded);
    }
    const check = (path, at) => {
      const [column, table] = path.split('.').reverse();
      const owner = table ? embedded.get(table) : name;
      if (!owner || !columns[owner].includes(column)) report(`${name} ไม่มี ${path}`, at);
    };
    for (const { name: call, args } of rest) {
      if (FILTERS.has(call)) { const path = text(args[0]); if (path !== undefined) { seen.filter += 1; check(path, args[0]); } }
      if (!WRITES.has(call)) continue;
      const rows = [];
      const collect = (node) => {
        if (ts.isObjectLiteralExpression(node)) rows.push(node);
        else ts.forEachChild(node, collect);
      };
      collect(args[0]);
      for (const row of rows) for (const property of row.properties) if (property.name && !ts.isComputedPropertyName(property.name)) { seen.write += 1; check(property.name.text, property); }
      const target = args[1]?.properties?.find((property) => property.name.text === 'onConflict');
      if (target) for (const column of text(target.initializer).split(',')) check(column.trim(), target);
    }
  }
}

console.log(`ตรวจแล้ว ${Object.entries(seen).map(([name, count]) => `${name} ${count}`).join(' · ')}`);
if (Object.values(seen).includes(0)) problems.push('อ่านคำสั่งจากโค้ดไม่ได้เลย ตัวตรวจน่าจะพัง');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
