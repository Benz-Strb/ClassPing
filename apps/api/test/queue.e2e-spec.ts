import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { Queue } from 'bullmq';
import { BullFrameQueue, FRAMES_QUEUE_NAME, type FrameJob } from '../src/attendance/frame-queue.js';
import type { FrameProcessor } from '../src/attendance/frame.processor.js';
import { FrameWorker } from '../src/attendance/frame.worker.js';
import type { AppConfig } from '../src/config/config.js';

const job = (image: string): FrameJob => ({ sessionId: 's1', cameraId: 'cam1', receivedAt: '2027-01-04T02:00:00Z', image });

const down = { code: 'QUEUE_UNAVAILABLE' };
// กล้องต้องได้คำตอบทันที ค้างเกินนี้ถือว่าพัง
const soon = <T>(work: Promise<T>) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('ค้าง')), 500))]);

it('ยังต่อ Redis ไม่ได้ บอกกล้องทันทีว่าคิวใช้ไม่ได้ ไม่ค้างรอ', async () => {
  // พอร์ต 1 ไม่มีใครเปิด
  const queue = new BullFrameQueue({ redisHost: '127.0.0.1', redisPort: 1 } as AppConfig);
  await expect(soon(queue.add(job('a')))).rejects.toMatchObject(down);
  await expect(soon(queue.waiting())).rejects.toMatchObject(down);
  await queue.onModuleDestroy();
});

// ต้องมี Redis จริง ใช้ตัวเปล่าสำหรับเทสต์เท่านั้น เพราะเทสต์ล้างคิวภาพ
describe.skipIf(!process.env.TEST_REDIS_PORT)('คิวภาพกับ Redis จริง', () => {
  const config = { redisHost: '127.0.0.1', redisPort: Number(process.env.TEST_REDIS_PORT) } as AppConfig;

  it('ทำทีละภาพตามลำดับ ภาพที่พังไม่หยุดคิว และไม่เหลือภาพใน Redis', async () => {
    const admin = new Queue(FRAMES_QUEUE_NAME, { connection: { host: config.redisHost, port: config.redisPort, maxRetriesPerRequest: null } });
    await admin.obliterate({ force: true });
    const queue = new BullFrameQueue(config);
    const seen: string[] = [];
    let running = 0;
    const processor = {
      process: async (data: FrameJob) => {
        expect(++running).toBe(1);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        seen.push('image' in data ? data.image : '');
        if (seen.at(-1) === 'พัง') throw new Error('ตรวจไม่ได้');
      },
    } as unknown as FrameProcessor;
    const worker = new FrameWorker(processor, config);
    try {
      await vi.waitFor(() => queue.waiting());
      for (const image of ['1', 'พัง', '3']) await queue.add(job(image));
      expect(await queue.waiting()).toBe(3);
      worker.start();
      await vi.waitFor(() => expect(seen).toEqual(['1', 'พัง', '3']), 5000);
      await vi.waitFor(async () => {
        expect(await admin.getJobCounts('waiting', 'active', 'completed', 'failed')).toEqual({ waiting: 0, active: 0, completed: 0, failed: 0 });
      });
    } finally {
      await worker.onModuleDestroy();
      await queue.onModuleDestroy();
      await admin.close();
    }
  });

  // ตัวกลางคั่นหน้า Redis ไว้สั่งให้สายหลุดได้ cutAt คือข้อความที่เท่าไรจาก API ที่ถามแล้วหลุดก่อนได้คำตอบ หลุดครั้งเดียว
  async function wire(port = 0, cutAt?: number) {
    const sockets = new Set<Socket>();
    let asked = 0;
    const server = createServer((client) => {
      const redis = connect(config.redisPort, config.redisHost);
      for (const socket of [client, redis]) sockets.add(socket.on('error', () => undefined));
      redis.pipe(client);
      client.on('data', (data) => {
        if (++asked === cutAt) {
          client.destroy();
          redis.destroy();
        } else redis.write(data);
      });
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    return {
      port: (server.address() as AddressInfo).port,
      asked: () => asked,
      close: () => {
        for (const socket of sockets) socket.destroy();
        return new Promise((resolve) => server.close(resolve));
      },
    };
  }

  it('เปิด API ก่อน Redis ก็ใช้ได้เองเมื่อ Redis มา และบอกทันทีเมื่อ Redis หลุดไปอีก', async () => {
    const spare = await wire();
    await spare.close();
    const queue = new BullFrameQueue({ ...config, redisPort: spare.port });
    await expect(soon(queue.waiting())).rejects.toMatchObject(down);

    const redis = await wire(spare.port);
    try {
      await vi.waitFor(async () => expect(await queue.waiting()).toBe(0), 8000);
    } finally {
      await redis.close();
    }
    await expect(soon(queue.add(job('a')))).rejects.toMatchObject(down);
    await expect(soon(queue.waiting())).rejects.toMatchObject(down);
    await queue.onModuleDestroy().catch(() => undefined);
  }, 15_000);

  // BullMQ เริ่มต่อครั้งเดียว ถ้าขั้นไหนล้มแล้วไม่ลองใหม่ คิวจะใช้ไม่ได้จนกว่าจะเปิด API ใหม่
  it.each([1, 2, 3])('Redis หลุดตอนเริ่มต่อ ข้อความที่ %i กลับมาแล้วใช้ได้เอง', async (nth) => {
    const redis = await wire(0, nth);
    const queue = new BullFrameQueue({ ...config, redisPort: redis.port });
    try {
      await vi.waitFor(async () => {
        expect(redis.asked()).toBeGreaterThan(nth);
        await soon(queue.waiting());
      }, 6000);
    } finally {
      await queue.onModuleDestroy().catch(() => undefined);
      await redis.close();
    }
  }, 15_000);

  // ตัวหยิบภาพตายเงียบจะแย่กว่า เพราะกล้องส่งภาพเข้าคิวได้ปกติแต่ไม่มีใครตรวจ
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('ตัวตรวจภาพ Redis หลุดที่ข้อความที่ %i ยังกลับมาหยิบภาพต่อเอง', async (nth) => {
    const redis = await wire(0, nth);
    const queue = new BullFrameQueue(config);
    const seen: string[] = [];
    const processor = { process: async (data: FrameJob) => void seen.push('image' in data ? data.image : '') } as unknown as FrameProcessor;
    const worker = new FrameWorker(processor, { ...config, redisPort: redis.port });
    try {
      await vi.waitFor(() => queue.waiting());
      worker.start();
      let sent = 0;
      await vi.waitFor(async () => {
        await queue.add(job(`${++sent}`));
        expect(redis.asked()).toBeGreaterThan(nth);
        expect(seen).toContain(`${sent - 1}`);
      }, { timeout: 12_000, interval: 300 });
    } finally {
      await worker.onModuleDestroy();
      await queue.onModuleDestroy();
      await redis.close();
    }
  }, 20_000);
});
