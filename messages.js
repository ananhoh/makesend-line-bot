'use strict';

const { BRANCHES } = require('./branches');
const {
  SIZE_LABELS, SERVICE_LABELS, SERVICE_ICONS,
  quoteRecipient, calculateTotal, detectZone,
} = require('./pricing');

// ─── Primitives ───────────────────────────────────────────────────────────────

function text(msg) { return { type: 'text', text: msg }; }

function quickReply(msg, items) {
  return {
    type: 'text', text: msg,
    quickReply: {
      items: items.map(({ label, value }) => ({
        type: 'action',
        action: { type: 'message', label: label.slice(0, 20), text: value ?? label },
      })),
    },
  };
}

function sep() { return { type: 'separator', margin: 'md' }; }

function kv(label, value, valueColor) {
  return {
    type: 'box', layout: 'horizontal',
    contents: [
      { type: 'text', text: label,         size: 'sm', color: '#888888', flex: 2 },
      { type: 'text', text: String(value), size: 'sm', weight: 'bold', color: valueColor || '#333333', flex: 3, align: 'end', wrap: true },
    ],
  };
}

// ─── Time helpers (Bangkok UTC+7) ─────────────────────────────────────────────

function bangkokHour() {
  return new Date(Date.now() + 7 * 3600000).getUTCHours();
}

function dateStr(offsetDays) {
  const d = new Date(Date.now() + 7 * 3600000 + offsetDays * 86400000);
  return [
    String(d.getUTCDate()).padStart(2, '0'),
    String(d.getUTCMonth() + 1).padStart(2, '0'),
    d.getUTCFullYear() + 543,
  ].join('/');
}

// Returns available date options based on current Bangkok time
function getDateOptions() {
  const hour   = bangkokHour();
  const today  = dateStr(0);
  const tmrw   = dateStr(1);
  const options = [];
  if (hour < 10) options.push({ label: `⚡ วันนี้ (${today})`,       value: today });
  options.push(  { label: `📅 พรุ่งนี้ (${tmrw})`,                   value: tmrw  });
  return options;
}

// Returns available time slots for a chosen date
function getSlotOptions(chosenDate) {
  const today = dateStr(0);
  const isToday = chosenDate === today;
  const hour    = bangkokHour();

  // MAKESEND real schedule: pickup 8-10 → deliver 13-18, pickup 10-12 → deliver 15-20
  const all = [
    { label: 'รับ 08-10 → ส่ง 13-18', value: 'รับ 08:00-10:00 / ส่ง 13:00-18:00' },
    { label: 'รับ 10-12 → ส่ง 15-20', value: 'รับ 10:00-12:00 / ส่ง 15:00-20:00' },
  ];

  if (!isToday) return all;           // tomorrow — both available
  if (hour < 8)  return all;          // before 08:00 — both available
  if (hour < 10) return [all[1]];     // 08:00–09:59 — slot 2 only
  return [];                          // 10:00+ — no same-day slots
}

// ─── Welcome Banner ───────────────────────────────────────────────────────────

