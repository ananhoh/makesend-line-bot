'use strict';

require('dotenv').config({ override: true });

const express = require('express');
const line    = require('@line/bot-sdk');
const { handleEvent } = require('./flow');
const { getWaybill }  = require('./waybill');

const lineConfig = {
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
  channelSecret:      process.env.LINE_CHANNEL_SECRET,
};

const client = new line.messagingApi.MessagingApiClient({
  channelAccessToken: lineConfig.channelAccessToken,
});

// Blob client for fetching image/file content
const blobClient = new line.messagingApi.MessagingApiBlobClient({
  channelAccessToken: lineConfig.channelAccessToken,
});

const app = express();

// ─── LINE Webhook ─────────────────────────────────────────────────────────────
app.post('/webhook', line.middleware(lineConfig), (req, res) => {
  Promise.all(req.body.events.map(ev => handleEvent(ev, client, blobClient)))
    .then(() => res.json({ status: 'ok' }))
    .catch(err => { console.error('[webhook]', err); res.status(500).end(); });
});

// ─── Waybill A6 HTML page ─────────────────────────────────────────────────────
app.get('/waybill/:key', (req, res) => {
  const html = getWaybill(req.params.key);
  if (!html) return res.status(404).send('Waybill not found');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// ─── Health ───────────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ MAKESEND LINE Bot running on port ${PORT}`);
  console.log(`   Webhook : http://localhost:${PORT}/webhook`);
  console.log(`   Waybill : http://localhost:${PORT}/waybill/:key`);
});
