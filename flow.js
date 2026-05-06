'use strict';

const {
  text, quickReply, getDateOptions,
  buildWelcomeBanner, buildTimeslotFlex, buildBranchesFlex,
  buildAiReviewFlex, buildInvoiceFlex, buildCollectInstructions,
} = require('./messages');
const {
  parseText, parseImage, parseSenderFromImage, parseAddressFromImage,
} = require('./ai');
const { storeWaybills }     = require('./waybill');
const { ensureSizing }      = require('./sizing');
const {
  SIZE_LABELS, SERVICE_LABELS, SERVICE_ICONS,
  VALID_SIZES, quoteRecipient, detectZone,
} = require('./pricing');

// ─── Session store ────────────────────────────────────────────────────────────

const sessions = new Map();

const S = {
  IDLE:              'IDLE',
  BOOKING_DATE:      'BOOKING_DATE',
  BOOKING_TIMESLOT:  'BOOKING_TIMESLOT',
  PICKUP_TYPE:       'PICKUP_TYPE',
  WAITING_BRANCH:    'WAITING_BRANCH',
  SENDER_INFO:       'SENDER_INFO',
  SENDER_ADDRESS:    'SENDER_ADDRESS',
  COLLECTING_ORDERS: 'COLLECTING_ORDERS',
  CONFIRM:           'CONFIRM',
  SIZE_EDIT:         'SIZE_EDIT',
};

function newSession() {
  return {
    state: S.IDLE,
    order: {
      orderId:      null,
      pickupType:   'pickup',
      deliveryDate: null,
      timeslot:     null,
      sender:       { name: '', phone: '', address: '' },
      recipients:   [],
      excelMode:    false,
    },
    textBuffer:      [],
    photoBuffers:    [],
    pendingLocation: null,
    partialSender:   null,
  };
}

function getSession(userId)  { if (!sessions.has(userId)) sessions.set(userId, newSession()); return sessions.get(userId); }
function resetSession(userId) { sessions.set(userId, newSession()); return sessions.get(userId); }
function genOrderId()         { return `MS${Date.now().toString().slice(-8)}`; }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function detectImageType(buf) {
  if (buf.length < 4) return 'image/jpeg';
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return 'image/webp';
  return 'image/jpeg';
}

// Extract Thai mobile + name from a single text message
function parseSenderInfo(input) {
  const cleaned = input.trim();
  const m = cleaned.match(/(\+?66[\s-]?|0)\d[\d\s-]{7,11}/);
  if (!m) return null;
  let phone = m[0].replace(/[\s\-+]/g, '');
  if (phone.startsWith('66')) phone = '0' + phone.slice(2);
  if (!/^0\d{8,9}$/.test(phone)) return null;
  const name = cleaned.replace(m[0], '').replace(/[,/]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name || name.length < 2) return null;
  return { name, phone };
}

function locationToText(loc) {
  const parts = [loc.title, loc.address].filter(Boolean);
  if (parts.length === 0) return `(พิกัด: ${loc.lat}, ${loc.lng})`;
  return parts.join(' ');
}

function isExcelFile(name) { return /\.(xlsx?|csv)$/i.test(name || ''); }

