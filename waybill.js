'use strict';

const { SIZE_LABELS, SERVICE_LABELS, SERVICE_ICONS } = require('./pricing');

// In-memory store for PoC (keyed by orderId_index)
const store = new Map();

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// A6: 100mm × 150mm — rendered as HTML page (Thai fonts via Google Fonts)
function html(order, recipient, index) {
  const wbId    = `${order.orderId}-${String(index + 1).padStart(2, '0')}`;
  const size    = recipient.size    || 'S100';
  const service = recipient.service || 'ambient';
  const sizeLbl = SIZE_LABELS[size] || size;
  const svcIcon = SERVICE_ICONS[service] || '📦';
  const svcLbl  = SERVICE_LABELS[service] || service;
  const fragile = recipient.fragile ? '🍰 FRAGILE' : '';
  return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="UTF-8">
<title>${wbId}</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
/* Mobile: full-width card */
html,body{width:100%;font-family:'Sarabun',sans-serif;font-size:10pt;background:#f0f0f0;color:#000}
.wrap{width:100%;max-width:480px;min-height:auto;display:flex;flex-direction:column;background:#fff;margin:12px auto;border-radius:8px;box-shadow:0 2px 12px rgba(0,0,0,.15);overflow:hidden}
/* Print: exact A6 */
@media print{
  html,body{width:100mm;height:150mm;background:#fff}
  .wrap{width:100mm;height:150mm;max-width:100mm;margin:0;border-radius:0;box-shadow:none}
}
.hd{background:#FF6B35;color:#fff;padding:3mm 4mm;display:flex;align-items:center;justify-content:space-between}
.hd .brand{font-size:15pt;font-weight:700;letter-spacing:1px}
.hd .svc{font-size:7pt;font-weight:700;background:rgba(0,0,0,.2);padding:1px 6px;border-radius:3px}
.oid{background:#f5f5f5;padding:2mm 4mm;display:flex;align-items:center;gap:3mm}
.oid .lbl{font-size:7pt;color:#888}
.oid .val{font-size:12pt;font-weight:700;letter-spacing:1px}
.oid .dt{font-size:7pt;color:#666;margin-left:auto;text-align:right;line-height:1.4}
hr{border:none;border-top:1px solid #e0e0e0;margin:0 4mm}
.sec{padding:2mm 4mm}
.sec .lbl{font-size:6.5pt;color:#999;font-weight:700;text-transform:uppercase;margin-bottom:1mm}
.sec .name{font-size:10pt;font-weight:700}
.sec .phone{font-size:8.5pt;color:#444;margin-top:.5mm}
.sec .addr{font-size:8pt;color:#555;line-height:1.4;margin-top:.5mm}
.to .name{font-size:13pt}
.item{background:#fff8f5;border-top:1px dashed #ffccaa;border-bottom:1px dashed #ffccaa;padding:2mm 4mm}
.item .lbl{font-size:6.5pt;color:#999;font-weight:700;text-transform:uppercase}
.item .val{font-size:9pt;font-weight:600;color:#333;margin-top:.5mm}
.ft{background:#f5f5f5;padding:2mm 4mm;display:flex;justify-content:space-between;align-items:center;margin-top:auto}
.ft .copy{font-size:6pt;color:#bbb}
.ft .cnt{font-size:8pt;font-weight:700;color:#888}
@media print{html,body{width:100mm;height:150mm}}
</style>
</head>
<body>
<div class="wrap">
  <div class="hd">
    <span class="brand">MAKESEND</span>
    <span class="svc">${esc(svcIcon)} ${esc(size)}${fragile ? ' · ' + esc(fragile) : ''}</span>
  </div>
  <div class="oid">
    <span class="lbl">ORDER</span>
    <span class="val">${esc(wbId)}</span>
    <span class="dt">${esc(order.deliveryDate)}<br>${esc(order.timeslot)}</span>
  </div>
  <div class="sec">
    <div class="lbl">FROM · ผู้ส่ง</div>
    <div class="name">${esc(order.sender.name)}</div>
    <div class="phone">${esc(order.sender.phone)}</div>
    <div class="addr">${esc(order.sender.address)}</div>
  </div>
  <hr>
  <div class="sec to">
    <div class="lbl">TO · ผู้รับ</div>
    <div class="name">${esc(recipient.name)}</div>
    <div class="phone">${esc(recipient.phone)}</div>
    <div class="addr">${esc(recipient.address)}</div>
  </div>
  <div class="item">
    <div class="lbl">ITEM · สินค้า</div>
    <div class="val">${esc(recipient.item || '-')}</div>
    <div class="lbl" style="margin-top:1.5mm">SIZE / SERVICE</div>
    <div class="val">${esc(sizeLbl)} · ${esc(svcIcon)} ${esc(svcLbl)}${fragile ? ` · <span style="color:#c0392b">${esc(fragile)}</span>` : ''}</div>
    ${recipient.note ? `<div class="lbl" style="margin-top:1.5mm">📝 NOTE</div><div class="val" style="color:#c0392b">${esc(recipient.note)}</div>` : ''}
  </div>
  <div class="ft">
    <span class="copy">makesend.asia</span>
    <span class="cnt">${index + 1} / ${order.recipients.length}</span>
  </div>
</div>
</body>
</html>`;
}

function storeWaybills(order) {
  const keys = [];
  for (let i = 0; i < order.recipients.length; i++) {
    const key = `${order.orderId}_${i}`;
    store.set(key, html(order, order.recipients[i], i));
    keys.push(key);
  }
  return keys;
}

function getWaybill(key) { return store.get(key) || null; }

module.exports = { storeWaybills, getWaybill };
