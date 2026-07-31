// แยกและจัดการคำสั่งที่ผู้ใช้พิมพ์เข้ามา
import { analyze } from './analysis.js';
import {
  getQuote,
  searchSymbol,
  getMarketOverview,
  getMarketNews,
  getTopicNews,
  isValidSymbolFormat,
} from './stock.js';
import {
  formatAnalysis,
  notFoundMessage,
  helpMessage,
  watchlistCard,
  marketCard,
  newsTopicCard,
} from './format.js';
import { summarizeMarket, summarizeNewsTopic } from './gemini.js';
import { textMessage, getMessageQuota } from './line.js';
import {
  registerUser,
  addWatch,
  removeWatch,
  getWatchlist,
  isWatched,
  setTarget,
  setSetting,
} from './store.js';

const HELP_WORDS = ['ช่วยเหลือ', 'help', 'เมนู', 'วิธีใช้', '?', 'start', 'เริ่ม'];
const LIST_WORDS = ['รายการ', 'list', 'watchlist', 'ดูรายการ'];
const MARKET_WORDS = [
  'ตลาด',
  'ภาพรวม',
  'ภาพรวมตลาด',
  'market',
  'ข่าว',
  'news',
  'ข่าวตลาด',
  'ข่าวเศรษฐกิจ',
  'fed',
  'เศรษฐกิจ',
];

// หมวดข่าว → คำค้นสำหรับ Google News
const NEWS_CATEGORIES = [
  { keys: ['fed', 'ดอกเบี้ย', 'เฟด'], label: 'FED/ดอกเบี้ย', query: 'Federal Reserve interest rates policy' },
  { keys: ['เงินเฟ้อ', 'inflation', 'cpi'], label: 'เงินเฟ้อ', query: 'US inflation CPI PCE' },
  { keys: ['เทค', 'tech', 'เทคโนโลยี'], label: 'หุ้นเทค', query: 'US technology stocks Nasdaq AI chip' },
  { keys: ['น้ำมัน', 'พลังงาน', 'oil', 'energy'], label: 'พลังงาน/น้ำมัน', query: 'oil crude energy prices OPEC' },
  { keys: ['ทอง', 'gold'], label: 'ทองคำ', query: 'gold price safe haven' },
  { keys: ['คริปโต', 'crypto', 'bitcoin', 'บิทคอยน์'], label: 'คริปโต', query: 'cryptocurrency bitcoin ethereum' },
  {
    keys: ['สงคราม', 'ภูมิรัฐศาสตร์', 'geopolitics', 'war', 'อิหร่าน', 'อิสราเอล', 'ตะวันออกกลาง'],
    label: 'สงคราม/ภูมิรัฐศาสตร์',
    query: 'geopolitics war Middle East impact stock market',
  },
];
function findCategory(input) {
  const t = input.trim().toLowerCase();
  return NEWS_CATEGORIES.find((c) => c.keys.some((k) => t === k || t.includes(k))) || null;
}