// Parse user override command: "1 S100 cool" / "#2 S60 frozen" / "3 S140" / "1 fragile"
const LEGACY_SIZE_TO_NEW = { S: 'S60', M: 'S100', L: 'S140', XL: 'S180' };
function parseEditCommand(input) {
  const tokens = input.trim().split(/\s+/);
  if (tokens.length < 2) return null;
  const m = tokens[0].match(/^#?(\d+)$/);
  if (!m) return null;
  const index   = parseInt(m[1], 10) - 1;
  const updates = {};
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    const upper = tok.toUpperCase();
    const lower = tok.toLowerCase();
    if (VALID_SIZES.map(s => s.toUpperCase()).includes(upper)) {
      // S60-S200 or ENVELOPE
      updates.size = (upper === 'ENVELOPE') ? 'envelope' : upper;
    }
    else if (LEGACY_SIZE_TO_NEW[upper]) updates.size = LEGACY_SIZE_TO_NEW[upper];
    else if (['envelope', 'ซอง', 'envelope'].includes(lower)) updates.size = 'envelope';
    else if (['ambient', 'ปกติ', 'แห้ง'].includes(lower)) updates.service = 'ambient';
    else if (['cool', 'cold', 'เย็น', 'แช่เย็น'].includes(lower)) updates.service = 'cool';
    else if (['frozen', 'แช่แข็ง', 'แข็ง'].includes(lower))       updates.service = 'frozen';
    else if (['fragile', 'เปราะ', 'แตกง่าย', 'ระวัง'].includes(lower)) updates.fragile = true;
    else if (['notfragile', 'ปกติ-ของ'].includes(lower)) updates.fragile = false;
  }
  if (Object.keys(updates).length === 0) return null;
  return { index, updates };
}

function summarizeOrders(recipients) {
  return recipients.map((r, i) => {
    const q = quoteRecipient(r);
    const size    = r.size    || 'S100';
    const service = r.service || 'ambient';
    const status  = q.available ? `฿${q.total}${q.surcharges.length ? '*' : ''}` : '⚠️ ' + q.reason;
    const fragLbl = r.fragile ? ' · 🍰' : '';
    return `#${i+1} ${r.name}\n   ${r.item}  ·  ${size}  ·  ${SERVICE_ICONS[service]} ${SERVICE_LABELS[service]}${fragLbl}\n   ${status}`;
  }).join('\n\n');
}

// Build user-facing message when one or more orders are incomplete.
// fromImage = true → tell user to retype as text (since photo data is lost on retry)
function buildIncompleteResponse(orders, fromImage) {
  const lines = orders.map((o, i) => {
    const ident = o.name || (o.address ? `@${o.address.slice(0,20)}` : `รายการ ${i+1}`);
    const miss  = (o.missing || []).join(', ') || 'ข้อมูลไม่ครบ';
    return `• #${i+1} ${ident} — ขาด: ${miss}`;
  }).join('\n');

  const tail = fromImage
    ? '\n\n⚠️ รูปอ่านได้แต่ข้อมูลยังไม่ครบ\nกรุณาส่งข้อมูลที่ขาดเป็นข้อความครับ'
    : '\n\nกรุณาส่งข้อมูลที่ขาดต่อได้เลยครับ';

  const example =
    '\n\nตัวอย่างข้อมูลครบ 1 รายการ:\n' +
    '"คุณเอ 0812345678 ขนมปัง 99/1 สุขุมวิท"';

  return [text(`⚠️ ยังขาดข้อมูล:\n${lines}${tail}${example}`)];
}

// ─── Universal input builder ──────────────────────────────────────────────────

async function buildInput(event, blobClient) {
  const m = event.message;
  if (m.type === 'text') {
    return { kind: 'text', text: m.text.trim() };
  }
  if (m.type === 'image' && blobClient) {
    try {
      const stream = await blobClient.getMessageContent(m.id);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      console.log('[image fetch]', { bytes: buf.length });
      return {
        kind:  'image',
        text:  '',
        image: { base64: buf.toString('base64'), mediaType: detectImageType(buf) },
      };
    } catch (e) {
      console.error('[image fetch]', e.message);
      return { kind: 'unknown' };
    }
  }
  if (m.type === 'location') {
    return {
      kind:     'location',
      text:     '',
      location: {
        title:   m.title || '',
        address: m.address || '',
        lat:     m.latitude,
        lng:     m.longitude,
      },
    };
  }
  if (m.type === 'file') {
    return {
      kind: 'file',
      text: '',
      file: { fileName: m.fileName, fileSize: m.fileSize, id: m.id },
    };
  }
  if (m.type === 'audio')   return { kind: 'audio'   };
  if (m.type === 'video')   return { kind: 'video'   };
  if (m.type === 'sticker') return { kind: 'sticker' };
  return { kind: 'unknown' };
}

// ─── State machine ────────────────────────────────────────────────────────────

