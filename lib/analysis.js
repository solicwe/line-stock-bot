// ประกอบบทวิเคราะห์: ดึงข้อมูล + คำนวณ + ให้ Gemini สรุปเป็นไทย
import { getStock, getNews, getPrePost, getFundamentals } from './stock.js';
import { computeIndicators, computeOutlook } from './indicators.js';
import { generateJson } from './gemini.js';
import { buildChartUrl } from './chart.js';

export async function analyze(symbol, timeframe = '3mo') {
  const [stock, news, prePost, fundamentals] = await Promise.all([
    getStock(symbol),
    getNews(symbol, 5),
    getPrePost(symbol),
    getFundamentals(symbol),
  ]);
  if (!stock) return { error: 'notfound' };

  const { quote, history } = stock;
  const indicators = computeIndicators(quote, history);
  const outlook = computeOutlook(quote, history);
  const [ai, chartUrl] = await Promise.all([
    aiSummarize(quote, indicators, outlook, news, fundamentals),
    buildChartUrl(quote, history, timeframe, outlook),
  ]);

  return { quote, indicators, outlook, news, ai, chartUrl, timeframe, prePost, fundamentals };
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const d = Math.round((new Date(dateStr).getTime() - Date.now()) / 864e5);
  return isNaN(d) ? null : d;
}

async function aiSummarize(quote, ind, outlook, news, fundamentals) {
  const newsLines =
    news.length > 0
      ? news.map((n, i) => `${i + 1}. ${n.title}`).join('\n')
      : '(ไม่มีข่าวล่าสุด)';

  const eDays = daysUntil(fundamentals?.earningsDate);
  const fundText = fundamentals
    ? `\nข้อมูลพื้นฐาน:\n` +
      `- P/E: ${fundamentals.pe != null ? fundamentals.pe.toFixed(1) : 'ไม่มีข้อมูล'}\n` +
      `- อัตรากำไรสุทธิ: ${fundamentals.netMargin != null ? fundamentals.netMargin.toFixed(1) + '%' : 'ไม่มีข้อมูล'}\n` +
      `- เงินปันผล: ${fundamentals.dividendYield != null ? fundamentals.dividendYield.toFixed(2) + '%' : 'ไม่จ่าย'}\n` +
      `- วันประกาศงบถัดไป: ${fundamentals.earningsDate || 'ไม่มีข้อมูล'}${eDays != null ? ` (อีก ${eDays} วัน)` : ''}\n`
    : '';

  const prompt = `คุณเป็นนักวิเคราะห์หุ้น ช่วยสรุปข้อมูลหุ้นต่อไปนี้เป็นภาษาไทยแบบเข้าใจง่ายสำหรับนักลงทุนมือใหม่

หุ้น: ${quote.name} (${quote.symbol})
ราคาปัจจุบัน: ${fmt(quote.price)} ${quote.currency} (${fmt(quote.changePercent)}% วันนี้)
RSI: ${ind.rsi != null ? ind.rsi.toFixed(0) : 'ไม่มีข้อมูล'}
ราคาเทียบเส้นค่าเฉลี่ย 50 วัน: ${ind.aboveMa50 == null ? 'ไม่มีข้อมูล' : ind.aboveMa50 ? 'อยู่เหนือเส้น (แนวโน้มบวก)' : 'อยู่ใต้เส้น (แนวโน้มอ่อน)'}
แนวรับ~แนวต้านล่าสุด: ${fmt(ind.support)} ถึง ${fmt(ind.resistance)}
ปริมาณซื้อขายเทียบค่าเฉลี่ย: ${ind.volumeRatio != null ? ind.volumeRatio.toFixed(1) + ' เท่า' : 'ไม่มีข้อมูล'}

แนวโน้มระยะสั้น (คำนวณจากข้อมูลจริง): เอนไปทาง "${outlook.direction}"
- ถ้าลงต่อ แนวรับที่ต้องจับตา: ${fmt(outlook.nearSupport)} (ถัดไป ${fmt(outlook.farSupport)})
- ถ้าขึ้น แนวต้านที่ต้องจับตา: ${fmt(outlook.nearResistance)} (ถัดไป ${fmt(outlook.farResistance)})
- กรอบราคาที่เป็นไปได้ใน ~2 สัปดาห์ (จากความผันผวนจริง): ${fmt(outlook.projLow)} ถึง ${fmt(outlook.projHigh)}
${fundText}
ข่าวล่าสุด (หัวข้อภาษาอังกฤษ):
${newsLines}

ในสรุป ให้พิจารณาข้อมูลพื้นฐานด้วย (เช่น P/E สูง=แพง, ถ้าใกล้วันประกาศงบ (ไม่เกิน 7 วัน) ให้เตือนว่าอาจผันผวนแรง)

ตอบกลับเป็น JSON เท่านั้น ตามรูปแบบนี้:
{
 "view": "น่าสนใจ" หรือ "เป็นกลาง" หรือ "ระวัง",
 "confidence": "สูง" หรือ "ปานกลาง" หรือ "ต่ำ",
 "news": [ {"th": "สรุปข่าวเป็นไทยสั้นๆ ไม่เกิน 12 คำ", "sentiment": "บวก" หรือ "ลบ" หรือ "กลาง"} ],
 "summary": "สรุปสั้นมาก 1-2 ประโยค (ไม่เกิน 200 ตัวอักษร) บอกภาพรวม+เหตุผลหลัก เชื่อมโยงแนวโน้ม/ข่าว ใช้ภาษาความน่าจะเป็น ไม่ฟันธง"
}

กติกา: "news" สูงสุด 3 ข่าว (ไม่มีข่าวให้เป็น []) ; เขียนให้กระชับ ; ห้ามแนะนำซื้อ/ขายหรือการันตีราคา ให้เป็นการวิเคราะห์ความน่าจะเป็นเท่านั้น`;

  const json = await generateJson(prompt, ANALYSIS_SCHEMA);
  if (json && json.view && json.summary) return json;
  return null; // ให้ format ทำ fallback เอง
}

// บังคับให้ Gemini ตอบตรงรูปแบบนี้เท่านั้น
const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    view: { type: 'string', enum: ['น่าสนใจ', 'เป็นกลาง', 'ระวัง'] },
    confidence: { type: 'string', enum: ['สูง', 'ปานกลาง', 'ต่ำ'] },
    news: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          th: { type: 'string' },
          sentiment: { type: 'string', enum: ['บวก', 'ลบ', 'กลาง'] },
        },
        required: ['th', 'sentiment'],
      },
    },
    summary: { type: 'string' },
  },
  required: ['view', 'confidence', 'news', 'summary'],
};

function fmt(n) {
  if (n == null) return '-';
  return (Math.round(n * 100) / 100).toString();
}
