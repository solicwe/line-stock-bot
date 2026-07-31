// ฟังก์ชันคำนวณล้วนๆ (pure) - ทดสอบแยกได้ง่าย

// เส้นค่าเฉลี่ยเคลื่อนที่
export function sma(values, period) {
  if (!values || values.length < period) return null;
  const slice = values.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / period;
}

// RSI 14 วัน (แบบง่าย ใช้ค่าเฉลี่ยตรงๆ)
export function rsi(closes, period = 14) {
  if (!closes || closes.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

// แนวรับ (ต่ำสุด) และแนวต้าน (สูงสุด) ในช่วงย้อนหลัง
export function supportResistance(history, lookback = 60) {
  const recent = (history || []).slice(-lookback);
  if (recent.length === 0) return { support: null, resistance: null };
  const closes = recent.map((h) => h.close);
  return {
    support: Math.min(...closes),
    resistance: Math.max(...closes),
  };
}

// ประเมินแนวโน้มระยะสั้น + กรอบราคาที่น่าจะเป็น (จากข้อมูลจริงล้วนๆ)
export function computeOutlook(quote, history) {
  const closes = (history || []).map((h) => h.close);
  const price = quote.price;
  const ma20 = sma(closes, 20);
  const ma50 = sma(closes, 50);
  const r = rsi(closes);

  // ให้คะแนนทิศทางจากหลายสัญญาณ (เส้นค่าเฉลี่ย + โมเมนตัม)
  let score = 0;
  if (ma20 != null) score += price > ma20 ? 1 : -1;
  if (ma50 != null) score += price > ma50 ? 1 : -1;
  if (ma20 != null && ma50 != null) score += ma20 > ma50 ? 1 : -1;
  if (r != null) score += r > 55 ? 1 : r < 45 ? -1 : 0;
  const direction = score >= 2 ? 'ขึ้น' : score <= -2 ? 'ลง' : 'ออกข้าง';

  // ระดับราคาที่ต้องจับตา (ใกล้ = 10 วัน, ไกล = 60 วัน)
  const recent10 = closes.slice(-10);
  const recent60 = closes.slice(-60);
  const nearSupport = recent10.length ? Math.min(...recent10) : null;
  const nearResistance = recent10.length ? Math.max(...recent10) : null;
  const farSupport = recent60.length ? Math.min(...recent60) : null;
  const farResistance = recent60.length ? Math.max(...recent60) : null;

  // ความผันผวนรายวันจริง (20 วัน) → กรอบราคาที่เป็นไปได้ใน ~10 วันทำการ (~2 สัปดาห์)
  const rets = [];
  for (let i = Math.max(1, closes.length - 20); i < closes.length; i++) {
    rets.push((closes[i] - closes[i - 1]) / closes[i - 1]);
  }
  const n = rets.length || 1;
  const mean = rets.reduce((a, b) => a + b, 0) / n;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const dailyStd = Math.sqrt(variance);
  const moveFrac = dailyStd * Math.sqrt(10); // สัดส่วนการแกว่งคาดหวัง ~2 สัปดาห์

  return {
    direction,
    score,
    nearSupport,
    nearResistance,
    farSupport,
    farResistance,
    expectedMovePct: moveFrac * 100,
    projLow: price * (1 - moveFrac),
    projHigh: price * (1 + moveFrac),
  };
}

// รวมตัวชี้วัดทั้งหมดจาก quote + history ให้เป็นก้อนเดียว
export function computeIndicators(quote, history) {
  const closes = (history || []).map((h) => h.close);
  const { support, resistance } = supportResistance(history, 60);
  const ma50 = sma(closes, 50);
  const prevClose = closes.length >= 2 ? closes[closes.length - 2] : null;
  return {
    rsi: rsi(closes),
    ma20: sma(closes, 20),
    ma50,
    prevClose,
    support,
    resistance,
    volumeRatio: quote.avgVolume ? quote.volume / quote.avgVolume : null,
    // ราคาอยู่เหนือ/ใต้เส้นค่าเฉลี่ย 50 วันหรือไม่
    aboveMa50: ma50 != null ? quote.price >= ma50 : null,
    prevAboveMa50: ma50 != null && prevClose != null ? prevClose >= ma50 : null,
  };
}