async function step(userId, input, session) {
  const { order } = session;
  const t         = input.kind === 'text' ? input.text : '';

  // ── Global menu triggers (work from any state) ────────────────────────────
  if (t === 'จองบริการ') {
    const opts = getDateOptions();
    if (opts.length === 0) {
      return [text('⚠️ หมดเวลาจองสำหรับวันนี้แล้วครับ (หลัง 10:00 น.)\nจะเปิดรับออเดอร์วันพรุ่งนี้อีกครั้งครับ 🙏')];
    }
    session.state = S.BOOKING_DATE;
    return [quickReply('📅 เลือกวันที่จัดส่งครับ', opts)];
  }
  if (t === 'ติดตามพัสดุ') {
    return [text('🔍 ระบบติดตามพัสดุอยู่ระหว่างพัฒนาครับ\n\nติดตามได้ที่: app.makesend.asia\nหรือโทร 02-026-6848 ครับ')];
  }
  if (t === 'ถามข้อมูล') {
    return [text('💬 ระบบตอบคำถามอัตโนมัติอยู่ระหว่างพัฒนาครับ\n\nสอบถามบริการได้ที่ makesend.asia\nหรือโทร 02-026-6848 ครับ')];
  }

  // ── IDLE ──────────────────────────────────────────────────────────────────
  if (session.state === S.IDLE) {
    return [buildWelcomeBanner()];
  }

  // ── Booking Date ──────────────────────────────────────────────────────────
  if (session.state === S.BOOKING_DATE) {
    if (input.kind !== 'text') return [text('กรุณาเลือกวันที่จากปุ่มครับ')];
    order.deliveryDate = t;
    session.state      = S.BOOKING_TIMESLOT;
    return [buildTimeslotFlex(t)];
  }

  // ── Booking Timeslot ──────────────────────────────────────────────────────
  if (session.state === S.BOOKING_TIMESLOT) {
    if (input.kind !== 'text') return [text('กรุณาเลือกเวลาจากปุ่มครับ')];
    order.timeslot = t;
    session.state  = S.PICKUP_TYPE;
    return [quickReply(
      `✅ ${order.deliveryDate} · ${order.timeslot}\n\n📍 ต้องการเข้ารับพัสดุที่ไหนครับ?`,
      [
        { label: '🚚 เข้ารับ',    value: 'นัดเข้ารับ' },
        { label: '🏪 นำส่งสาขา', value: 'นำส่งสาขา' },
      ],
    )];
  }

  // ── Pickup Type ───────────────────────────────────────────────────────────
  if (session.state === S.PICKUP_TYPE) {
    if (t === 'นัดเข้ารับ') {
      order.pickupType = 'pickup';
      session.state    = S.SENDER_INFO;
      return [text(senderInfoPrompt())];
    }
    if (t === 'นำส่งสาขา') {
      order.pickupType = 'dropoff';
      session.state    = S.WAITING_BRANCH;
      return [text('🏪 เลือกสาขาที่ต้องการนำส่งพัสดุครับ'), buildBranchesFlex()];
    }
    return [quickReply('กรุณาเลือกครับ', [
      { label: '🚚 เข้ารับ',    value: 'นัดเข้ารับ' },
      { label: '🏪 นำส่งสาขา', value: 'นำส่งสาขา' },
    ])];
  }

  // ── Waiting Branch (after dropoff) ────────────────────────────────────────
  if (session.state === S.WAITING_BRANCH) {
    if (input.kind === 'text' && t.startsWith('เลือกสาขา')) {
      order.sender.address = t.replace(/^เลือกสาขา[:：]\s*/, '').trim();
      session.state        = S.SENDER_INFO;
      return [text(senderInfoPrompt())];
    }
    return [text('กรุณาเลือกสาขาจากปุ่มครับ'), buildBranchesFlex()];
  }

  // ── Sender Info (text or image) ───────────────────────────────────────────
  if (session.state === S.SENDER_INFO) {
    if (input.kind === 'image') {
      const r = await parseSenderFromImage(input.image.base64, input.image.mediaType);
      let phone = (r.phone || '').replace(/[\s\-+]/g, '');
      if (phone.startsWith('66')) phone = '0' + phone.slice(2);
      const validPhone = /^0\d{8,9}$/.test(phone);
      if (r.name && validPhone) {
        order.sender.name  = r.name;
        order.sender.phone = phone;
        return advanceFromSenderInfo(session);
      }
      session.partialSender = { name: r.name || '', phone: validPhone ? phone : '' };
      const got = [
        r.name      ? `✓ ชื่อ: ${r.name}` : '✗ ชื่อ: -',
        validPhone  ? `✓ เบอร์: ${phone}` : '✗ เบอร์: -',
      ].join('\n');
      return [text(`📇 อ่านจากรูป:\n${got}\n\nกรุณาส่งข้อมูลที่ขาดเป็นข้อความครับ`)];
    }
    if (input.kind === 'text') {
      const combined = session.partialSender
        ? `${session.partialSender.name} ${session.partialSender.phone} ${t}`.trim()
        : t;
      const parsed = parseSenderInfo(combined);
      if (!parsed) {
        return [text(
          '⚠️ ไม่พบเบอร์โทรไทยที่ถูกต้องครับ\n\n' +
          'กรุณาส่งทั้งชื่อและเบอร์ในข้อความเดียว\n' +
          'ตัวอย่าง: สมชาย ใจดี 0812345678\n\n' +
          '*หรือส่งรูปนามบัตร / หัวเอกสารก็ได้ครับ*',
        )];
      }
      order.sender.name     = parsed.name;
      order.sender.phone    = parsed.phone;
      session.partialSender = null;
      return advanceFromSenderInfo(session);
    }
    return [text('กรุณาส่งชื่อและเบอร์ผู้ส่งครับ\n(พิมพ์เป็นข้อความ หรือส่งรูปนามบัตรก็ได้)')];
  }

  // ── Sender Address (text / image / location) ─────────────────────────────
  if (session.state === S.SENDER_ADDRESS) {
    let address = '';
    if (input.kind === 'text') {
      address = t;
    } else if (input.kind === 'location') {
      address = locationToText(input.location);
    } else if (input.kind === 'image') {
      const r = await parseAddressFromImage(input.image.base64, input.image.mediaType);
      address = (r.address || '').trim();
      if (!address) {
        return [text('⚠️ อ่านที่อยู่จากรูปไม่ออกครับ\nลองพิมพ์เป็นข้อความ หรือ Share Location')];
      }
    } else {
      return [text('🏠 ที่อยู่สำหรับเข้ารับพัสดุครับ\n\nรับได้ทุกแบบ:\n• พิมพ์ข้อความ\n• ส่งรูป (เช่น screenshot Google Maps)\n• Share Location จาก LINE')];
    }
    if (address.length < 5) {
      return [text('⚠️ ที่อยู่สั้นเกินไปครับ กรุณาส่งที่อยู่เต็ม รวมถนน/ตำบล/เขต/รหัสไปรษณีย์')];
    }
    const senderZone = detectZone(address);
    if (senderZone === 'out_of_zone') {
      return [text(
        '⚠️ ที่อยู่นี้อยู่นอกพื้นที่ Same-day ครับ\n\n' +
        'MAKESEND Same-day รับเข้ารับเฉพาะ:\n' +
        '• กรุงเทพฯ\n' +
        '• ปริมณฑล (นนทบุรี, ปทุมธานี, สมุทรปราการ, นครปฐม, สมุทรสาคร)\n\n' +
        'สำหรับต่างจังหวัด ติดต่อ 02-026-6848 (3-5 วันทำการ)\n' +
        'หรือพิมพ์ที่อยู่ใหม่ครับ',
      )];
    }
    order.sender.address = address;
    order.sender.zone    = senderZone;
    session.state        = S.COLLECTING_ORDERS;
    return [
      text(`✅ ที่อยู่เข้ารับ:\n${address}`),
      buildCollectInstructions(),
    ];
  }

  // ── Collecting Orders (universal) ─────────────────────────────────────────
  if (session.state === S.COLLECTING_ORDERS) {
    return await handleCollectingOrders(session, input);
  }

  // ── Confirm ───────────────────────────────────────────────────────────────
  if (session.state === S.CONFIRM) {
    if (t === 'ยืนยันออเดอร์') {
      order.orderId = genOrderId();
      const baseUrl = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
      if (!order.excelMode) storeWaybills(order);
      const invoice = buildInvoiceFlex(order, baseUrl);
      resetSession(userId);
      return [
        invoice,
        text('ขอบคุณที่ใช้บริการ MAKESEND ครับ 🙏 หากต้องการรับบริการหรือสอบถามอะไรเพิ่มเติม สามารถแจ้งได้ตลอดเลยครับ😊'),
      ];
    }
    if (t === 'เพิ่มรายการ') {
      session.state = S.COLLECTING_ORDERS;
      return [text('➕ ส่งรายการเพิ่มได้เลยครับ'), buildCollectInstructions()];
    }
    if (t === 'แก้ไข') {
      resetSession(userId);
      return [text('🔄 ยกเลิกออเดอร์แล้วครับ'), buildWelcomeBanner()];
    }
    if (t === 'ปรับขนาด') {
      session.state = S.SIZE_EDIT;
      return [text(
        '📏 ปรับขนาด/บริการ ของแต่ละรายการ\n\n' +
        summarizeOrders(order.recipients) + '\n\n' +
        '━━━━━━━━━━━━━\n' +
        'พิมพ์: <ลำดับ> <ขนาด> <บริการ> [fragile]\n\n' +
        'ขนาด (W+L+H ผลรวมเป็น cm):\n' +
        '• envelope (เอกสาร), S60, S80, S100, S120\n' +
        '• S140, S160, S180, S200\n\n' +
        'บริการ: ambient (ปกติ), cool (เย็น 0-8°C), frozen (-15°C — ทีมโทรกลับ)\n\n' +
        'ตัวอย่าง:\n' +
        '• "1 S80 cool"   → ออเดอร์ 1 = S80 + แช่เย็น\n' +
        '• "2 frozen"      → เปลี่ยนเฉพาะบริการ\n' +
        '• "3 S140"        → เปลี่ยนเฉพาะขนาด\n' +
        '• "1 fragile"     → ติด tag เปราะ +฿30\n\n' +
        'พิมพ์ "เสร็จ" เมื่อเรียบร้อยครับ',
      )];
    }
    // Any non-button input → treat as adding more orders
    if (input.kind === 'image' || input.kind === 'location' || input.kind === 'file' ||
        (input.kind === 'text' && t.length > 5)) {
      session.state = S.COLLECTING_ORDERS;
      return await handleCollectingOrders(session, input);
    }
    return [quickReply('กรุณาเลือกครับ', [
      { label: '✅ ยืนยัน',     value: 'ยืนยันออเดอร์' },
      { label: '📏 ปรับขนาด',   value: 'ปรับขนาด' },
      { label: '➕ เพิ่ม',      value: 'เพิ่มรายการ' },
      { label: '✏️ ยกเลิก',    value: 'แก้ไข' },
    ])];
  }

  // ── Size Edit (per-order override) ────────────────────────────────────────
  if (session.state === S.SIZE_EDIT) {
    if (input.kind !== 'text') {
      return [text('กรุณาพิมพ์คำสั่งครับ เช่น "1 L cool" หรือ "เสร็จ"')];
    }
    if (['เสร็จ', 'ยืนยัน', 'ok', 'done'].includes(t.toLowerCase())) {
      session.state = S.CONFIRM;
      return [buildAiReviewFlex({
        orders:  order.recipients,
        summary: `รวม ${order.recipients.length} รายการ`,
      })];
    }
    const cmd = parseEditCommand(t);
    if (!cmd) {
      return [text(
        '⚠️ รูปแบบไม่ถูกต้องครับ\n\n' +
        'พิมพ์: <ลำดับ> <ขนาด> <บริการ>\n' +
        'ตัวอย่าง: "1 L cool", "2 frozen"\n\n' +
        'หรือพิมพ์ "เสร็จ" เพื่อกลับ',
      )];
    }
    if (cmd.index < 0 || cmd.index >= order.recipients.length) {
      return [text(`⚠️ ไม่มีออเดอร์ที่ ${cmd.index + 1} ครับ (มีทั้งหมด ${order.recipients.length} รายการ)`)];
    }
    Object.assign(order.recipients[cmd.index], cmd.updates);
    const r       = order.recipients[cmd.index];
    const newPrice = priceFor(r.size, r.service);
    return [text(
      `✅ อัปเดต #${cmd.index + 1} ${r.name}:\n` +
      `   ${r.item}  ·  ${r.size}  ·  ${SERVICE_ICONS[r.service]} ${SERVICE_LABELS[r.service]}  ·  ฿${newPrice}\n\n` +
      `ปรับเพิ่มได้ หรือพิมพ์ "เสร็จ" เพื่อกลับครับ`,
    )];
  }

  // ── Fallback ──────────────────────────────────────────────────────────────
  resetSession(userId);
  return [buildWelcomeBanner()];
}

