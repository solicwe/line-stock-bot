// ตรรกะแจ้งเตือนอัตโนมัติ 5 เงื่อนไข (เรียกจาก /api/cron)
import { getStock, getNews } from './stock.js';
import { computeIndicators } from './indicators.js';
import { explainNewsThai } from './gemini.js';
import { push, textMessage } from './line.js';
import {
  listUsers,
  getWatchlist,
  getTargets,
  removeTarget,
  getSettings,
  setSetting,
  getAlertState,
  setAlertState,
} from './store.js';

const SUMMARY_HOUR = 20; // ส่งสรุป watchlist ~20:00 น. ไทย (ก่อนตลาดเมกาเข้มข้น)

const SIX_HOURS = 6 * 60 * 60 * 1000;
const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;

function money(n) {
  return '$' + (Math.round(n * 100) / 100).toFixed(2);
}
function pct(n) {
  const v = Math.round(n * 100) / 100;
  return (v >= 0 ? '+' : '') + v + '%';
}

// ชั่วโมงปัจจุบันตามเวลาไทย (สำหรับโหมดปิดเตือนกลางคืน)
function thaiHour() {
  const h = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    hour12: false,
  }).format(new Date());
  return parseInt(h, 10);
}

function isQuietNow() {
  const h = thaiHour();
  return h >= 23 || h < 7;
}

// วันที่+เวลาไทยของข่าว เช่น "30 ก.ค. 20:15"
function thaiNewsTime(ms) {
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

// วันที่ไทยแบบ YYYY-MM-DD (สำหรับกันส่งสรุปซ้ำในวันเดียว)
function thaiDateStr() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

// เวลาตลาดเมกา (US Eastern) แบบรองรับ DST อัตโนมัติ
function usEastern() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  let hour = parseInt(get('hour'), 10);
  if (hour === 24) hour = 0;
  return { weekday: get('weekday'), minutes: hour * 60 + parseInt(get('minute'), 10) };
}

// เวลาไทยตอนนี้เป็นจำนวนนาทีนับจากเที่ยงคืน
function thaiMinutes() {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => p.find((x) => x.type === t)?.value;
  let h = parseInt(get('hour'), 10);
  if (h === 24) h = 0;
  return h * 60 + parseInt(get('minute'), 10);
}

// เช็คเฉพาะวันทำการของตลาดเมกา (จ–ศ ตามเวลานิวยอร์ก รองรับ DST)
// และเวลาไทย 19:00–01:00 น. (ถึงตี 1) ตามที่ผู้ใช้ต้องการ
// นอกช่วงนี้ (หลังตี 1 + กลางวันไทย + เสาร์อาทิตย์) ข้ามทันที เพื่อประหยัด
function isActiveWindow() {
  const { weekday } = usEastern();
  if (weekday === 'Sat' || weekday === 'Sun') return false;
  const th = thaiMinutes();
  return th >= 19 * 60 || th < 60; // 19:00–23:59 หรือ 00:00–00:59
}

export async function runAlerts() {
  if (!isActiveWindow()) {
    return { skipped: true, reason: 'นอกเวลาที่ตั้งไว้ (จ–ศ 19:00–01:00 น. ไทย) - ข้ามเพื่อประหยัด' };
  }
  const users = await listUsers();
  if (users.length === 0) return { users: 0, alerts: 0 };

  // รวมข้อมูลผู้ใช้ + หา symbol ทั้งหมดที่ต้องดึง (ครั้งเดียวต่อ symbol)
  const perUser = [];
  const symbols = new Set();
  for (const userId of users) {
    const [watchlist, targets, settings] = await Promise.all([
      getWatchlist(userId),
      getTargets(userId),
      getSettings(userId),
    ]);
    const symSet = new Set([...watchlist, ...Object.keys(targets)]);
    symSet.forEach((s) => symbols.add(s));
    perUser.push({ userId, symbols: [...symSet], watchlist, targets, settings });
  }

  // ดึงข้อมูลแต่ละ symbol ครั้งเดียว
  const dataMap = {};
  for (const sym of symbols) {
    try {
      const [stock, news] = await Promise.all([getStock(sym), getNews(sym, 5)]);
      if (!stock) continue;
      dataMap[sym] = {
        quote: stock.quote,
        indicators: computeIndicators(stock.quote, stock.history),
        news,
      };
    } catch (e) {
      console.error('cron fetch error', sym, e?.message);
    }
  }

  // ประเมินต่อผู้ใช้
  let alertCount = 0;
  const now = Date.now();
  for (const u of perUser) {
    // โหมดปิดเตือนกลางคืน
    if (u.settings.quietNight === '1' && isQuietNow()) continue;

    for (const sym of u.symbols) {
      const data = dataMap[sym];
      if (!data) continue;
      const state = (await getAlertState(u.userId, sym)) || {};
      const target = u.targets[sym] || null;

      const { lines, newState, clearTarget } = await evaluate(
        data,
        target,
        state,
        now
      );

      if (lines.length > 0) {
        const body = [`🔔 ${sym}`, ...lines, '', `พิมพ์ "${sym}" เพื่อดูบทวิเคราะห์เต็ม`].join(
          '\n'
        );
        await push(u.userId, textMessage(body));
        alertCount++;
      }
      if (clearTarget) await removeTarget(u.userId, sym);
      await setAlertState(u.userId, sym, newState);
    }
  }

  // ===== สรุป watchlist ประจำวัน (ส่งครั้งเดียว/วัน ตอน ~20:00 น. ไทย) =====
  let dailyCount = 0;
  if (thaiHour() === SUMMARY_HOUR) {
    const today = thaiDateStr();
    for (const u of perUser) {
      if (u.settings.lastDaily === today) continue;
      const list = u.watchlist || [];
      if (list.length > 0) {
        const lines = ['📋 สรุปหุ้นที่ติดตามวันนี้'];
        // เรียงตาม % เปลี่ยนแปลง (ลงแรงสุดขึ้นบน)
        const rows = list
          .map((sym) => dataMap[sym]?.quote)
          .filter(Boolean)
          .sort((a, b) => a.changePercent - b.changePercent);
        for (const q of rows) {
          const dot = q.changePercent >= 0 ? '🟢' : '🔴';
          lines.push(`${dot} ${q.symbol}  ${money(q.price)}  ${pct(q.changePercent)}`);
        }
        if (rows.length > 0) {
          lines.push('', 'พิมพ์ชื่อหุ้นเพื่อดูบทวิเคราะห์เต็ม');
          await push(u.userId, textMessage(lines.join('\n')));
          dailyCount++;
        }
      }
      await setSetting(u.userId, 'lastDaily', today);
    }
  }

  return { users: users.length, symbols: symbols.size, alerts: alertCount, daily: dailyCount };
}