function buildWelcomeBanner() {
  return {
    type: 'flex',
    altText: 'ยินดีต้อนรับสู่ MAKESEND — เลือกบริการครับ',
    contents: {
      type: 'bubble', size: 'mega',
      hero: {
        type: 'box', layout: 'vertical',
        paddingTop: 'xxl', paddingBottom: 'xl', paddingAll: 'xxl',
        backgroundColor: '#FF6B35',
        contents: [
          { type: 'text', text: 'MAKESEND', weight: 'bold', size: 'xxl', color: '#FFFFFF', align: 'center' },
          { type: 'text', text: 'Same Day Delivery', size: 'sm', color: '#FFE0D4', align: 'center', margin: 'sm' },
          { type: 'text', text: 'กรุงเทพฯ และปริมณฑล', size: 'xs', color: '#FFE0D4', align: 'center' },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'lg',
        contents: [{ type: 'text', text: 'สวัสดีครับ 👋 เลือกบริการที่ต้องการครับ', size: 'sm', color: '#555555', align: 'center', wrap: true }],
      },
      footer: {
        type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'lg',
        contents: [
          { type: 'button', style: 'primary', color: '#FF6B35',
            action: { type: 'message', label: '📦 จองบริการส่งพัสดุ', text: 'จองบริการ' } },
          { type: 'button', style: 'secondary',
            action: { type: 'message', label: '🔍 ติดตามพัสดุ', text: 'ติดตามพัสดุ' } },
          { type: 'button', style: 'secondary',
            action: { type: 'message', label: '💬 ถามข้อมูลบริการ', text: 'ถามข้อมูล' } },
        ],
      },
    },
  };
}

// ─── Time Slot Flex ───────────────────────────────────────────────────────────

function buildTimeslotFlex(date) {
  const slots = getSlotOptions(date);

  // No slots available today — should not reach here but handle gracefully
  if (slots.length === 0) {
    return text('⚠️ หมดเวลาจองสำหรับวันนี้แล้วครับ (หลัง 10:00 น.)\nกรุณาเลือกวันพรุ่งนี้ หรือพิมพ์ "เริ่มใหม่" ครับ');
  }

  return {
    type: 'flex',
    altText: `เลือก Time Slot — ${date}`,
    contents: {
      type: 'bubble', size: 'mega',
      header: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', backgroundColor: '#FF6B35',
        contents: [
          { type: 'text', text: '⏰ เลือก Time Slot', weight: 'bold', size: 'lg', color: '#FFFFFF' },
          { type: 'text', text: `วันที่จัดส่ง: ${date}`, size: 'xs', color: '#FFE0D4', margin: 'xs' },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', spacing: 'md', paddingAll: 'lg',
        contents: slots.map(s => ({
          type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'md',
          cornerRadius: 'md', borderWidth: '1px', borderColor: '#FFCCAA',
          action: { type: 'message', label: s.label, text: s.value },
          contents: [
            { type: 'box', layout: 'horizontal', contents: [
              { type: 'text', text: '📦 นำส่ง/เข้ารับ', size: 'xs', color: '#888888', flex: 1 },
              { type: 'text', text: s.value.split('/')[0].replace('Drop ', ''), size: 'sm', weight: 'bold', color: '#FF6B35', flex: 1, align: 'end' },
            ]},
            { type: 'box', layout: 'horizontal', contents: [
              { type: 'text', text: '🚚 ถึงมือผู้รับ', size: 'xs', color: '#888888', flex: 1 },
              { type: 'text', text: s.value.split('/')[1].trim(), size: 'sm', weight: 'bold', color: '#333333', flex: 1, align: 'end' },
            ]},
          ],
        })),
      },
    },
  };
}

// ─── Drop-off Locations ───────────────────────────────────────────────────────

function buildBranchesFlex() {
  return {
    type: 'flex',
    altText: 'จุดรับพัสดุ MAKESEND ใกล้บ้าน',
    contents: {
      type: 'carousel',
      contents: BRANCHES.map(b => ({
        type: 'bubble',
        body: {
          type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'lg',
          contents: [
            { type: 'text', text: b.name, weight: 'bold', size: 'sm', wrap: true, color: '#FF6B35' },
            { type: 'text', text: `📍 ${b.address}`, size: 'xs', color: '#555555', wrap: true, margin: 'sm' },
            { type: 'text', text: `🕐 ${b.hours}`, size: 'xs', color: '#777777', margin: 'xs' },
          ],
        },
        footer: {
          type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
          contents: [
            { type: 'button', style: 'primary', color: '#FF6B35', height: 'sm',
              action: { type: 'message', label: '✅ เลือกสาขานี้', text: `เลือกสาขา: ${b.name}` } },
            { type: 'button', style: 'secondary', height: 'sm',
              action: { type: 'uri', label: '🗺 ดูแผนที่', uri: b.maps } },
          ],
        },
      })),
    },
  };
}

// ─── Order Method ─────────────────────────────────────────────────────────────

function buildOrderMethodFlex() {
  const methods = [
    { icon: '💬', title: 'พิมพ์รายการ',   desc: 'พิมพ์ข้อมูลออเดอร์ได้เลย\nส่งได้หลายรายการ รูปแบบอิสระ', value: 'พิมพ์รายการ', color: '#4A90D9' },
    { icon: '📷', title: 'ส่งรูปออเดอร์',  desc: 'ถ่ายรูปใบออเดอร์ส่งมา\nAI จะสแกนให้อัตโนมัติ',         value: 'ส่งรูปออเดอร์', color: '#27AE60' },
    { icon: '📊', title: 'อัปโหลด Excel', desc: 'สำหรับออเดอร์จำนวนมาก\nรองรับ .xlsx / .csv',             value: 'อัปโหลด Excel', color: '#8E44AD' },
  ];
  return {
    type: 'flex', altText: 'เลือกวิธีส่งรายการออเดอร์',
    contents: {
      type: 'carousel',
      contents: methods.map(m => ({
        type: 'bubble',
        body: {
          type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'xl', alignItems: 'center',
          contents: [
            { type: 'text', text: m.icon, size: 'xxl', align: 'center' },
            { type: 'text', text: m.title, weight: 'bold', size: 'md', align: 'center', margin: 'md', color: m.color },
            { type: 'text', text: m.desc, size: 'xs', color: '#777777', align: 'center', wrap: true, margin: 'sm' },
          ],
        },
        footer: {
          type: 'box', layout: 'vertical', paddingAll: 'md',
          contents: [{ type: 'button', style: 'primary', color: m.color,
            action: { type: 'message', label: `เลือก ${m.title}`, text: m.value } }],
        },
      })),
    },
  };
}

// ─── AI Analysis Result ───────────────────────────────────────────────────────

function buildAiReviewFlex(result) {
  const valid   = result.orders.filter(o => o.complete);
  const invalid = result.orders.filter(o => !o.complete);

  const orderCards = valid.map((o, i) => {
    const q = quoteRecipient(o);
    const size    = o.size    || 'S100';
    const service = o.service || 'ambient';
    const svcIcon = SERVICE_ICONS[service] || '📦';
    const svcLbl  = SERVICE_LABELS[service] || service;
    const zoneLbl = o.zone === 'greater_bangkok' ? 'ปริมณฑล' : (o.zone === 'bangkok' ? 'กรุงเทพฯ' : '⚠️ นอกพื้นที่');
    const priceTxt = q.available
      ? `฿${q.total}${q.surcharges.length ? ` *` : ''}`
      : '⚠️';
    return {
      type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md',
      paddingAll: 'md', backgroundColor: q.available ? '#F9F9F9' : '#FFF5F0', cornerRadius: 'md',
      contents: [
        { type: 'box', layout: 'horizontal', contents: [
          { type: 'text', text: `#${i + 1}`, size: 'xs', color: '#FF6B35', weight: 'bold', flex: 0 },
          { type: 'text', text: o.name, size: 'sm', weight: 'bold', margin: 'sm', flex: 3, wrap: true },
          { type: 'text', text: priceTxt, size: 'sm', weight: 'bold', color: q.available ? '#FF6B35' : '#E74C3C', flex: 1, align: 'end' },
        ]},
        { type: 'text', text: `📞 ${o.phone}`, size: 'xs', color: '#555555' },
        { type: 'text', text: `📦 ${o.item}  ·  ${size}  ·  ${svcIcon} ${svcLbl}${o.fragile ? '  ·  🍰 fragile' : ''}`, size: 'xs', color: '#555555', wrap: true },
        { type: 'text', text: `📍 [${zoneLbl}] ${o.address}`, size: 'xs', color: '#777777', wrap: true },
        ...(o.note ? [{ type: 'text', text: `📝 ${o.note}`, size: 'xs', color: '#E67E22', wrap: true }] : []),
        ...(q.surcharges.length ? [{ type: 'text', text: `+ ${q.surcharges.map(s => `${s.label} ฿${s.amount}`).join(', ')}`, size: 'xxs', color: '#E67E22', wrap: true }] : []),
        ...(!q.available ? [{ type: 'text', text: q.reason, size: 'xs', color: '#E74C3C', wrap: true, weight: 'bold' }] : []),
      ],
    };
  });

  const subtotal = valid.reduce((sum, o) => {
    const q = quoteRecipient(o);
    return sum + (q.available ? q.total : 0);
  }, 0);

  const warnSection = invalid.length > 0 ? [
    sep(),
    { type: 'box', layout: 'vertical', margin: 'md', paddingAll: 'md',
      backgroundColor: '#FFF5F0', cornerRadius: 'md', borderWidth: '1px', borderColor: '#FFCCAA',
      contents: [
        { type: 'text', text: `⚠️ ${invalid.length} รายการข้อมูลไม่ครบ`, size: 'sm', weight: 'bold', color: '#E74C3C' },
        ...invalid.map((o, i) => ({
          type: 'text', size: 'xs', color: '#888888', wrap: true, margin: 'xs',
          text: `• ${o.name || `รายการ ${i+1}`}: ขาด ${(o.missing || []).join(', ')}`,
        })),
      ],
    },
  ] : [];

  return {
    type: 'flex', altText: `AI วิเคราะห์ได้ ${valid.length} รายการ`,
    contents: {
      type: 'bubble', size: 'mega',
      header: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', backgroundColor: '#2C3E50',
        contents: [
          { type: 'text', text: '🤖 AI วิเคราะห์ออเดอร์', weight: 'bold', size: 'lg', color: '#FFFFFF' },
          { type: 'text', text: `ครบ ${valid.length} รายการ${invalid.length > 0 ? ` · ขาดข้อมูล ${invalid.length} รายการ` : ''}`, size: 'xs', color: '#BDC3C7', margin: 'xs' },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: 'md',
        contents: [
          ...(result.summary ? [{ type: 'text', text: result.summary, size: 'xs', color: '#666666', wrap: true, margin: 'sm' }, sep()] : []),
          ...orderCards,
          ...warnSection,
          sep(),
          { type: 'box', layout: 'horizontal', margin: 'md',
            contents: [
              { type: 'text', text: `รวมค่าส่ง (${valid.length} ปลายทาง)`, size: 'xs', color: '#888888', flex: 2 },
              { type: 'text', text: `฿${subtotal}`, size: 'md', weight: 'bold', color: '#FF6B35', flex: 1, align: 'end' },
            ],
          },
          { type: 'text', text: 'ขนาด/บริการ AI ประเมินจากรายการสินค้า — ปรับได้ที่ปุ่มด้านล่าง', size: 'xxs', color: '#AAAAAA', wrap: true, margin: 'sm' },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'md',
        contents: [
          { type: 'button', style: 'primary', color: '#FF6B35', height: 'sm',
            action: { type: 'message', label: '✅ ยืนยันออเดอร์', text: 'ยืนยันออเดอร์' } },
          { type: 'box', layout: 'horizontal', spacing: 'sm',
            contents: [
              { type: 'button', style: 'secondary', flex: 1, height: 'sm',
                action: { type: 'message', label: '📏 ปรับขนาด', text: 'ปรับขนาด' } },
              { type: 'button', style: 'secondary', flex: 1, height: 'sm',
                action: { type: 'message', label: '➕ เพิ่ม', text: 'เพิ่มรายการ' } },
              { type: 'button', style: 'secondary', flex: 1, height: 'sm',
                action: { type: 'message', label: '✏️ ยกเลิก', text: 'แก้ไข' } },
            ],
          },
        ],
      },
    },
  };
}

// ─── Invoice ──────────────────────────────────────────────────────────────────

function buildInvoiceFlex(order, baseUrl) {
  const isExcel = order.excelMode || order.recipients[0]?.excelMode;
  const calc = isExcel
    ? { itemsTotal: 0, pickupFee: 0, total: 0, quotes: [] }
    : calculateTotal(order);
  const { itemsTotal, pickupFee, total } = calc;

  const breakdown = isExcel ? [] : order.recipients.map((r, i) => {
    const q       = quoteRecipient(r);
    const size    = r.size    || 'S100';
    const service = r.service || 'ambient';
    const svcIcon = SERVICE_ICONS[service] || '📦';
    return {
      type: 'box', layout: 'horizontal', margin: 'xs',
      contents: [
        { type: 'text', text: `#${i+1} ${r.name}`, size: 'xs', color: '#555555', flex: 5, wrap: true },
        { type: 'text', text: `${size}·${svcIcon}`, size: 'xs', color: '#888888', flex: 2, align: 'center' },
        { type: 'text', text: q.available ? `฿${q.total}` : '⚠️', size: 'xs', weight: 'bold', color: q.available ? '#333333' : '#E74C3C', flex: 2, align: 'end' },
      ],
    };
  });

  const waybillBtns = order.recipients
    .filter(r => !r.photoMode && !r.excelMode)
    .map((r, i) => ({
      type: 'box', layout: 'horizontal', margin: 'sm',
      contents: [
        { type: 'text', text: `#${i+1} ${r.name}`, size: 'sm', flex: 3, color: '#333333', wrap: true },
        { type: 'button', style: 'link', height: 'sm', flex: 2,
          action: { type: 'uri', label: '🖨 Waybill', uri: `${baseUrl}/waybill/${order.orderId}_${i}` } },
      ],
    }));

  return {
    type: 'flex', altText: `✅ ออเดอร์ ${order.orderId} · ${order.recipients.length} ปลายทาง`,
    contents: {
      type: 'bubble', size: 'mega',
      header: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', backgroundColor: '#00A040',
        contents: [
          { type: 'text', text: '✅ ออเดอร์ยืนยันแล้ว', weight: 'bold', size: 'xl', color: '#FFFFFF' },
          { type: 'text', text: `หมายเลข: ${order.orderId}`, size: 'xs', color: '#CCFFDD', margin: 'xs' },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'lg',
        contents: [
          kv('ผู้ส่ง',     order.sender.name),
          kv('วันจัดส่ง',  order.deliveryDate),
          kv('Time Slot', order.timeslot),
          kv('จำนวนปลายทาง', `${order.recipients.length} แห่ง`),
          ...(isExcel ? [
            sep(),
            { type: 'text', text: '📊 รับไฟล์ Excel — ทีมงานจะแจ้งราคากลับ', size: 'sm', color: '#E67E22', wrap: true, margin: 'md' },
          ] : [
            sep(),
            { type: 'text', text: 'รายละเอียด', size: 'xs', color: '#888888', margin: 'md', weight: 'bold' },
            ...breakdown,
            sep(),
            kv('ค่าขนส่งรวม', `฿${itemsTotal}`),
            ...(pickupFee > 0 ? [kv('ค่าเข้ารับ', `฿${pickupFee}`)] : []),
            sep(),
            { type: 'box', layout: 'horizontal', margin: 'md',
              contents: [
                { type: 'text', text: 'ยอดชำระ', weight: 'bold', size: 'md', flex: 1 },
                { type: 'text', text: `฿${total}`, weight: 'bold', size: 'xxl', color: '#00A040', align: 'end', flex: 1 },
              ],
            },
          ]),
          ...(waybillBtns.length > 0 ? [
            sep(),
            { type: 'text', text: '🖨 Waybill A6 (กดเพื่อพิมพ์)', weight: 'bold', size: 'sm', margin: 'md' },
            ...waybillBtns,
          ] : []),
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'md', spacing: 'sm',
        contents: [
          ...(isExcel ? [
            { type: 'text', text: '⏱ ทีมงานจะแจ้งราคากลับและส่งลิงก์ชำระเงิน', size: 'xs', color: '#999999', align: 'center', wrap: true },
          ] : [
            { type: 'button', style: 'primary', color: '#00A040',
              action: { type: 'uri', label: `💳 ชำระเงิน ฿${total}`, uri: `https://app.makesend.asia/payment/${order.orderId}` } },
            { type: 'text', text: '⏱ กรุณาชำระภายใน 30 นาที', size: 'xs', color: '#999999', align: 'center' },
          ]),
        ],
      },
    },
  };
}

// Universal "send orders any way" instructions
function buildCollectInstructions() {
  return text(
    '📦 ส่งรายการออเดอร์ได้หลายแบบครับ:\n\n' +
    '• 💬 พิมพ์ชื่อ/เบอร์/ที่อยู่ (รูปแบบใดก็ได้)\n' +
    '• 📷 ส่งรูปใบออเดอร์ (พิมพ์/ลายมือ)\n' +
    '• 📍 Share Location จากเมนู +\n' +
    '• 📊 อัปโหลดไฟล์ Excel/CSV (.xlsx, .csv)\n\n' +
    'ส่งหลายข้อความได้ — ระบบรวมรายการให้อัตโนมัติ\n' +
    'มีคำสั่งพิเศษ พิมพ์ต่อได้เลย เช่น "ส่งหลัง 6 โมง" / "โทรก่อนถึง"'
  );
}

module.exports = {
  text, quickReply, getDateOptions, getSlotOptions,
  buildWelcomeBanner, buildTimeslotFlex, buildBranchesFlex,
  buildOrderMethodFlex, buildAiReviewFlex, buildInvoiceFlex,
  buildCollectInstructions,
};