// ─── Sub-handlers ─────────────────────────────────────────────────────────────

function senderInfoPrompt() {
  return (
    '👤 กรุณาแจ้ง ชื่อ-นามสกุล และเบอร์โทรผู้ส่งครับ\n\n' +
    'รับได้ทุกแบบ:\n' +
    '• 💬 พิมพ์: "สมชาย ใจดี 0812345678"\n' +
    '• 📇 ส่งรูปนามบัตร / หัวเอกสาร'
  );
}

function advanceFromSenderInfo(session) {
  const { order } = session;
  if (order.pickupType === 'pickup') {
    session.state = S.SENDER_ADDRESS;
    return [text(
      `✅ ${order.sender.name} · ${order.sender.phone}\n\n` +
      '🏠 ที่อยู่สำหรับเข้ารับพัสดุครับ\n\n' +
      'รับได้:\n' +
      '• 💬 พิมพ์ข้อความ\n' +
      '• 📷 ส่งรูป (เช่น screenshot map / นามบัตร)\n' +
      '• 📍 Share Location จาก LINE',
    )];
  }
  // dropoff: address already set by branch picker
  session.state = S.COLLECTING_ORDERS;
  return [
    text(`✅ ${order.sender.name} · ${order.sender.phone}\n📍 นำส่งสาขา: ${order.sender.address}`),
    buildCollectInstructions(),
  ];
}

