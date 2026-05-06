'use strict';

// MAKESEND Express — real rates as of 2026-05-06
// Source: https://www.makesend.asia/en/delivery-price/
// Pricing depends on destination zone × size × service.

const PRICES = {
  envelope: {
    bangkok:         { ambient:  60, cool: null },
    greater_bangkok: { ambient:  80, cool: null },
  },
  S60: {
    bangkok:         { ambient:  80, cool: 120 },
    greater_bangkok: { ambient: 100, cool: 140 },
  },
  S80: {
    bangkok:         { ambient: 100, cool: 140 },
    greater_bangkok: { ambient: 120, cool: 160 },
  },
  S100: {
    bangkok:         { ambient: 120, cool: 170 },
    greater_bangkok: { ambient: 140, cool: 190 },
  },
  S120: {
    bangkok:         { ambient: 150, cool: 190 },
    greater_bangkok: { ambient: 170, cool: 210 },
  },
  S140: {
    bangkok:         { ambient: 170, cool: null },
    greater_bangkok: { ambient: 190, cool: null },
  },
  S160: {
    bangkok:         { ambient: 200, cool: null },
    greater_bangkok: { ambient: 220, cool: null },
  },
  S180: {
    bangkok:         { ambient: 230, cool: null },
    greater_bangkok: { ambient: 250, cool: null },
  },
  S200: {
    bangkok:         { ambient: 260, cool: null },
    greater_bangkok: { ambient: 280, cool: null },
  },
};

const PICKUP_FEE                 = 30;   // free if recipients >= 3
const PICKUP_FEE_ITEM_THRESHOLD  = 3;
const SPECIAL_AREA_SURCHARGE     = 30;   // per recipient
const FRAGILE_SURCHARGE          = 30;   // cake, fragile etc. — includes insurance up to 5,000 THB

const VALID_SIZES    = ['envelope', 'S60', 'S80', 'S100', 'S120', 'S140', 'S160', 'S180', 'S200'];
const VALID_SERVICES = ['ambient', 'cool', 'frozen'];

const SIZE_LABELS = {
  envelope: 'ซองเอกสาร (≤ A3)',
  S60:      'S60 (≤ 60 cm)',
  S80:      'S80 (≤ 80 cm)',
  S100:     'S100 (≤ 100 cm)',
  S120:     'S120 (≤ 120 cm)',
  S140:     'S140 (≤ 140 cm)',
  S160:     'S160 (≤ 160 cm)',
  S180:     'S180 (≤ 180 cm)',
  S200:     'S200 (≤ 200 cm)',
};

const SIZE_HINTS = {
  envelope: 'เอกสารเท่านั้น — ห้ามใส่พัสดุ',
  S60:      'ผลรวม W+L+H ≤ 60 cm',
  S80:      'ผลรวม W+L+H ≤ 80 cm',
  S100:     'ผลรวม W+L+H ≤ 100 cm',
  S120:     'ผลรวม W+L+H ≤ 120 cm',
  S140:     'ผลรวม W+L+H ≤ 140 cm',
  S160:     'ผลรวม W+L+H ≤ 160 cm',
  S180:     'ผลรวม W+L+H ≤ 180 cm',
  S200:     'ผลรวม W+L+H ≤ 200 cm',
};

const SERVICE_LABELS = {
  ambient: 'อุณหภูมิห้อง',
  cool:    'แช่เย็น (0–8°C)',
  frozen:  'แช่แข็ง (-15°C)',
};

const SERVICE_ICONS = {
  ambient: '📦',
  cool:    '❄️',
  frozen:  '🧊',
};

// 6 valid same-day zones
const GREATER_BANGKOK_PROVINCES = [
  'นนทบุรี', 'ปทุมธานี', 'สมุทรปราการ', 'นครปฐม', 'สมุทรสาคร',
];
const BANGKOK_NAMES = ['กรุงเทพ', 'กทม', 'bangkok', 'bkk'];

