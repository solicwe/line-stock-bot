// เรียก Google Gemini เพื่อสรุป/วิเคราะห์เป็นภาษาไทย
// หมายเหตุ: โควตาฟรีต่อโมเดลต่างกันมาก
//  - gemini-2.0-flash / 2.0-flash-lite = 0 (คีย์นี้ใช้ฟรีไม่ได้)
//  - gemini-flash-latest (ชี้ไป 3.6-flash) = แค่ 20 ครั้ง/วัน (น้อยไป)
//  - gemini-flash-lite-latest = โควตาฟรีเยอะกว่ามาก + เร็วกว่า → ใช้ตัวนี้
const MODEL = 'gemini-flash-lite-latest';
const KEY = process.env.GEMINI_API_KEY;

// ขอผลลัพธ์เป็น JSON (คืน object) - ถ้าล้มเหลวคืน null เพื่อให้ตัวเรียกใช้ fallback ได้
// ใส่ schema เพื่อบังคับโครงสร้าง (Gemini การันตี JSON ถูกต้อง + ค่าตรง enum)
export async function generateJson(prompt, schema) {
  if (!KEY) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`;
  try {
    const generationConfig = {
      temperature: 0.4,
      // เผื่อ token ให้สูงพอ เพราะโมเดลรุ่น 2.5 ใช้ token ส่วนหนึ่งไป "คิด" ก่อนตอบ
      // ถ้าตั้งต่ำเกิน คำตอบ JSON จะถูกตัดกลางคัน
      maxOutputTokens: 4096,
      responseMimeType: 'application/json',
    };
    if (schema) generationConfig.responseSchema = schema;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig,
      }),
    });
    if (!res.ok) {
      console.error('Gemini error', res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
    if (!text) {
      console.error(
        'Gemini: ไม่มีข้อความตอบกลับ | finishReason:',
        data?.candidates?.[0]?.finishReason,
        '| promptFeedback:',
        JSON.stringify(data?.promptFeedback)
      );
      return null;
    }
    const parsed = safeParse(text);
    if (!parsed) console.error('Gemini: parse JSON ไม่ได้ | text:', text.slice(0, 200));
    return parsed;
  } catch (e) {
    console.error('Gemini exception', e?.message);
    return null;
  }
}

// สรุปข่าวเป็นไทย + ประเมินอารมณ์ข่าว - คืน { text, sentiment } หรือ null
// sentiment: 'บวก' | 'ลบ' | 'กลาง' (ไม่แน่ใจ = กลาง)
export async function explainNewsThai(title) {
  if (!KEY || !title) return null;
  const schema = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      sentiment: { type: 'string', enum: ['บวก', 'ลบ', 'กลาง'] },
    },
    required: ['summary', 'sentiment'],
  };
  const prompt =
    `ข่าวหุ้นพาดหัวว่า: "${title}"\n\n` +
    `ช่วยสรุปเป็นภาษาไทยสั้นๆ ไม่เกิน 2 ประโยค ว่าข่าวนี้เกี่ยวกับอะไร ใช้ภาษาง่ายๆ คนทั่วไปเข้าใจ ไม่ต้องชี้นำให้ซื้อหรือขายเอง ` +
    `แล้วประเมินว่าข่าวนี้เป็นบวก/ลบ/กลาง ต่อหุ้น ถ้าไม่แน่ใจให้ตอบ "กลาง"\n` +
    `ตอบเป็น JSON: { "summary": "คำสรุปภาษาไทย", "sentiment": "บวก" หรือ "ลบ" หรือ "กลาง" }`;
  const json = await generateJson(prompt, schema);
  if (json && json.summary) {
    return { text: String(json.summary).trim(), sentiment: json.sentiment || 'กลาง' };
  }
  return null;
}

// สรุปภาพรวมตลาด + ผลกระทบต่อสินทรัพย์ประเภทต่างๆ - คืน { mood, text } หรือ null
export async function summarizeMarket(overviewText, newsText) {
  const schema = {
    type: 'object',
    properties: {
      mood: { type: 'string', enum: ['เชิงบวก', 'เชิงลบ', 'ผสมผสาน'] },
      text: { type: 'string' },
    },
    required: ['mood', 'text'],
  };
  const prompt =
    `ภาพรวมตลาดหุ้นสหรัฐและสินทรัพย์สำคัญตอนนี้:\n${overviewText}\n\n` +
    `ข่าวเศรษฐกิจล่าสุด:\n${newsText}\n\n` +
    `ช่วยสรุปเป็นภาษาไทยเข้าใจง่าย 3-4 ประโยค ว่าภาพรวมตลาดตอนนี้เป็นอย่างไร มีปัจจัยอะไร (เช่น FED ดอกเบี้ย เงินเฟ้อ) ` +
    `และส่งผลต่อสินทรัพย์ประเภทไหนบ้าง (เช่น หุ้นเทค หุ้นการเงิน ทองคำ น้ำมัน คริปโต) ใช้ภาษาคนทั่วไปเข้าใจ ไม่ต้องชี้นำซื้อขาย\n` +
    `ตอบเป็น JSON: { "mood": "เชิงบวก" หรือ "เชิงลบ" หรือ "ผสมผสาน", "text": "คำสรุปภาษาไทย" }`;
  const json = await generateJson(prompt, schema);
  if (json && json.text) return { mood: json.mood || 'ผสมผสาน', text: String(json.text).trim() };
  return null;
}

// สรุปข่าวเฉพาะหมวด (เช่น FED, ทอง, คริปโต) — คืน { mood, text } หรือ null
export async function summarizeNewsTopic(topic, newsText) {
  const schema = {
    type: 'object',
    properties: {
      mood: { type: 'string', enum: ['เชิงบวก', 'เชิงลบ', 'ผสมผสาน'] },
      text: { type: 'string' },
    },
    required: ['mood', 'text'],
  };
  const prompt =
    `ข่าวหมวด "${topic}" ล่าสุด:\n${newsText}\n\n` +
    `ช่วยสรุปเป็นภาษาไทยเข้าใจง่าย 2-3 ประโยค ว่าหมวดนี้ตอนนี้มีอะไรน่าสนใจ และส่งผลต่อตลาด/หุ้นอย่างไร ` +
    `ใช้ภาษาคนทั่วไปเข้าใจ ไม่ต้องชี้นำซื้อขาย\n` +
    `ตอบเป็น JSON: { "mood": "เชิงบวก" หรือ "เชิงลบ" หรือ "ผสมผสาน", "text": "คำสรุปภาษาไทย" }`;
  const json = await generateJson(prompt, schema);
  if (json && json.text) return { mood: json.mood || 'ผสมผสาน', text: String(json.text).trim() };
  return null;
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    // เผื่อมี ```json ครอบ
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}
