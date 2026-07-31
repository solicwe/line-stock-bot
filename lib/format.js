// แปลงผลวิเคราะห์เป็นข้อความ LINE (ภาษาไทย ไม่โชว์ศัพท์เทคนิค)
import { textMessage, flexMessage } from './line.js';

const DISCLAIMER = '⚠️ ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำลงทุน';

// ธีมกลาง - ใช้เหมือนกันทุกการ์ด
const THEME = {
  headerBg: '#1F2937',
  headerSub: '#C7CDD6',
  primary: '#1F2937',
  chipBg: '#F3F4F6',
  textDark: '#1F2937',
  textMuted: '#6B7280',
  hair: '#EEEEEE',
  up: '#16A34A',
  down: '#DC2626',
  upSoft: '#4ADE80',
  downSoft: '#F87171',
};

function money(n, decimals) {
  if (n == null) return '-';
  const d = decimals != null ? decimals : Math.abs(n) >= 100 ? 0 : 2;
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function pct(n) {
  if (n == null) return '-';
  const v = Math.round(n * 100) / 100;
  return (v >= 0 ? '+' : '') + v + '%';
}
function marketVal(fmt, n) {
  if (n == null) return '-';
  if (fmt === 'yield') return (Math.round(n * 100) / 100).toFixed(2) + '%';
  const dec = Math.abs(n) >= 1000 ? 0 : 2;
  const num = n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return (fmt === 'usd' ? '$' : '') + num;
}
// วันที่ (รับได้ทั้ง "2026-10-28" และ "10/28/2026") → "28 ต.ค. 2569"
function fmtDateTh(str) {
  if (!str) return '-';
  const d = new Date(str);
  if (isNaN(d)) return str;
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return str;
  }
}
function daysUntilCard(str) {
  const d = Math.round((new Date(str).getTime() - Date.now()) / 864e5);
  return isNaN(d) ? null : d;
}
function viewEmoji(view) {
  if (view === 'น่าสนใจ') return '🟢';
  if (view === 'ระวัง') return '⚠️';
  return '⚪';
}
function directionEmoji(dir) {
  if (dir === 'ขึ้น') return '⬆️';
  if (dir === 'ลง') return '⬇️';
  return '➡️';
}
// คำอธิบายแนวโน้มแบบเข้าใจง่าย
function directionLabel(dir) {
  if (dir === 'ขึ้น') return 'ราคาน่าจะขึ้น';
  if (dir === 'ลง') return 'ราคาน่าจะลง';
  return 'ราคายังไม่ชัด';
}
function sentimentDot(s) {
  if (s === 'บวก') return '🟢';
  if (s === 'ลบ') return '🔴';
  return '⚪';
}
// เวลาปัจจุบันแบบไทย เช่น "30 ก.ค. 20:15 น."
function thaiNowLabel() {
  try {
    return (
      new Intl.DateTimeFormat('th-TH', {
        timeZone: 'Asia/Bangkok',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date()) + ' น.'
    );
  } catch {
    return '';
  }
}
// วันที่+เวลาแบบสั้น เช่น "24 ก.ค. 04:30"
function thaiDateShort(ms) {
  if (!ms) return '';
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
// แบ่งโซนราคาเป็น 3 ระดับจากแนวรับ-แนวต้าน + บอกว่าราคาปัจจุบันอยู่โซนไหน
function priceTiers(low, high, price) {
  const range = high - low;
  const buyTop = low + range / 3;
  const sellBot = low + (range * 2) / 3;
  let currentLabel = '⚪ โซนกลาง';
  if (price < buyTop) currentLabel = '🟢 โซนน่าซื้อ';
  else if (price >= sellBot) currentLabel = '🔴 โซนน่าขาย';
  return { low, high, buyTop, sellBot, currentLabel };
}

// เผื่อ Gemini ล่ม: สร้างมุมมอง/สรุปสั้นๆ จากสูตร
function fallbackAi(quote, ind, outlook, news) {
  let view = 'เป็นกลาง';
  if (ind.rsi != null && ind.rsi >= 70) view = 'ระวัง';
  else if (ind.rsi != null && ind.rsi <= 30) view = 'น่าสนใจ';
  else if (ind.aboveMa50 === true && quote.changePercent >= 0) view = 'น่าสนใจ';
  else if (ind.aboveMa50 === false) view = 'ระวัง';

  const trend =
    ind.aboveMa50 === true
      ? 'แนวโน้มกลางยังบวก'
      : ind.aboveMa50 === false
      ? 'แนวโน้มกลางยังอ่อน'
      : 'แนวโน้มไม่ชัด';

  return {
    view,
    confidence: 'ต่ำ',
    news: news.slice(0, 3).map((n) => ({ th: n.title, sentiment: 'กลาง' })),
    summary: `วันนี้${quote.changePercent >= 0 ? 'ขึ้น' : 'ลง'} ${pct(
      quote.changePercent
    )} · ${trend} (สรุปอัตโนมัติ)`,
  };
}

export function formatAnalysis(result, opts = {}) {
  return [buildAnalysisFlex(result, opts)];
}

// ---- ตัวช่วยสร้างชิ้นส่วน Flex ----
function dirArrow(dir) {
  if (dir === 'ขึ้น') return '↑';
  if (dir === 'ลง') return '↓';
  return '→';
}
function viewColors(view) {
  if (view === 'น่าสนใจ') return { bg: '#EAF3DE', tc: '#173404' };
  if (view === 'ระวัง') return { bg: '#FAEEDA', tc: '#412402' };
  return { bg: '#F1EFE8', tc: '#2C2C2A' };
}
function dotColor(s) {
  if (s === 'บวก') return '#639922';
  if (s === 'ลบ') return '#E24B4A';
  return '#888780';
}
function txt(text, o = {}) {
  return { type: 'text', text: String(text || ' '), ...o };
}
function metricBox(label, value) {
  return {
    type: 'box',
    layout: 'vertical',
    flex: 1,
    backgroundColor: '#F1EFE8',
    cornerRadius: '8px',
    paddingAll: '8px',
    spacing: 'none',
    contents: [
      txt(label, { size: 'xxs', color: '#5F5E5A' }),
      txt(value, { size: 'sm', weight: 'bold', color: '#2C2C2A' }),
    ],
  };
}

// สร้างการ์ด Flex เต็มใบจากผลวิเคราะห์
function buildAnalysisFlex(result, opts = {}) {
  const { quote, indicators: ind, news } = result;
  const ai = result.ai || fallbackAi(quote, ind, result.outlook, news);
  const o = result.outlook;
  const up = quote.changePercent >= 0;
  const changeColor = up ? THEME.upSoft : THEME.downSoft; // เขียว/แดงอ่าน ชัดบนพื้นเข้ม

  // ===== header (ธีมเดียวกับการ์ดอื่น - % ขึ้น/ลงมีสี) =====
  const header = {
    type: 'box',
    layout: 'horizontal',
    backgroundColor: THEME.headerBg,
    paddingAll: '16px',
    contents: [
      {
        type: 'box',
        layout: 'vertical',
        flex: 3,
        spacing: 'none',
        contents: [
          txt(quote.symbol, { weight: 'bold', size: 'xl', color: '#FFFFFF' }),
          txt(quote.name, { size: 'xxs', color: THEME.headerSub, wrap: false }),
        ],
      },
      {
        type: 'box',
        layout: 'vertical',
        flex: 2,
        spacing: 'none',
        contents: [
          txt(money(quote.price, 2), { weight: 'bold', size: 'lg', color: '#FFFFFF', align: 'end' }),
          txt(`${up ? '▲' : '▼'} ${pct(quote.changePercent)} วันนี้`, {
            size: 'xxs',
            color: changeColor,
            align: 'end',
          }),
        ],
      },
    ],
  };

  // ===== body =====
  const body = [];

  // แถวป้ายมุมมอง + แนวโน้ม + ความมั่นใจ
  const vc = viewColors(ai.view);
  const badges = [
    {
      type: 'box',
      layout: 'vertical',
      flex: 0,
      backgroundColor: vc.bg,
      cornerRadius: '6px',
      paddingAll: '5px',
      paddingStart: '10px',
      paddingEnd: '10px',
      contents: [txt(ai.view, { size: 'xs', color: vc.tc })],
    },
  ];
  if (o) {
    badges.push({
      type: 'box',
      layout: 'vertical',
      flex: 0,
      backgroundColor: '#F1EFE8',
      cornerRadius: '6px',
      paddingAll: '5px',
      paddingStart: '10px',
      paddingEnd: '10px',
      contents: [txt(`${dirArrow(o.direction)} ${directionLabel(o.direction)}`, { size: 'xs', color: '#444441' })],
    });
  }
  badges.push(txt(`มั่นใจ ${ai.confidence}`, { size: 'xxs', color: '#888780', gravity: 'center', align: 'end', flex: 1 }));
  body.push({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: badges });

  // ราคาพรีมาร์เก็ต (โชว์เฉพาะช่วงก่อนตลาดเปิด)
  if (result.prePost) {
    const pp = result.prePost;
    const upp = pp.changePercent >= 0;
    const label = '🌅 ราคาพรี';
    body.push({
      type: 'box',
      layout: 'horizontal',
      backgroundColor: THEME.chipBg,
      cornerRadius: '8px',
      paddingAll: '10px',
      spacing: 'sm',
      contents: [
        txt(label, { size: 'xs', color: THEME.textMuted, gravity: 'center', flex: 4 }),
        txt(`${money(pp.price, 2)}  ${upp ? '▲' : '▼'} ${pct(pp.changePercent)}`, {
          size: 'sm',
          weight: 'bold',
          color: upp ? THEME.up : THEME.down,
          align: 'end',
          gravity: 'center',
          flex: 6,
        }),
      ],
    });
  }

  // โซนราคาหลายระดับ + หมุดชี้
  if (o && o.farSupport != null && o.farResistance != null) {
    const z = priceTiers(o.farSupport, o.farResistance, quote.price);
    const frac = Math.max(0, Math.min(1, (quote.price - z.low) / (z.high - z.low || 1)));
    const before = Math.round(frac * 100);
    const after = 100 - before;
    const markerRow = { type: 'box', layout: 'horizontal', contents: [] };
    if (before > 0) markerRow.contents.push({ type: 'filler', flex: before });
    markerRow.contents.push(txt('▲', { size: 'xxs', color: '#2C2C2A', flex: 0, align: 'center' }));
    if (after > 0) markerRow.contents.push({ type: 'filler', flex: after });

    const seg = (label, bg, tc) => ({
      type: 'box',
      layout: 'vertical',
      flex: 1,
      backgroundColor: bg,
      contents: [txt(label, { size: 'xxs', color: tc, align: 'center', gravity: 'center' })],
    });

    body.push({ type: 'separator', margin: 'md', color: '#EEEEEE' });
    body.push(txt(`โซนราคา - ตอนนี้อยู่ ${z.currentLabel.replace(/^[^\s]+\s/, '')}`, { size: 'xs', color: '#5F5E5A', margin: 'md' }));
    body.push(markerRow);
    body.push({
      type: 'box',
      layout: 'horizontal',
      height: '22px',
      cornerRadius: '6px',
      contents: [
        seg('น่าซื้อ', '#C0DD97', '#173404'),
        seg('กลาง', '#D3D1C7', '#2C2C2A'),
        seg('น่าขาย', '#F09595', '#501313'),
      ],
    });
    const zoneLine = (c, name, range) => ({
      type: 'box',
      layout: 'horizontal',
      spacing: 'sm',
      contents: [
        txt('●', { size: 'xs', color: c, flex: 0 }),
        txt(name, { size: 'xxs', color: '#5F5E5A', flex: 2 }),
        txt(range, { size: 'xxs', color: '#2C2C2A', align: 'end', flex: 5 }),
      ],
    });
    body.push(zoneLine('#639922', 'น่าซื้อ', `ต่ำกว่า ${money(z.buyTop)}`));
    body.push(zoneLine('#888780', 'กลาง', `${money(z.buyTop)} – ${money(z.sellBot)}`));
    body.push(zoneLine('#E24B4A', 'น่าขาย', `ตั้งแต่ ${money(z.sellBot)} ขึ้นไป`));
  }

  // แนวรับ/แนวต้าน/กรอบ
  if (o && o.nearSupport != null) {
    body.push({ type: 'separator', margin: 'md', color: '#EEEEEE' });
    body.push({
      type: 'box',
      layout: 'horizontal',
      spacing: 'sm',
      margin: 'md',
      contents: [
        metricBox('น่าซื้อ (แนวรับ)', money(o.nearSupport)),
        metricBox('น่าขาย (แนวต้าน)', money(o.nearResistance)),
      ],
    });
  }

  // เป้าราคาที่น่าจะไปถึงใน ~2 สัปดาห์ (จากแนวโน้ม + ความผันผวนจริง)
  if (o && o.projHigh != null) {
    let tLine;
    let tColor;
    if (o.direction === 'ขึ้น') {
      tLine = `🎯 มีลุ้นขึ้นถึง ~${money(o.projHigh)}`;
      tColor = THEME.up;
    } else if (o.direction === 'ลง') {
      tLine = `🎯 เสี่ยงลงถึง ~${money(o.projLow)}`;
      tColor = THEME.down;
    } else {
      tLine = `🎯 น่าจะแกว่งในช่วง ${money(o.projLow)} – ${money(o.projHigh)}`;
      tColor = '#5F5E5A';
    }
    body.push(txt(tLine, { size: 'sm', weight: 'bold', color: tColor, margin: 'md' }));
    body.push(txt('(ประเมินจากความผันผวน ~2 สัปดาห์ ไม่ใช่การการันตี)', { size: 'xxs', color: '#888780' }));
  }

  // ช่วง 52 สัปดาห์ (มุมนักลงทุน)
  if (quote.week52High && quote.week52Low) {
    const fromHigh = ((quote.price - quote.week52High) / quote.week52High) * 100;
    body.push(
      txt(
        `ช่วง 52 สัปดาห์: ${money(quote.week52Low)} – ${money(quote.week52High)} · ห่างจุดสูงสุด ${fromHigh.toFixed(
          0
        )}%`,
        { size: 'xxs', color: '#888780', wrap: true }
      )
    );
  }

  // ข้อมูลพื้นฐาน (P/E, มูลค่าตลาด, ปันผล, วันงบ, วัน XD)
  const f = result.fundamentals;
  if (f) {
    body.push({ type: 'separator', margin: 'md', color: THEME.hair });
    body.push(txt('📊 ข้อมูลพื้นฐาน', { size: 'xs', color: THEME.textMuted, margin: 'md' }));
    body.push({
      type: 'box',
      layout: 'horizontal',
      spacing: 'sm',
      contents: [
        metricBox('P/E (ถูก/แพง)', f.pe != null ? f.pe.toFixed(1) : '-'),
        metricBox('กำไรสุทธิ', f.netMargin != null ? f.netMargin.toFixed(0) + '%' : '-'),
        metricBox('ปันผล', f.dividendYield && f.dividendYield > 0 ? f.dividendYield.toFixed(2) + '%' : 'ไม่จ่าย'),
      ],
    });
    if (f.earningsDate) {
      const dU = daysUntilCard(f.earningsDate);
      const soon = dU != null && dU >= 0 && dU <= 7;
      body.push(
        txt(
          `📅 งบออก ${fmtDateTh(f.earningsDate)}${dU != null && dU >= 0 ? ` (อีก ${dU} วัน)` : ''}${
            soon ? ' ⚠️ ใกล้แล้ว อาจผันผวนแรง' : ''
          }`,
          { size: 'xxs', color: soon ? THEME.down : '#888780', wrap: true, margin: 'sm' }
        )
      );
    }
    if (f.exDivDate && f.dividendYield > 0) {
      const xdU = daysUntilCard(f.exDivDate);
      const beforeXd = xdU != null && xdU >= 0;
      const xdText = beforeXd
        ? `💰 ก่อนวัน XD (${fmtDateTh(f.exDivDate)}, อีก ${xdU} วัน) · ซื้อตอนนี้ได้ปันผล`
        : `💰 ขึ้น XD ไปแล้ว (${fmtDateTh(f.exDivDate)}) · สถิติราคามักย่อลง ~เท่าปันผล`;
      body.push(txt(xdText, { size: 'xxs', color: beforeXd ? THEME.up : THEME.down, wrap: true }));
    }
  }

  // ข่าว
  if (ai.news && ai.news.length > 0) {
    body.push({ type: 'separator', margin: 'md', color: '#EEEEEE' });
    body.push(txt('ข่าวล่าสุด', { size: 'xs', color: '#5F5E5A', margin: 'md' }));
    ai.news.slice(0, 3).forEach((n, i) => {
      const d = news[i]?.time ? ` · ${thaiDateShort(news[i].time)}` : '';
      body.push({
        type: 'box',
        layout: 'horizontal',
        spacing: 'sm',
        contents: [
          txt('●', { size: 'xs', color: dotColor(n.sentiment), flex: 0 }),
          txt(`${n.th}${d}`, { size: 'xs', color: '#444441', wrap: true, flex: 1 }),
        ],
      });
    });
  }

  // สรุป
  body.push({ type: 'separator', margin: 'md', color: '#EEEEEE' });
  body.push(txt(`💡 ${ai.summary}`, { size: 'xs', color: '#5F5E5A', wrap: true, margin: 'md' }));

  // ===== footer (ปุ่มติดตาม + โควตา) =====
  const q = opts.quota;

  // ปุ่มติดตาม/ยกเลิกติดตาม ตามสถานะปัจจุบัน
  const followBtn = opts.following
    ? {
        type: 'button',
        style: 'secondary',
        height: 'sm',
        action: { type: 'message', label: 'ยกเลิกติดตาม', text: `เลิกติดตาม ${quote.symbol}` },
      }
    : {
        type: 'button',
        style: 'primary',
        height: 'sm',
        color: THEME.primary,
        action: { type: 'message', label: 'ติดตามหุ้นนี้', text: `ติดตาม ${quote.symbol}` },
      };

  const footerContents = [followBtn];
  if (q && q.remaining != null) {
    footerContents.push(
      txt(`📩 ข้อความฟรีเหลือ ${q.remaining}/${q.value} ต่อเดือน`, {
        size: 'xxs',
        color: '#888780',
        align: 'center',
      })
    );
  }

  const footer = {
    type: 'box',
    layout: 'vertical',
    spacing: 'sm',
    paddingAll: '12px',
    contents: footerContents,
  };

  const bubble = { type: 'bubble', size: 'mega', header, body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: body }, footer };
  if (result.chartUrl) {
    bubble.hero = {
      type: 'image',
      url: result.chartUrl,
      size: 'full',
      aspectRatio: '20:11',
      aspectMode: 'fit',
      backgroundColor: '#FFFFFF',
    };
  }

  const alt = `${quote.symbol} ${money(quote.price, 2)} (${pct(quote.changePercent)}) · ${ai.view}`;
  return flexMessage(alt, bubble);
}

export function notFoundMessage(symbol) {
  return textMessage(
    `❓ ไม่พบหุ้น "${symbol}"\nลองพิมพ์เป็นตัวย่อหุ้นเมกา เช่น AAPL, TSLA, NVDA\n(พิมพ์ "ช่วยเหลือ" เพื่อดูวิธีใช้)`
  );
}

// ===== ตัวช่วยการ์ดเมนู =====
function menuHeader(title, subtitle) {
  return {
    type: 'box',
    layout: 'vertical',
    backgroundColor: '#1F2937',
    paddingAll: '16px',
    spacing: 'none',
    contents: [
      txt(title, { weight: 'bold', size: 'lg', color: '#FFFFFF' }),
      subtitle ? txt(subtitle, { size: 'xs', color: '#C7CDD6' }) : null,
    ].filter(Boolean),
  };
}
function cmdRow(cmd, desc) {
  return {
    type: 'box',
    layout: 'vertical',
    backgroundColor: THEME.chipBg,
    cornerRadius: '8px',
    paddingAll: '10px',
    spacing: 'none',
    margin: 'sm',
    contents: [
      txt(cmd, { size: 'sm', weight: 'bold', color: THEME.textDark, wrap: true }),
      txt(desc, { size: 'xs', color: THEME.textMuted, wrap: true }),
    ],
  };
}
function menuBubble(title, subtitle, bodyContents, footerContents, alt) {
  const bubble = {
    type: 'bubble',
    size: 'mega',
    header: menuHeader(title, subtitle),
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: bodyContents },
  };
  if (footerContents) bubble.footer = { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '12px', contents: footerContents };
  return flexMessage(alt, bubble);
}
function menuButton(label, text) {
  return { type: 'button', style: 'primary', height: 'sm', color: '#1F2937', action: { type: 'message', label, text } };
}