export async function handleMessage(userId, rawText) {
  await registerUser(userId);
  const text = (rawText || '').trim();
  const lower = text.toLowerCase();

  // ช่วยเหลือ
  if (HELP_WORDS.includes(lower)) return [helpMessage()];

  // ดูรายการที่ติดตาม
  if (LIST_WORDS.includes(lower)) return [await listMessage(userId)];

  // ข่าวเฉพาะหมวด เช่น "ข่าว FED", "ข่าว ทอง", "ข่าว คริปโต"
  const catMatch = text.match(/^ข่าว\s+(.+)$/i);
  if (catMatch) {
    const cat = findCategory(catMatch[1]);
    if (cat) return [await categoryNewsMessage(cat)];
  }

  // ภาพรวมตลาด + ข่าวเศรษฐกิจ (FED/ทอง/น้ำมัน ฯลฯ)
  if (MARKET_WORDS.includes(lower)) return [await marketMessage()];

  // ปิด/เปิด เตือนกลางคืน
  if (lower === 'ปิดเตือนกลางคืน') {
    await setSetting(userId, 'quietNight', '1');
    return [textMessage('🌙 ปิดเตือนช่วง 23:00–07:00 แล้ว (พิมพ์ "เปิดเตือนกลางคืน" เพื่อเปิดคืน)')];
  }
  if (lower === 'เปิดเตือนกลางคืน' || lower === 'เปิดเตือน') {
    await setSetting(userId, 'quietNight', '0');
    return [textMessage('🔔 เปิดแจ้งเตือนตลอดเวลาแล้ว')];
  }

  // ตั้งราคาเป้า: เตือน TSLA < 200
  const targetMatch = text.match(/^(?:เตือน|alert)\s+([A-Za-z.\-]+)\s*([<>])\s*([\d.]+)/i);
  if (targetMatch) {
    const sym = targetMatch[1].toUpperCase();
    const op = targetMatch[2];
    const price = parseFloat(targetMatch[3]);
    if (!isValidSymbolFormat(sym) || isNaN(price)) {
      return [textMessage('รูปแบบไม่ถูกต้อง ลองพิมพ์:  เตือน TSLA < 200')];
    }
    const q = await getQuote(sym);
    if (!q) return [notFoundMessage(sym)];
    await setTarget(userId, sym, op, price);
    await addWatch(userId, sym);
    const dir = op === '<' ? 'ต่ำกว่า' : 'สูงกว่า';
    return [
      textMessage(`🎯 ตั้งเตือนแล้ว: จะแจ้งเมื่อ ${sym} ราคา${dir} $${price}\n(ตอนนี้ $${q.price})`),
    ];
  }

  // ติดตาม / เพิ่ม
  const followMatch = text.match(/^(?:ติดตาม|follow|เพิ่ม|ตาม)\s+([A-Za-z.\-]+)/i);
  if (followMatch) {
    const sym = followMatch[1].toUpperCase();
    if (!isValidSymbolFormat(sym)) return [notFoundMessage(sym)];
    const q = await getQuote(sym);
    if (!q) return [notFoundMessage(sym)];
    await addWatch(userId, sym);
    return [textMessage(`✅ เพิ่ม ${sym} เข้ารายการติดตามแล้ว\nบอทจะคอยเตือนหุ้นตัวนี้ให้`)];
  }

  // เลิกติดตาม / ลบ
  const unfollowMatch = text.match(/^(?:เลิกติดตาม|unfollow|ลบ|เลิกตาม)\s+([A-Za-z.\-]+)/i);
  if (unfollowMatch) {
    const sym = unfollowMatch[1].toUpperCase();
    await removeWatch(userId, sym);
    return [textMessage(`🗑️ เอา ${sym} ออกจากรายการติดตามแล้ว`)];
  }

  // ไม่เข้าคำสั่งไหน → ถือว่าเป็นชื่อหุ้น/ชื่อบริษัท
  return lookupStock(userId, text);
}

// ชื่อบริษัทยอดนิยม → สัญลักษณ์ (ตอบไว + กันความกำกวม)
const ALIASES = {
  google: 'GOOGL',
  alphabet: 'GOOGL',
  facebook: 'META',
  meta: 'META',
  apple: 'AAPL',
  amazon: 'AMZN',
  tesla: 'TSLA',
  nvidia: 'NVDA',
  microsoft: 'MSFT',
  netflix: 'NFLX',
  disney: 'DIS',
  visa: 'V',
  starbucks: 'SBUX',
  coca: 'KO',
  cocacola: 'KO',
  mcdonald: 'MCD',
  mcdonalds: 'MCD',
  nike: 'NKE',
  intel: 'INTC',
  amd: 'AMD',
  paypal: 'PYPL',
  boeing: 'BA',
  ['ปตท']: 'PTT',
};

