// ประตูให้ cron-job.org เรียกทุก 10 นาที เพื่อเช็คและส่งการแจ้งเตือน
import { runAlerts } from '../lib/alerts.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  const provided = req.query?.key || req.headers['x-cron-key'];
  if (secret && provided !== secret) {
    res.status(401).send('unauthorized');
    return;
  }

  try {
    const result = await runAlerts();
    res.status(200).json({ ok: true, ...result });
  } catch (e) {
    console.error('cron error', e?.message);
    res.status(500).json({ ok: false, error: e?.message });
  }
}
