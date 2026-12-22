import { createServer } from 'node:http';

// บัญชี outage: จำลอง API ล่มแล้วกลับมา เทสต์สั่งเปิดปิดเอง ไม่กระทบบัญชีอื่น
let outage = false;

createServer((req, res) => {
  const { url, headers, method } = req;
  if (headers.origin === 'http://127.0.0.1:3210') {
    res.setHeader('Access-Control-Allow-Origin', headers.origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
  }
  const signature = headers.authorization?.split('.').at(-1) ?? '';
  const role = Buffer.from(signature, 'base64url').toString('utf8');
  if (url === '/__outage/on' || url === '/__outage/off') {
    outage = url.endsWith('on');
    res.end('ok');
    return;
  }
  if (url === '/health') {
    res.end('ok');
    return;
  }
  res.setHeader('content-type', 'application/json');
  if (url === '/auth/v1/token?grant_type=refresh_token') {
    res.writeHead(401).end(JSON.stringify({ code: 'refresh_token_not_found', msg: 'Refresh token expired' }));
    return;
  }
  if (!['teacher', 'student', 'admin', 'wrong-domain', 'revoked', 'outage'].includes(role)) {
    res.writeHead(401).end(JSON.stringify({ error: { message: 'Invalid fixture session' } }));
    return;
  }
  const user = { id: 'e2e-user', email: `${role}@example.test`, role: role === 'outage' ? 'teacher' : role };
  if (url === '/auth/v1/user') {
    res.end(JSON.stringify({ ...user, aud: 'authenticated', app_metadata: {}, user_metadata: {} }));
  } else if (url === '/me' && role === 'wrong-domain') {
    res.writeHead(403).end(JSON.stringify({ error: { code: 'DOMAIN_NOT_ALLOWED', message: 'กรุณาใช้บัญชีมหาวิทยาลัย' } }));
  } else if (url === '/me' && role === 'revoked') {
    res.writeHead(401).end(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบใหม่' } }));
  } else if (url === '/me' && role === 'outage' && outage) {
    res.writeHead(503).end(JSON.stringify({ error: { code: 'DB_UNAVAILABLE', message: 'ลองใหม่อีกครั้ง' } }));
  } else if (url === '/me') {
    res.end(JSON.stringify({ data: { ...user, fullName: 'ผู้ใช้ทดสอบ', studentId: null } }));
  } else {
    res.writeHead(404).end(JSON.stringify({ error: { message: 'No fixture for this request' } }));
  }
}).listen(3211, '127.0.0.1');