function normTf(s) {
  const t = s.replace(/\s/g, '').toLowerCase();
  if (t === '1ปี' || t === '1y') return '1y';
  if (t === '1เดือน' || t === '1mo') return '1mo';
  if (t === '6เดือน' || t === '6mo') return '6mo';
  return '3mo';
}

async function lookupStock(userId, text) {
  const cleaned0 = text.trim();

  // แยกช่วงเวลาท้ายข้อความถ้ามี เช่น "TSLA 1ปี" / "nvidia 3เดือน"
  let timeframe = '3mo';
  let cleaned = cleaned0;
  const tfMatch = cleaned0.match(/\s(1\s*เดือน|3\s*เดือน|6\s*เดือน|1\s*ปี|1mo|3mo|6mo|1y)$/i);
  if (tfMatch) {
    timeframe = normTf(tfMatch[1]);
    cleaned = cleaned0.slice(0, tfMatch.index).trim();
  }

  // 1) ลองจากชื่อยอดนิยม หรือตัวย่อที่พิมพ์มาตรงๆ
  let symbol = ALIASES[cleaned.toLowerCase()] || null;
  if (!symbol) {
    const upper = cleaned.toUpperCase().replace(/\s+/g, '');
    if (isValidSymbolFormat(upper)) symbol = upper;
  }
  let result = symbol ? await analyze(symbol, timeframe) : { error: 'notfound' };

  // 2) ถ้ายังไม่เจอ และข้อความมีตัวอักษรอังกฤษ → ค้นหาจากชื่อบริษัท
  if (result.error && /[a-zA-Z]/.test(cleaned)) {
    const found = await searchSymbol(cleaned);
    if (found) result = await analyze(found, timeframe);
  }

  // 3) ยังไม่เจอจริงๆ
  if (result.error) {
    if (!/[a-zA-Z]/.test(cleaned)) {
      return [
        textMessage(
          'ไม่เข้าใจครับ 🤔\nพิมพ์ชื่อหุ้นหรือบริษัท เช่น  TSLA  หรือ  nvidia\nหรือพิมพ์ "ช่วยเหลือ" เพื่อดูวิธีใช้'
        ),
      ];
    }
    return [notFoundMessage(cleaned)];
  }

  const [quota, following] = await Promise.all([
    getMessageQuota().catch(() => null),
    isWatched(userId, result.quote.symbol).catch(() => false),
  ]);
  return formatAnalysis(result, { quota, following });
}

// ภาพรวมตลาด + ข่าวเศรษฐกิจ + สรุปผลกระทบด้วย AI
async function marketMessage() {
  const [overview, news] = await Promise.all([getMarketOverview(), getMarketNews(6)]);
  const overviewText = overview
    .filter((o) => o.price != null && o.changePercent != null)
    .map((o) => `${o.key}: ${o.changePercent >= 0 ? '+' : ''}${o.changePercent.toFixed(2)}%`)
    .join(', ');
  const newsText = news
    .slice(0, 6)
    .map((n) => `- ${n.title}`)
    .join('\n');
  const ai = await summarizeMarket(overviewText, newsText).catch(() => null);
  return marketCard(overview, ai, news);
}

// ข่าวเฉพาะหมวด (FED/เงินเฟ้อ/เทค/น้ำมัน/ทอง/คริปโต)
async function categoryNewsMessage(cat) {
  const news = await getTopicNews(cat.query, 6);
  const newsText = news
    .slice(0, 6)
    .map((n) => `- ${n.title}`)
    .join('\n');
  const ai = await summarizeNewsTopic(cat.label, newsText).catch(() => null);
  return newsTopicCard(cat.label, ai, news);
}

async function listMessage(userId) {
  const list = await getWatchlist(userId);
  if (list.length === 0) return watchlistCard([]);
  const items = await Promise.all(
    list.map(async (sym) => {
      const q = await getQuote(sym).catch(() => null);
      return { symbol: sym, price: q?.price ?? null, changePercent: q?.changePercent ?? null };
    })
  );
  return watchlistCard(items);
}
