// สร้างรูปกราฟผ่าน QuickChart.io - มีเส้นราคา + เส้นค่าเฉลี่ย + แนวรับ/แนวต้าน
function round2(n) {
  return Math.round(n * 100) / 100;
}
function shortDate(d) {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getDate()}/${dt.getMonth() + 1}`;
}

// ช่วงเวลา → จำนวนวันที่แสดง + คาบเส้นค่าเฉลี่ย + ป้าย
export const TIMEFRAMES = {
  '1mo': { days: 22, label: '1 เดือน', ma: 20 },
  '3mo': { days: 66, label: '3 เดือน', ma: 50 },
  '6mo': { days: 132, label: '6 เดือน', ma: 50 },
  '1y': { days: 252, label: '1 ปี', ma: 50 },
};

// เส้นค่าเฉลี่ยเคลื่อนที่ (คืน array เท่ากับ closes, ช่วงต้นที่ข้อมูลไม่พอเป็น null)
function rollingMA(closes, period) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= period) sum -= closes[i - period];
    out.push(i >= period - 1 ? round2(sum / period) : null);
  }
  return out;
}

export async function buildChartUrl(quote, history, timeframe = '3mo', outlook = null) {
  if (!history || history.length < 2) return null;
  const tf = TIMEFRAMES[timeframe] || TIMEFRAMES['3mo'];

  const closes = history.map((h) => h.close);
  const maFull = rollingMA(closes, tf.ma);

  const start = Math.max(0, history.length - tf.days);
  const view = history.slice(start);
  const labels = view.map((h) => shortDate(h.date));
  const price = view.map((h) => round2(h.close));
  const ma = maFull.slice(start);

  const up = (quote.changePercent ?? 0) >= 0;
  const priceColor = up ? '#16A34A' : '#DC2626';
  const fillColor = up ? 'rgba(22,163,74,0.06)' : 'rgba(220,38,38,0.06)';
  const fmtUsd = (n) => '$' + Math.round(n).toLocaleString('en-US');

  const datasets = [
    {
      label: 'ราคา',
      data: price,
      borderColor: priceColor,
      backgroundColor: fillColor,
      borderWidth: 2.5,
      pointRadius: 0,
      fill: true,
      tension: 0.25,
    },
    {
      label: `เส้นเฉลี่ย ${tf.ma} วัน`,
      data: ma,
      borderColor: '#F59E0B',
      borderWidth: 2.5,
      pointRadius: 0,
      fill: false,
      borderDash: [7, 4],
      spanGaps: true,
    },
  ];

  // เส้นแนวรับ/แนวต้าน - หนา ชัด พร้อมบอกราคาใน legend
  const level = (label, value, color) => ({
    label: `${label} ${fmtUsd(value)}`,
    data: new Array(view.length).fill(round2(value)),
    borderColor: color,
    borderWidth: 2.5,
    pointRadius: 0,
    fill: false,
    borderDash: [10, 6],
  });
  if (outlook?.nearResistance != null)
    datasets.push(level('ราคาน่าขาย', outlook.nearResistance, '#DC2626'));
  if (outlook?.nearSupport != null)
    datasets.push(level('ราคาน่าซื้อ', outlook.nearSupport, '#16A34A'));

  const config = {
    type: 'line',
    data: { labels, datasets },
    options: {
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: { boxWidth: 24, usePointStyle: false, font: { size: 13 }, padding: 10 },
        },
        title: { display: true, text: `${quote.symbol} · ${tf.label}`, font: { size: 16 } },
      },
      scales: {
        x: { ticks: { maxTicksLimit: 7, font: { size: 11 } }, grid: { display: false } },
        y: { position: 'right', ticks: { font: { size: 11 } }, grid: { color: 'rgba(0,0,0,0.05)' } },
      },
    },
  };

  try {
    const res = await fetch('https://quickchart.io/chart/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chart: config, backgroundColor: 'white', width: 640, height: 360, format: 'png' }),
    });
    if (res.ok) {
      const j = await res.json();
      if (j?.url) return j.url;
    }
  } catch (e) {
    console.error('chart error', e?.message);
  }
  return `https://quickchart.io/chart?bkg=white&w=640&h=360&c=${encodeURIComponent(JSON.stringify(config))}`;
}
