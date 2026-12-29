import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { Queue } from 'bullmq';
import { BullFrameQueue, FRAMES_QUEUE_NAME, type FrameJob } from '../src/attendance/frame-queue.js';
import type { FrameProcessor } from '../src/attendance/frame.processor.js';
import { FrameWorker } from '../src/attendance/frame.worker.js';
import type { AppConfig } from '../src/config/config.js';

const job = (image: string): FrameJob => ({ sessionId: 's1', cameraId: 'cam1', receivedAt: '2027-01-04T02:00:00Z', image });

it('Redis ล่ม บอกกล้องทันทีว่าคิวใช้ไม่ได้ ไม่ค้างรอ', async () => {
  // พอร์ต 1 ไม่มีใครเปิด
  const queue = new BullFrameQueue({ redisHost: '127.0.0.1', redisPort: 1 } as AppConfig);
  await expect(queue.add(job('a'))).rejects.toMatchObject({ code: 'QUEUE_UNAVAILABLE' });
  await expect(queue.waiting()).rejects.toMatchObject({ code: 'QUEUE_UNAVAILABLE' });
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

  it('เปิด API ก่อน Redis ก็ใช้ได้เองเมื่อ Redis มา และบอกทันทีเมื่อ Redis หลุดไปอีก', async () => {
    const sockets = new Set<Socket>();
    const open = (port: number) =>
      new Promise<Server>((resolve) => {
        const server = createServer((client) => {
          const redis = connect(config.redisPort, config.redisHost);
          for (const socket of [client, redis]) sockets.add(socket.on('error', () => undefined));
          client.pipe(redis).pipe(client);
        }).listen(port, '127.0.0.1', () => resolve(server));
      });
    const close = (server: Server) => {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(resolve));
    };
    const first = await open(0);
    const { port } = first.address() as AddressInfo;
    await close(first);

    const queue = new BullFrameQueue({ ...config, redisPort: port });
    await expect(queue.waiting()).rejects.toMatchObject({ code: 'QUEUE_UNAVAILABLE' });
    const server = await open(port);
    try {
      await vi.waitFor(async () => expect(await queue.waiting()).toBe(0), 8000);
    } finally {
      await close(server);
    }
    await vi.waitFor(() => expect(queue.waiting()).rejects.toMatchObject({ code: 'QUEUE_UNAVAILABLE' }));
    await queue.onModuleDestroy().catch(() => undefined);
  }, 15_000);
});
