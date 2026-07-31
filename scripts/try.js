// ทดสอบวิเคราะห์หุ้นในเครื่องตัวเอง (ไม่ต้องต่อ LINE/Redis)
// วิธีรัน:  node --env-file=.env scripts/try.js AAPL
import { analyze } from '../lib/analysis.js';
import { formatAnalysis } from '../lib/format.js';

const symbol = (process.argv[2] || 'AAPL').toUpperCase();
console.log(`\nกำลังวิเคราะห์ ${symbol} ...`);

const result = await analyze(symbol);
if (result.error) {
  console.log(`❌ ไม่พบหุ้น ${symbol}`);
  process.exit(1);
}

for (const m of formatAnalysis(result)) {
  if (m.type === 'text') console.log('\n' + m.text);
  else console.log('\n[รูปกราฟ] ' + m.originalContentUrl);
}