// 7 special-area districts (+30 THB)
const SPECIAL_AREAS = [
  { district: 'ไทรน้อย',     province: 'นนทบุรี' },
  { district: 'ลาดหลุมแก้ว', province: 'ปทุมธานี' },
  { district: 'หนองเสือ',    province: 'ปทุมธานี' },
  { district: 'บางบ่อ',      province: 'สมุทรปราการ' },
  { district: 'บางเสาธง',    province: 'สมุทรปราการ' },
  { district: 'กระทุ่มแบน',  province: 'สมุทรสาคร' },
  { district: 'เมืองนครปฐม', province: 'นครปฐม' },
];

// ─── Detection helpers ───────────────────────────────────────────────────────

function detectZone(address) {
  const lower = (address || '').toLowerCase();
  for (const p of GREATER_BANGKOK_PROVINCES) {
    if ((address || '').includes(p)) return 'greater_bangkok';
  }
  if (BANGKOK_NAMES.some(n => lower.includes(n))) return 'bangkok';
  return 'out_of_zone';
}

function isSpecialArea(address) {
  const a = address || '';
  return SPECIAL_AREAS.some(s => a.includes(s.district));
}

function priceFor(size, service, zone) {
  const cell = PRICES[size]?.[zone];
  if (!cell) return null;
  return cell[service] ?? null;
}

// ─── Quote builders ──────────────────────────────────────────────────────────

/**
 * Compute price for a single recipient.
 * Returns { available, base, surcharges:[{label,amount}], total, reason? }
 */
function quoteRecipient(recipient) {
  const size    = recipient.size    || 'S100';
  const service = recipient.service || 'ambient';
  const zone    = recipient.zone    || detectZone(recipient.address);
  recipient.zone = zone;

  if (zone === 'out_of_zone') {
    return { available: false, reason: 'นอกพื้นที่ Same-day (ส่งต่างจังหวัด 3-5 วัน — ติดต่อทีมงาน)', base: 0, surcharges: [], total: 0 };
  }
  if (service === 'frozen') {
    return { available: false, reason: 'บริการแช่แข็ง — ติดต่อ 02-026-6848 เพื่อรับใบเสนอราคา', base: 0, surcharges: [], total: 0 };
  }
  const base = priceFor(size, service, zone);
  if (base === null) {
    return { available: false, reason: `ไม่เปิดบริการ ${SERVICE_LABELS[service]} สำหรับขนาด ${SIZE_LABELS[size]} ในโซนนี้`, base: 0, surcharges: [], total: 0 };
  }
  const surcharges = [];
  if (isSpecialArea(recipient.address)) {
    surcharges.push({ label: 'พื้นที่พิเศษ', amount: SPECIAL_AREA_SURCHARGE });
  }
  if (recipient.fragile) {
    surcharges.push({ label: 'เค้ก/เปราะ + ประกัน', amount: FRAGILE_SURCHARGE });
  }
  const surchargeTotal = surcharges.reduce((s, x) => s + x.amount, 0);
  return { available: true, base, surcharges, total: base + surchargeTotal };
}

/**
 * Compute full booking total.
 * Returns { quotes:[…], itemsTotal, pickupFee, total, unavailable:[…] }
 */
function calculateTotal(order) {
  const quotes = (order.recipients || []).map(r => ({ recipient: r, quote: quoteRecipient(r) }));
  const available   = quotes.filter(q => q.quote.available);
  const unavailable = quotes.filter(q => !q.quote.available);
  const itemsTotal  = available.reduce((s, q) => s + q.quote.total, 0);
  const pickupFee   = (order.pickupType === 'pickup' && (order.recipients || []).length < PICKUP_FEE_ITEM_THRESHOLD)
    ? PICKUP_FEE : 0;
  return {
    quotes, itemsTotal, pickupFee,
    total: itemsTotal + pickupFee,
    unavailable,
  };
}

module.exports = {
  PRICES, PICKUP_FEE, PICKUP_FEE_ITEM_THRESHOLD,
  SPECIAL_AREA_SURCHARGE, FRAGILE_SURCHARGE,
  VALID_SIZES, VALID_SERVICES,
  SIZE_LABELS, SIZE_HINTS, SERVICE_LABELS, SERVICE_ICONS,
  GREATER_BANGKOK_PROVINCES, SPECIAL_AREAS,
  detectZone, isSpecialArea,
  priceFor, quoteRecipient, calculateTotal,
};
