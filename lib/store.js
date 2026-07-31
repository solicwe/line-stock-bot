// เก็บข้อมูลผู้ใช้/watchlist/สถานะเตือน บน Upstash Redis
import { Redis } from '@upstash/redis';

let _redis = null;
function redis() {
  if (_redis) return _redis;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    console.error('Redis ยังไม่ได้ตั้งค่า (ขาด URL/TOKEN)');
    return null;
  }
  _redis = new Redis({ url, token });
  return _redis;
}

// ---- ผู้ใช้ ----
export async function registerUser(userId) {
  const r = redis();
  if (r) await r.sadd('users', userId);
}

export async function listUsers() {
  const r = redis();
  if (!r) return [];
  return (await r.smembers('users')) || [];
}

// ---- watchlist ----
export async function addWatch(userId, symbol) {
  const r = redis();
  if (r) await r.sadd(`wl:${userId}`, symbol);
}

export async function removeWatch(userId, symbol) {
  const r = redis();
  if (r) await r.srem(`wl:${userId}`, symbol);
}

export async function getWatchlist(userId) {
  const r = redis();
  if (!r) return [];
  return (await r.smembers(`wl:${userId}`)) || [];
}

export async function isWatched(userId, symbol) {
  const r = redis();
  if (!r) return false;
  return (await r.sismember(`wl:${userId}`, symbol)) === 1;
}

// ---- ราคาเป้า ----
export async function setTarget(userId, symbol, op, price) {
  const r = redis();
  if (r) await r.hset(`targets:${userId}`, { [symbol]: JSON.stringify({ op, price }) });
}

export async function removeTarget(userId, symbol) {
  const r = redis();
  if (r) await r.hdel(`targets:${userId}`, symbol);
}

export async function getTargets(userId) {
  const r = redis();
  if (!r) return {};
  const raw = (await r.hgetall(`targets:${userId}`)) || {};
  const out = {};
  for (const [sym, val] of Object.entries(raw)) {
    out[sym] = typeof val === 'string' ? JSON.parse(val) : val;
  }
  return out;
}

// ---- การตั้งค่า ----
export async function getSettings(userId) {
  const r = redis();
  if (!r) return {};
  return (await r.hgetall(`settings:${userId}`)) || {};
}

export async function setSetting(userId, key, value) {
  const r = redis();
  if (r) await r.hset(`settings:${userId}`, { [key]: value });
}

// ---- สถานะกันเตือนซ้ำ ----
export async function getAlertState(userId, symbol) {
  const r = redis();
  if (!r) return {};
  return (await r.get(`astate:${userId}:${symbol}`)) || {};
}

export async function setAlertState(userId, symbol, state) {
  const r = redis();
  // เก็บ 14 วันพอ (กันข้อมูลค้าง)
  if (r) await r.set(`astate:${userId}:${symbol}`, state, { ex: 60 * 60 * 24 * 14 });
}