// การ์ดช่วยเหลือ/เมนู
export function helpMessage() {
  const body = [
    txt('พิมพ์ชื่อหุ้นหรือชื่อบริษัท เพื่อดูบทวิเคราะห์ + กราฟ + แนวโน้ม', { size: 'xs', color: '#6B7280', wrap: true }),
    { type: 'separator', margin: 'md', color: '#EEEEEE' },
    cmdRow('TSLA  /  nvidia  /  google', 'ดูบทวิเคราะห์ (พิมพ์ตัวย่อหรือชื่อบริษัท)'),
    cmdRow('ตลาด  /  ข่าว', 'ภาพรวมตลาด + ข่าวเศรษฐกิจ (FED/ทอง/น้ำมัน)'),
    cmdRow('ติดตาม TSLA', 'เพิ่มเข้ารายการ + เปิดแจ้งเตือน'),
    cmdRow('เลิกติดตาม TSLA', 'เอาออกจากรายการ'),
    cmdRow('รายการ', 'ดูหุ้นที่ติดตามทั้งหมด'),
    cmdRow('เตือน TSLA < 200', 'ตั้งเตือนเมื่อราคาถึงเป้า'),
    cmdRow('ปิดเตือนกลางคืน', 'งดแจ้งเตือน 23:00–07:00 น.'),
    { type: 'separator', margin: 'md', color: '#EEEEEE' },
    txt('หุ้นที่ติดตามจะถูกเตือนเมื่อ ราคาร่วงแรง / แรงเทขาย / มีข่าว / สัญญาณกลับตัว / ถึงราคาเป้า และมีสรุปรวมทุกวันตอน 20:00 น.', {
      size: 'xxs',
      color: '#888780',
      wrap: true,
      margin: 'md',
    }),
  ];
  const footer = [
    menuButton('ดูหุ้นที่ติดตาม', 'รายการ'),
    txt(DISCLAIMER, { size: 'xxs', color: '#888780', wrap: true, align: 'center' }),
  ];
  return menuBubble('บอทหุ้นเมกา', 'ผู้ช่วยวิเคราะห์หุ้นอเมริกา', body, footer, 'วิธีใช้บอทหุ้น');
}