// คืน { lines: [ข้อความ], newState, clearTarget }
async function evaluate(data, target, state, now) {
  const { quote, indicators: ind, news } = data;
  const lines = [];
  const s = { ...state };
  let clearTarget = false;
  const firstTime = state.__init !== 1;
  s.__init = 1;

  // (1) ราคาร่วง (เกิน -2% เตือน, เกิน -5% = ร่วงแรง)
  if (quote.changePercent <= -2) {
    if (now - (s.dropTs || 0) > SIX_HOURS) {
      let reason = '';
      if (ind.volumeRatio && ind.volumeRatio >= 2) reason = ' พร้อมแรงเทขายหนัก';
      const label = quote.changePercent <= -5 ? 'ราคาร่วงแรง' : 'ราคาร่วง';
      lines.push(`🔻 ${label} ${pct(quote.changePercent)} เหลือ ${money(quote.price)}${reason}`);
      s.dropTs = now;
    }
  }

  // (2) แรงเทขายผิดปกติ
  if (ind.volumeRatio && ind.volumeRatio >= 2 && quote.changePercent < 0) {
    if (now - (s.volTs || 0) > SIX_HOURS) {
      lines.push(
        `📉 มีแรงเทขายผิดปกติ (ปริมาณซื้อขายมากกว่าปกติ ${ind.volumeRatio.toFixed(
          1
        )} เท่า) ราคาลง ${pct(quote.changePercent)}`
      );
      s.volTs = now;
    }
  }

  // (3) ข่าวสำคัญ
  const latestNews = news[0];
  if (latestNews) {
    if (firstTime) {
      s.lastNewsTs = latestNews.time; // ครั้งแรกตั้ง baseline ไม่เตือน
    } else if (latestNews.time > (s.lastNewsTs || 0) && now - latestNews.time < TWO_DAYS) {
      s.lastNewsTs = latestNews.time; // เลื่อน baseline เสมอ กันเตือนข่าวเดิมซ้ำ
      const info = await explainNewsThai(latestNews.title);
      if (info) {
        const dot = info.sentiment === 'บวก' ? '🟢' : info.sentiment === 'ลบ' ? '🔴' : '⚪';
        lines.push(`📰 ${dot} ${info.text}\n🕐 ${thaiNewsTime(latestNews.time)}`);
      }
    }
  }

  // (4) สัญญาณกลับตัว - RSI เข้าเขต
  if (ind.rsi != null) {
    const zone = ind.rsi >= 70 ? 'over' : ind.rsi <= 30 ? 'under' : 'mid';
    if (firstTime) {
      s.rsiZone = zone;
    } else if (zone !== 'mid' && zone !== s.rsiZone) {
      if (zone === 'over')
        lines.push(`⚠️ ราคาขึ้นมาเยอะแล้ว อาจใกล้ย่อ (ตอนนี้ ${money(quote.price)})`);
      else lines.push(`🟢 ราคาลงมาเยอะแล้ว อาจใกล้เด้ง (ตอนนี้ ${money(quote.price)})`);
      s.rsiZone = zone;
    } else if (zone === 'mid') {
      s.rsiZone = zone;
    }
  }

  // (4) สัญญาณกลับตัว - ตัดเส้นค่าเฉลี่ย 50 วัน
  if (ind.aboveMa50 != null) {
    const side = ind.aboveMa50 ? 'above' : 'below';
    if (firstTime) {
      s.maSide = side;
    } else if (side !== s.maSide) {
      if (side === 'above')
        lines.push(`🟢 กลับตัวขึ้นเหนือแนวโน้มระยะกลาง (ตอนนี้ ${money(quote.price)})`);
      else lines.push(`🔻 หลุดแนวโน้มระยะกลาง ระวังอ่อนแรง (ตอนนี้ ${money(quote.price)})`);
      s.maSide = side;
    }
  }

  // (5) ราคาถึงเป้า
  if (target && target.price != null) {
    const hit =
      (target.op === '<' && quote.price <= target.price) ||
      (target.op === '>' && quote.price >= target.price);
    if (hit) {
      lines.push(
        `🎯 ถึงราคาเป้าแล้ว: ${target.op} ${money(target.price)} (ตอนนี้ ${money(quote.price)})`
      );
      clearTarget = true;
    }
  }

  return { lines, newState: s, clearTarget };
}
