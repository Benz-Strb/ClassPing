import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MARK = '#test#';

// รูปทดสอบ ข้างในเขียนบอกไว้ว่าตัวตรวจหน้าหรือตัวอ่านข้อความต้องตอบอะไร
const picture = (magic: Buffer, answer: unknown) =>
  Buffer.concat([magic, Buffer.from(MARK + JSON.stringify(answer) + MARK)]);
export const jpeg = (answer: unknown = {}) => picture(JPEG, answer);
export const png = (answer: unknown = {}) => picture(PNG, answer);
export const pdf = (answer: unknown = {}) => picture(Buffer.from('%PDF-1.4\n'), answer);

export interface TestFace {
  embedding: number[];
  bbox?: [number, number, number, number];
  yaw?: number;
  pitch?: number;
  liveness?: number | null;
}

interface Answer {
  faces?: TestFace[];
  text?: string[];
  error?: { status: number; code: string };
}

const read = (body: Buffer): Answer => {
  const text = body.toString('utf8');
  const from = text.indexOf(MARK) + MARK.length;
  return JSON.parse(text.slice(from, text.indexOf(MARK, from))) as Answer;
};

// คนละคนเอาค่าหน้าที่ตั้งฉากกัน score คือความเหมือนกับคนนั้น
export function faceOf(seed: number, score = 1, other = 400): number[] {
  const v = new Array<number>(512).fill(0);
  v[seed] = score;
  v[other] = Math.sqrt(1 - score * score);
  return v;
}

export interface Services {
  url: string;
  calls: string[];
  // ไฟล์อัดที่ MediaMTX มี แยกตาม path ของกล้อง
  recordings: Map<string, { start: string; duration: number }[]>;
  close(): Promise<void>;
}

// แทนตัวตรวจหน้า Typhoon และ MediaMTX ให้รู้คำตอบแน่นอน ส่วนฐานข้อมูลเป็นของจริง
export async function startServices(): Promise<Services> {
  const calls: string[] = [];
  const recordings: Services['recordings'] = new Map();
  const server: Server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (part: Buffer) => parts.push(part));
    req.on('end', () => {
      const path = req.url ?? '';
      calls.push(path);
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (path === '/health') return reply(200, { data: { model: 'buffalo_l' } });
      const asked = new URL(path, 'http://media');
      if (asked.pathname === '/list') return reply(200, recordings.get(asked.searchParams.get('path')!) ?? []);
      if (asked.pathname === '/get') return res.writeHead(200, { 'Content-Type': 'video/mp4' }).end(`clip ${asked.search}`);
      const answer = read(Buffer.concat(parts));
      if (answer.error) {
        return reply(answer.error.status, { error: { code: answer.error.code, message: answer.error.code } });
      }
      if (asked.pathname.endsWith('/ocr')) {
        return reply(200, { data: { lines: (answer.text ?? []).map((text) => ({ text, score: null })) } });
      }
      const faces = (answer.faces ?? []).map((face) => ({
        bbox: face.bbox ?? [100, 100, 300, 340],
        detScore: 0.9,
        embedding: face.embedding,
        pose: { yaw: face.yaw ?? 0, pitch: face.pitch ?? 0, roll: 0 },
        liveness: face.liveness ?? null,
        crop: jpeg({ faces: [face] }).toString('base64'),
      }));
      if (path === '/faces/enroll') {
        if (faces.length !== 1) {
          return reply(422, { error: { code: faces.length ? 'MULTIPLE_FACES' : 'NO_FACE', message: 'รูปนี้ใช้ไม่ได้' } });
        }
        return reply(200, { data: { ...faces[0], sharpness: 100, model: 'buffalo_l' } });
      }
      return reply(200, { data: { width: 1280, height: 720, faces, skippedSmall: 0 } });
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    recordings,
    close: () => new Promise((done) => server.close(() => done())),
  };
}