// การ์ดต้อนรับ (ตอนมีคนเพิ่มบอทเป็นเพื่อน) - แก้ข้อความในนี้ได้เลย แล้ว deploy ใหม่
export function welcomeMessage() {
  const body = [
    txt('พิมพ์ชื่อหุ้นหรือชื่อบริษัทมาได้เลย เช่น', { size: 'sm', color: '#374151', wrap: true }),
    txt('TSLA · nvidia · google · facebook', { size: 'sm', weight: 'bold', color: '#1F2937', wrap: true, margin: 'sm' }),
    { type: 'separator', margin: 'md', color: '#EEEEEE' },
    txt('จะได้ ราคาปัจจุบัน · มุมมอง · แนวโน้ม · โซนราคา · ข่าวสรุปไทย พร้อมกราฟ', { size: 'xs', color: '#6B7280', wrap: true, margin: 'md' }),
    txt('อยากให้เตือนเวลาหุ้นร่วง/มีข่าว? พิมพ์  ติดตาม TSLA', { size: 'xs', color: '#6B7280', wrap: true, margin: 'md' }),
  ];
  const footer = [
    menuButton('วิธีใช้ทั้งหมด', 'ช่วยเหลือ'),
    txt(DISCLAIMER, { size: 'xxs', color: '#888780', wrap: true, align: 'center' }),
  ];
  return menuBubble('ยินดีต้อนรับ', 'บอทวิเคราะห์หุ้นเมกา', body, footer, 'ยินดีต้อนรับสู่บอทหุ้นเมกา');
}

