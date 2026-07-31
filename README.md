# LINE Stock Bot

A LINE chatbot for US stock analysis. Send a ticker or company name to get the current price, short-term trend, price zones, news, and a chart. It also manages a watchlist with automatic alerts and reports a market overview.

## Features

- Stock analysis with live price, short-term trend, price zones, and a chart with moving average and support/resistance lines
- Company name lookup, so "nvidia" or "google" works as well as the ticker
- Thai news summaries with sentiment (positive, negative, neutral)
- Watchlist with automatic alerts for price drops, unusual volume, news, technical reversals, and target prices
- Daily watchlist summary at 20:00 Thailand time
- Market overview covering major indices, gold, oil, bonds, crypto, the dollar index, and VIX, with an AI summary

## Tech Stack

- Vercel Functions (Node.js)
- Yahoo Finance for prices and history, Google News RSS for news
- Google Gemini for Thai summaries
- QuickChart for charts
- Upstash Redis for watchlist and portfolio storage
- cron-job.org for scheduled alert checks

## Setup

1. Copy `.env.example` to `.env` and fill in your keys:
   - LINE Messaging API channel access token and secret
   - Google Gemini API key
   - Upstash Redis credentials (added automatically by the Vercel integration)
   - A `CRON_SECRET` of your choice
2. Deploy to Vercel with `vercel --prod`
3. Set the LINE webhook URL to `https://<your-app>.vercel.app/api/webhook`
4. Create a cron-job.org job that calls `https://<your-app>.vercel.app/api/cron?key=<CRON_SECRET>` every 10 minutes

## Commands

| Message | Action |
|---------|--------|
| `TSLA` or `nvidia` | Full analysis with chart |
| `ตลาด` or `news` | Market overview and economic news |
| `ติดตาม TSLA` | Add to watchlist |
| `เลิกติดตาม TSLA` | Remove from watchlist |
| `รายการ` | Show watchlist |
| `เตือน TSLA < 200` | Set a price alert |
| `ช่วยเหลือ` | Help |

## Disclaimer

This bot provides information for reference only. It is not financial advice.

## Local Test

```bash
node --env-file=.env scripts/try.js AAPL
```