async function handleCollectingOrders(session, input) {
  const { order } = session;

  // ── File ──────────────────────────────────────────────────────────────────
  if (input.kind === 'file') {
    if (!isExcelFile(input.file.fileName)) {
      return [text(
        `⚠️ ไฟล์ "${input.file.fileName}" ยังไม่รองรับครับ\n` +
        'รองรับเฉพาะ .xlsx / .xls / .csv\n\n' +
        'หรือส่งเป็นข้อความ/รูป/Location ได้เลย',
      )];
    }
    order.excelMode  = true;
    order.recipients = [{
      name: `Excel: ${input.file.fileName}`, phone: '-', address: '-',
      item: '-', note: '', excelMode: true, complete: true,
    }];
    session.state = S.CONFIRM;
    return [
      text(`📊 รับไฟล์ "${input.file.fileName}" แล้วครับ\nทีมงานจะนำเข้าและยืนยันรายการกลับมา`),
      quickReply('ยืนยันส่งออเดอร์ผ่าน Excel ครับ?', [
        { label: '✅ ยืนยัน', value: 'ยืนยันออเดอร์' },
        { label: '❌ ยกเลิก', value: 'แก้ไข' },
      ]),
    ];
  }

  // ── Image ─────────────────────────────────────────────────────────────────
  if (input.kind === 'image') {
    session.photoBuffers.push(input.image);
    const result = await parseImage(input.image.base64, input.image.mediaType);
    if (!result.orders || result.orders.length === 0) {
      return [text('⚠️ ไม่พบรายการในรูปครับ ลองถ่ายให้ชัดขึ้น หรือพิมพ์รายการแทนได้ครับ')];
    }
    if (result.orders.some(o => !o.complete)) {
      return buildIncompleteResponse(result.orders, /* fromImage */ true);
    }
    order.recipients.push(...result.orders);
    order.recipients.forEach(ensureSizing);
    session.state = S.CONFIRM;
    return [buildAiReviewFlex({
      orders:  order.recipients,
      summary: `รวม ${order.recipients.length} รายการ`,
    })];
  }

  // ── Location ──────────────────────────────────────────────────────────────
  if (input.kind === 'location') {
    const addr = locationToText(input.location);
    session.pendingLocation = addr;
    return [text(
      `📍 รับ Location แล้วครับ:\n${addr}\n\n` +
      'กรุณาบอก *ชื่อและเบอร์ผู้รับ* ที่ตำแหน่งนี้ครับ\n' +
      'ตัวอย่าง: "คุณเอ 0812345678"',
    )];
  }

  // ── Text ──────────────────────────────────────────────────────────────────
  if (input.kind === 'text') {
    const t = input.text;
    if (t.toLowerCase() === 'เสร็จแล้ว') {
      return [text('💬 ส่งรายการได้เลยครับ — ระบบวิเคราะห์ให้อัตโนมัติทุกข้อความ')];
    }
    let toBuffer = t;
    if (session.pendingLocation) {
      toBuffer = `${t}\nที่อยู่: ${session.pendingLocation}`;
      session.pendingLocation = null;
    }
    session.textBuffer.push(toBuffer);
    const result = await parseText(session.textBuffer.join('\n'));
    if (!result.orders || result.orders.length === 0) {
      return [text('⚠️ ยังตีความไม่ออกครับ\nลองส่งใหม่ในรูปแบบ:  ชื่อ + เบอร์ + ของที่ส่ง + ที่อยู่')];
    }
    // ALL orders must be complete to proceed
    if (result.orders.some(o => !o.complete)) {
      return buildIncompleteResponse(result.orders, false);
    }
    order.recipients.push(...result.orders);
    order.recipients.forEach(ensureSizing);
    session.textBuffer = [];
    session.state      = S.CONFIRM;
    return [buildAiReviewFlex({
      orders:  order.recipients,
      summary: `รวม ${order.recipients.length} รายการ`,
    })];
  }

  return [text('กรุณาส่งรายการออเดอร์ครับ — พิมพ์ / รูป / Share Location / Excel')];
}