// การ์ดรายการหุ้นที่ติดตาม (แตะที่หุ้นเพื่อดูบทวิเคราะห์)
// items: [{ symbol, price, changePercent }]
export function watchlistCard(items) {
  if (!items || items.length === 0) {
    const body = [
      txt('ยังไม่มีหุ้นในรายการติดตาม', { size: 'sm', color: '#374151', wrap: true }),
      txt('พิมพ์  ติดตาม TSLA  เพื่อเพิ่มหุ้นตัวแรก', { size: 'xs', color: '#6B7280', wrap: true, margin: 'sm' }),
    ];
    return menuBubble('หุ้นที่ติดตาม', '0 ตัว', body, null, 'รายการหุ้นที่ติดตาม');
  }
  const body = [];
  items.slice(0, 15).forEach((it, i) => {
    if (i > 0) body.push({ type: 'separator', color: THEME.hair, margin: 'md' });
    const up = (it.changePercent ?? 0) >= 0;
    body.push({
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      margin: i > 0 ? 'md' : 'none',
      contents: [
        {
          type: 'box',
          layout: 'baseline',
          spacing: 'sm',
          contents: [
            txt(it.symbol, { size: 'md', weight: 'bold', color: THEME.textDark, flex: 3 }),
            txt(it.price != null ? money(it.price, 2) : '-', { size: 'sm', color: '#374151', align: 'end', flex: 3 }),
            txt(it.changePercent != null ? pct(it.changePercent) : '', {
              size: 'xs',
              color: up ? THEME.up : THEME.down,
              align: 'end',
              flex: 2,
            }),
          ],
        },
        {
          type: 'box',
          layout: 'horizontal',
          spacing: 'sm',
          contents: [
            { type: 'button', style: 'secondary', height: 'sm', action: { type: 'message', label: 'ดูวิเคราะห์', text: it.symbol } },
            { type: 'button', style: 'secondary', height: 'sm', action: { type: 'message', label: 'ลบออก', text: `เลิกติดตาม ${it.symbol}` } },
          ],
        },
      ],
    });
  });
  const footer = [
    txt('กด "ดูวิเคราะห์" เพื่อดูรายละเอียด · "ลบออก" เพื่อเลิกติดตาม', {
      size: 'xxs',
      color: '#888780',
      align: 'center',
      wrap: true,
    }),
  ];
  return menuBubble('หุ้นที่ติดตาม', `${items.length} ตัว`, body, footer, 'รายการหุ้นที่ติดตาม');
}

