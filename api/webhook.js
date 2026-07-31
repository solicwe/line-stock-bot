// ประตูรับข้อความจาก LINE
import { verifySignature, reply, textMessage } from '../lib/line.js';
import { handleMessage } from '../lib/commands.js';
import { welcomeMessage } from '../lib/format.js';

// ต้องปิด bodyParser เพื่ออ่าน raw body มาตรวจลายเซ็น
export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(200).send('LINE Stock Bot is running ✅');
    return;
  }

  const signature = req.headers['x-line-signature'];
  const raw = await readRawBody(req);

  let body;
  if (raw) {
    // เคสปกติ: อ่าน raw body ได้ → ตรวจลายเซ็นเต็มรูปแบบ
    if (!verifySignature(raw, signature)) {
      console.error('ลายเซ็น LINE ไม่ถูกต้อง');
      res.status(401).send('bad signature');
      return;
    }
    try {
      body = JSON.parse(raw);
    } catch {
      body = {};
    }
  } else if (req.body) {
    // เคสสำรอง: แพลตฟอร์มแปลง body ไปแล้ว (raw ว่าง) → ใช้ body ที่แปลงมา
    console.warn('raw body ว่าง - ข้ามการตรวจลายเซ็น (แพลตฟอร์มอ่าน body ไปก่อน)');
    body = typeof req.body === 'string' ? safeJson(req.body) : req.body;
  } else {
    res.status(400).send('no body');
    return;
  }

  const events = body.events || [];
  await Promise.all(events.map(handleEvent));
  res.status(200).send('OK');
}

async function handleEvent(event) {
  try {
    const replyToken = event.replyToken;

    // มีคนเพิ่งเพิ่มบอทเป็นเพื่อน → ส่งข้อความต้อนรับ
    if (event.type === 'follow') {
      if (replyToken) await reply(replyToken, welcomeMessage());
      return;
    }

    if (event.type !== 'message' || event.message?.type !== 'text') return;
    if (!replyToken) return;
    const userId = event.source?.userId;
    const messages = await handleMessage(userId, event.message.text);
    await reply(replyToken, messages);
  } catch (e) {
    console.error('handleEvent error', e?.message);
    try {
      if (event.replyToken)
        await reply(event.replyToken, textMessage('ขออภัย เกิดข้อผิดพลาดชั่วคราว ลองใหม่อีกครั้งนะครับ 🙏'));
    } catch {
      /* เงียบไว้ */
    }
  }
}

function readRawBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', () => resolve('')); // ถ้าอ่านไม่ได้ ให้ไปใช้ req.body แทน
  });
}

function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}