// ─── LINE Event Handler ───────────────────────────────────────────────────────

async function handleEvent(event, client, blobClient) {
  if (event.type !== 'message') return;
  const userId = event.source.userId;
  const input  = await buildInput(event, blobClient);

  // Global reset
  if (input.kind === 'text' &&
      ['เริ่มใหม่', 'จองใหม่', 'reset', 'cancel'].includes(input.text.toLowerCase())) {
    resetSession(userId);
    await client.replyMessage({
      replyToken: event.replyToken,
      messages:   [text('🔄 รีเซ็ตแล้วครับ'), buildWelcomeBanner()],
    });
    return;
  }

  // Audio: not yet supported (Level 2/3)
  if (input.kind === 'audio') {
    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [text(
        '🎤 ขออภัยครับ ระบบยังไม่รองรับข้อความเสียงในตอนนี้\n' +
        'กรุณาพิมพ์ข้อความ ส่งรูป หรือ Share Location แทนครับ',
      )],
    });
    return;
  }

  // Sticker / video / unknown: silently ignore
  if (!['text', 'image', 'location', 'file'].includes(input.kind)) return;

  const session  = getSession(userId);
  const messages = await step(userId, input, session);

  if (messages.length) {
    await client.replyMessage({ replyToken: event.replyToken, messages });
  }
}

module.exports = { handleEvent };
