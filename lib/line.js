// ตัวช่วยคุยกับ LINE Messaging API
import crypto from 'node:crypto';

const TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
const SECRET = process.env.LINE_CHANNEL_SECRET;

// ตรวจว่าข้อความมาจาก LINE จริง (HMAC-SHA256 ของ raw body ต้องตรงกับ header)
export function verifySignature(rawBody, signature) {
  if (process.env.SKIP_LINE_VERIFY === '1') return true;
  if (!SECRET || !signature) return false;
  const expected = crypto.createHmac('sha256', SECRET).update(rawBody).digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function reply(replyToken, messages) {
  return callLine('https://api.line.me/v2/bot/message/reply', {
    replyToken,
    messages: toArray(messages),
  });
}

export async function push(to, messages) {
  return callLine('https://api.line.me/v2/bot/message/push', {
    to,
    messages: toArray(messages),
  });
}

async function callLine(url, payload) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.error('LINE API error', res.status, await res.text());
    }
    return res;
  } catch (e) {
    console.error('LINE API exception', e?.message);
    return null;
  }
}

// ดึงโควตาข้อความฟรีของเดือนนี้ (สำหรับการ push/แจ้งเตือน) → { value, used, remaining }
export async function getMessageQuota() {
  if (!TOKEN) return null;
  try {
    const [a, b] = await Promise.all([
      fetch('https://api.line.me/v2/bot/message/quota', {
        headers: { Authorization: `Bearer ${TOKEN}` },
      }),
      fetch('https://api.line.me/v2/bot/message/quota/consumption', {
        headers: { Authorization: `Bearer ${TOKEN}` },
      }),
    ]);
    if (!a.ok || !b.ok) return null;
    const qa = await a.json();
    const qb = await b.json();
    const used = qb.totalUsage || 0;
    if (qa.type !== 'limited') return { value: '∞', used, remaining: '∞' };
    const value = qa.value || 0;
    return { value, used, remaining: Math.max(0, value - used) };
  } catch {
    return null;
  }
}

function toArray(m) {
  return Array.isArray(m) ? m.slice(0, 5) : [m];
}

export function textMessage(text) {
  return { type: 'text', text: String(text).slice(0, 5000) };
}

export function imageMessage(url) {
  return { type: 'image', originalContentUrl: url, previewImageUrl: url };
}

export function flexMessage(altText, contents) {
  return { type: 'flex', altText: String(altText).slice(0, 390), contents };
}
