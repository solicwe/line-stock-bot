// ดึงราคา/ประวัติราคา/ข่าว โดยยิงตรงไปที่ endpoint สาธารณะของ Yahoo (v8 chart)
// และข่าวจาก Google News RSS - ไม่ต้องมี API key และทน rate-limit กว่าการใช้ crumb

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const FINNHUB_KEY = process.env.FINNHUB_API_KEY;

// รูปแบบสัญลักษณ์หุ้นเมกาแบบคร่าวๆ เช่น TSLA, BRK-B
export function isValidSymbolFormat(s) {
  return /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s);
}

async function fetchYahooChart(symbol, range, opts = {}) {
  const interval = opts.interval || '1d';
  const pp = opts.includePrePost ? '&includePrePost=true' : '';
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}${pp}`;
  let lastErr;
  for (const host of ['query1', 'query2']) {
    try {
      const res = await fetch(`https://${host}.finance.yahoo.com${path}`, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
      });
      if (!res.ok) {
        lastErr = new Error(`http ${res.status}`);
        continue;
      }
      return await res.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('fetch failed');
}

// ดึงราคาปัจจุบัน + ประวัติราคา ในคำขอเดียว (ดึง 1 ปีเพื่อรองรับกราฟทุกช่วง + คำนวณเส้นค่าเฉลี่ย)
export async function getStock(symbol, range = '1y') {
  try {
    const j = await fetchYahooChart(symbol, range);
    const res = j?.chart?.result?.[0];
    if (!res?.meta || res.meta.regularMarketPrice == null) return null;

    const m = res.meta;
    const ts = res.timestamp || [];
    const qd = res.indicators?.quote?.[0] || {};
    const history = [];
    for (let i = 0; i < ts.length; i++) {
      if (qd.close?.[i] == null) continue;
      history.push({
        date: new Date(ts[i] * 1000),
        close: qd.close[i],
        volume: qd.volume?.[i] ?? 0,
      });
    }
    if (history.length < 2) return null;

    const closes = history.map((h) => h.close);
    const price = m.regularMarketPrice;
    const prevClose = closes[closes.length - 2];
    const changePercent = prevClose ? ((price - prevClose) / prevClose) * 100 : 0;

    // ปริมาณเฉลี่ย 20 วันก่อนหน้า (ไม่รวมวันนี้)
    const vols = history.slice(-21, -1).map((h) => h.volume).filter((v) => v > 0);
    const avgVolume = vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : 0;

    const quote = {
      symbol: m.symbol || symbol,
      name: m.longName || m.shortName || symbol,
      price,
      prevClose,
      change: price - prevClose,
      changePercent,
      volume: m.regularMarketVolume ?? history[history.length - 1].volume ?? 0,
      avgVolume,
      currency: m.currency || 'USD',
      dayHigh: m.regularMarketDayHigh,
      dayLow: m.regularMarketDayLow,
      week52High: m.fiftyTwoWeekHigh,
      week52Low: m.fiftyTwoWeekLow,
    };
    return { quote, history };
  } catch (e) {
    console.error('getStock error', symbol, e?.message);
    return null;
  }
}

// ใช้เมื่ออยากได้แค่ราคา (เช่น ตอนตรวจว่ามีหุ้นตัวนี้จริงไหม)
export async function getQuote(symbol) {
  const s = await getStock(symbol);
  return s ? s.quote : null;
}

// เวลานิวยอร์ก (นาทีจากเที่ยงคืน) ของ timestamp
function etMinutes(ms) {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t) => p.find((x) => x.type === t)?.value;
  let h = parseInt(get('hour'), 10);
  if (h === 24) h = 0;
  return h * 60 + parseInt(get('minute'), 10);
}

// ราคาพรีมาร์เก็ต — โชว์เฉพาะช่วงก่อนตลาดเปิด (เวลานิวยอร์ก 4:00-9:30) เท่านั้น
export async function getPrePost(symbol) {
  try {
    const j = await fetchYahooChart(symbol, '1d', { interval: '1m', includePrePost: true });
    const res = j?.chart?.result?.[0];
    const m = res?.meta;
    if (!m) return null;
    const ts = res.timestamp || [];
    const closes = res.indicators?.quote?.[0]?.close || [];
    let lastT = null;
    let lastClose = null;
    for (let i = ts.length - 1; i >= 0; i--) {
      if (closes[i] != null) {
        lastT = ts[i];
        lastClose = closes[i];
        break;
      }
    }
    if (lastClose == null) return null;
    // ราคาต้องสด (ภายใน 20 นาที) และเวลานิวยอร์กของราคาอยู่ในช่วงพรี 4:00-9:30
    if (Date.now() / 1000 - lastT > 20 * 60) return null;
    const et = etMinutes(lastT * 1000);
    if (!(et >= 4 * 60 && et < 9 * 60 + 30)) return null;
    const base = m.chartPreviousClose;
    const changePercent = base ? ((lastClose - base) / base) * 100 : 0;
    return { phase: 'pre', price: lastClose, changePercent };
  } catch (e) {
    console.error('getPrePost error', symbol, e?.message);
    return null;
  }
}