// ปุ่มเลือกหมวดข่าว (ส่ง "ข่าว <หมวด>")
function categoryButtons() {
  const btn = (label) => ({
    type: 'button',
    style: 'secondary',
    height: 'sm',
    action: { type: 'message', label, text: `ข่าว ${label}` },
  });
  return [
    { type: 'box', layout: 'horizontal', spacing: 'xs', contents: [btn('FED'), btn('เงินเฟ้อ'), btn('เทค')] },
    { type: 'box', layout: 'horizontal', spacing: 'xs', contents: [btn('น้ำมัน'), btn('ทอง'), btn('คริปโต')] },
    { type: 'box', layout: 'horizontal', spacing: 'xs', contents: [btn('สงคราม')] },
  ];
}

function moodBox(ai, prefix) {
  const moodColor = ai.mood === 'เชิงบวก' ? THEME.up : ai.mood === 'เชิงลบ' ? THEME.down : '#5F5E5A';
  const moodBg = ai.mood === 'เชิงบวก' ? '#EAF3DE' : ai.mood === 'เชิงลบ' ? '#FCEBEB' : THEME.chipBg;
  return {
    type: 'box',
    layout: 'vertical',
    backgroundColor: moodBg,
    cornerRadius: '8px',
    paddingAll: '12px',
    spacing: 'sm',
    contents: [
      txt(`${prefix}: ${ai.mood}`, { size: 'sm', weight: 'bold', color: moodColor }),
      txt(ai.text, { size: 'xs', color: '#374151', wrap: true }),
    ],
  };
}