// ดัชนี/สินทรัพย์สำคัญของตลาด (สำหรับภาพรวมตลาด)
const MARKET_SYMBOLS = [
  { key: 'S&P 500', sym: '^GSPC', kind: 'หุ้นใหญ่สหรัฐ', fmt: 'index' },
  { key: 'Nasdaq', sym: '^IXIC', kind: 'หุ้นเทค', fmt: 'index' },
  { key: 'Dow Jones', sym: '^DJI', kind: 'หุ้นอุตสาหกรรม', fmt: 'index' },
  { key: 'ทองคำ', sym: 'GC=F', kind: 'สินทรัพย์ปลอดภัย', fmt: 'usd' },
  { key: 'น้ำมันดิบ', sym: 'CL=F', kind: 'พลังงาน', fmt: 'usd' },
  { key: 'บอนด์ 10 ปี', sym: '^TNX', kind: 'อัตราดอกเบี้ย', fmt: 'yield' },
  { key: 'Bitcoin', sym: 'BTC-USD', kind: 'คริปโต', fmt: 'usd' },
  { key: 'ดอลลาร์ (DXY)', sym: 'DX-Y.NYB', kind: 'ค่าเงิน', fmt: 'index' },
  { key: 'VIX', sym: '^VIX', kind: 'ดัชนีความกลัว', fmt: 'index' },
];

// ดึงราคาแบบเบา (แค่ราคา + % เปลี่ยนแปลง) สำหรับ macro
async function getMini(symbol) {
  try {
    const j = await fetchYahooChart(symbol, '5d');
    const res = j?.chart?.result?.[0];
    const m = res?.meta;
    if (!m || m.regularMarketPrice == null) return null;
    const closes = (res.indicators?.quote?.[0]?.close || []).filter((c) => c != null);
    const price = m.regularMarketPrice;
    const prev = closes.length >= 2 ? closes[closes.length - 2] : m.chartPreviousClose;
    const changePercent = prev ? ((price - prev) / prev) * 100 : 0;
    return { price, changePercent };
  } catch {
    return null;
  }
}

// ภาพรวมตลาด: คืน array ของ { key, kind, fmt, price, changePercent }
export async function getMarketOverview() {
  return Promise.all(
    MARKET_SYMBOLS.map(async (it) => {
      const m = await getMini(it.sym);
      return { ...it, price: m?.price ?? null, changePercent: m?.changePercent ?? null };
    })
  );
}

// เรตแลกเงิน: 1 USD = ? บาท (ใช้สำหรับพอร์ตแบบ Dime! ที่ลงเงินเป็นบาท)
export async function getFxUsdThb() {
  try {
    const j = await fetchYahooChart('THB=X', '5d');
    const p = j?.chart?.result?.[0]?.meta?.regularMarketPrice;
    return typeof p === 'number' && p > 0 ? p : null;
  } catch (e) {
    console.error('getFxUsdThb error', e?.message);
    return null;
  }
}

// วัน XD (ex-dividend) จาก Nasdaq (ฟรี) — คืน { date:"MM/DD/YYYY", amount } หรือ null
async function getExDivDate(symbol) {
  try {
    const r = await fetch(
      `https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/dividends?assetclass=stocks`,
      { headers: { 'User-Agent': UA, Accept: 'application/json' } }
    );
    if (!r.ok) return null;
    const j = await r.json();
    const ex = j?.data?.exDividendDate;
    const amt = j?.data?.dividends?.rows?.[0]?.amount;
    if (!ex || ex === 'N/A') return null;
    return { date: ex, amount: amt || null };
  } catch {
    return null;
  }
}

// ข้อมูลพื้นฐาน (P/E, มูลค่าตลาด, ปันผล, beta, margin, วันงบ, วัน XD) จาก Finnhub + Nasdaq
export async function getFundamentals(symbol) {
  if (!FINNHUB_KEY) return null;
  try {
    const fh = (path) =>
      fetch(`https://finnhub.io/api/v1${path}&token=${FINNHUB_KEY}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    const today = new Date().toISOString().slice(0, 10);
    const nextYear = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
    const [profile, metricRes, earnings, xd] = await Promise.all([
      fh(`/stock/profile2?symbol=${symbol}`),
      fh(`/stock/metric?symbol=${symbol}&metric=all`),
      fh(`/calendar/earnings?symbol=${symbol}&from=${today}&to=${nextYear}`),
      getExDivDate(symbol),
    ]);
    const metric = metricRes?.metric || {};
    const cal = earnings?.earningsCalendar || [];
    const future = cal.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
    const fund = {
      marketCap: profile?.marketCapitalization ?? null, // หน่วยล้าน USD
      pe: metric.peBasicExclExtraTTM ?? metric.peTTM ?? null,
      dividendYield: metric.dividendYieldIndicatedAnnual ?? null,
      beta: metric.beta ?? null,
      netMargin: metric.netProfitMarginTTM ?? null,
      earningsDate: future.length ? future[0].date : null,
      exDivDate: xd?.date || null,
      exDivAmount: xd?.amount || null,
    };
    return Object.values(fund).some((v) => v != null) ? fund : null;
  } catch (e) {
    console.error('getFundamentals error', symbol, e?.message);
    return null;
  }
}

// ค้นหาสัญลักษณ์หุ้นจากชื่อบริษัท เช่น "nvidia" -> "NVDA", "facebook" -> "META"
export async function searchSymbol(query) {
  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      query
    )}&quotesCount=6&newsCount=0&enableFuzzyQuery=true`;
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) return null;
    const j = await res.json();
    // เอาเฉพาะที่เป็นหุ้น (EQUITY) ตัดพวกค่าเงิน/กองทุนที่มี = ออก
    const quotes = (j.quotes || []).filter((q) => q.symbol && !q.symbol.includes('='));
    const eq = quotes.find((q) => q.quoteType === 'EQUITY') || quotes[0];
    return eq?.symbol || null;
  } catch (e) {
    console.error('searchSymbol error', e?.message);
    return null;
  }
}

// ข่าวจาก Google News RSS
// ดึงข่าวจาก Google News RSS ตามคำค้น
async function fetchGoogleNews(query, count) {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
      query
    )}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
    return items
      .map((mm) => {
        const block = mm[1];
        const title = cleanTitle(decode(pick(block, 'title')));
        const pub = pick(block, 'pubDate');
        const link = pick(block, 'link');
        const time = pub ? new Date(pub).getTime() : Date.now();
        return { title, publisher: '', link, time, id: link || title };
      })
      .filter((n) => n.title)
      .filter((n, i, arr) => arr.findIndex((x) => x.title === n.title) === i) // ตัดข่าวซ้ำ
      .sort((a, b) => b.time - a.time) // ข่าวใหม่สุดขึ้นก่อน
      .slice(0, count);
  } catch (e) {
    console.error('fetchGoogleNews error', e?.message);
    return [];
  }
}

// ข่าวของหุ้นรายตัว
export async function getNews(symbol, count = 5) {
  return fetchGoogleNews(symbol + ' stock', count);
}

// ข่าวเศรษฐกิจ/ตลาดโดยรวม — รวม "อะไรขยับตลาดวันนี้" + ภูมิรัฐศาสตร์/สงคราม
export async function getMarketNews(count = 6) {
  const [a, b] = await Promise.all([
    fetchGoogleNews('stock market today', count),
    fetchGoogleNews('geopolitics war Middle East stock market', count),
  ]);
  const merged = [...a, ...b].filter(
    (n, i, arr) => arr.findIndex((x) => x.title === n.title) === i
  );
  merged.sort((x, y) => y.time - x.time);
  return merged.slice(0, count);
}

// ข่าวตามหัวข้อ/หมวด (เช่น ทอง, น้ำมัน, คริปโต)
export async function getTopicNews(query, count = 6) {
  return fetchGoogleNews(query, count);
}

function pick(block, tag) {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? m[1].trim() : '';
}
function decode(s) {
  return s
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, '')
    .trim();
}
// ตัด " - สำนักข่าว" ท้ายหัวข้อของ Google News ออก
function cleanTitle(t) {
  return t.replace(/\s+-\s+[^-]+$/, '').trim();
}