// การ์ดภาพรวมตลาด (ดัชนี + ทอง + น้ำมัน + ค่าเงิน + ข่าวเศรษฐกิจ)
export function marketCard(overview, ai, news) {
  const body = [];
  if (ai) body.push(moodBox(ai, 'ภาพรวม'));
  body.push({ type: 'separator', margin: 'md', color: THEME.hair });
  body.push(txt('ดัชนี & สินทรัพย์สำคัญ', { size: 'xs', color: THEME.textMuted, margin: 'md' }));
  overview.forEach((it) => {
    const up = (it.changePercent ?? 0) >= 0;
    body.push({
      type: 'box',
      layout: 'baseline',
      spacing: 'sm',
      margin: 'sm',
      contents: [
        txt(it.key, { size: 'sm', color: THEME.textDark, flex: 5 }),
        txt(marketVal(it.fmt, it.price), { size: 'sm', color: '#374151', align: 'end', flex: 4 }),
        txt(it.changePercent != null ? pct(it.changePercent) : '', {
          size: 'xs',
          color: up ? THEME.up : THEME.down,
          align: 'end',
          flex: 3,
        }),
      ],
    });
  });
  if (news && news.length) {
    body.push({ type: 'separator', margin: 'md', color: THEME.hair });
    body.push(txt('ข่าวเศรษฐกิจล่าสุด', { size: 'xs', color: THEME.textMuted, margin: 'md' }));
    news.slice(0, 3).forEach((n) => {
      const d = n.time ? ` · ${thaiDateShort(n.time)}` : '';
      body.push(txt(`• ${n.title}${d}`, { size: 'xxs', color: '#6B7280', wrap: true, margin: 'sm' }));
    });
  }
  const footer = [txt('ดูข่าวเฉพาะหมวด', { size: 'xxs', color: THEME.textMuted }), ...categoryButtons()];
  return menuBubble('ภาพรวมตลาดสหรัฐ', `ณ ${thaiNowLabel()}`, body, footer, `ภาพรวมตลาด ${ai?.mood || ''}`);
}

// การ์ดข่าวเฉพาะหมวด (FED, ทอง, น้ำมัน ฯลฯ)
export function newsTopicCard(label, ai, news) {
  const body = [];
  if (ai) body.push(moodBox(ai, 'สรุป'));
  if (news && news.length) {
    body.push({ type: 'separator', margin: 'md', color: THEME.hair });
    body.push(txt('ข่าวล่าสุด', { size: 'xs', color: THEME.textMuted, margin: 'md' }));
    news.slice(0, 5).forEach((n) => {
      const d = n.time ? ` · ${thaiDateShort(n.time)}` : '';
      body.push(txt(`• ${n.title}${d}`, { size: 'xxs', color: '#6B7280', wrap: true, margin: 'sm' }));
    });
  } else {
    body.push(txt('ยังไม่พบข่าวในหมวดนี้', { size: 'sm', color: '#6B7280' }));
  }
  const footer = [txt('ดูหมวดอื่น', { size: 'xxs', color: THEME.textMuted }), ...categoryButtons()];
  return menuBubble(`ข่าว ${label}`, `ณ ${thaiNowLabel()}`, body, footer, `ข่าว ${label}`);
}
