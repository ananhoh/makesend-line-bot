'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const client    = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const { VALID_SIZES, VALID_SERVICES, detectZone } = require('./pricing');

const SYSTEM = `คุณเป็น AI ผู้ช่วยรับออเดอร์ของ MAKESEND บริการส่งพัสดุ Same Day
หน้าที่: แยกข้อความลูกค้าออกเป็นออเดอร์การจัดส่ง (delivery orders) แล้วตอบเป็น JSON

ข้อมูลแต่ละออเดอร์ (4 ฟิลด์แรก จำเป็นทั้งหมด):
1. name    — ชื่อผู้รับ/บริษัท (จำเป็น)
2. phone   — เบอร์โทร 10 หลัก ขึ้นต้น 0 (จำเป็น)
3. address — ที่อยู่จัดส่งเต็ม (จำเป็น)
4. item    — สินค้าที่ส่ง (จำเป็น — ใช้ตามที่ลูกค้าระบุ verbatim)
5. note    — คำสั่งพิเศษ (ไม่จำเป็น) เช่น "ส่งหลัง 6 โมง", "โทรก่อนถึง"
6. size    — envelope, S60, S80, S100, S120, S140, S160, S180, S200 (ประเมินจาก item)
7. service — ambient, cool, frozen (ประเมินจาก item)
8. fragile — true/false (ของแตกง่าย/เค้ก/แก้ว/ดอกไม้สด — บวก ฿30 ค่าดูแล)

📦 กฎสำหรับ item:
- ใช้ข้อความ verbatim จากลูกค้า เช่น "ขนมปัง 2 ก้อน", "หนังสือ 5 เล่ม"
- **ห้ามใส่ "พัสดุ" generic ถ้าลูกค้าไม่ได้บอกเอง** — ถ้าไม่มีให้เว้นว่าง ""
- ถ้าลูกค้าระบุ item เดียวสำหรับหลายออเดอร์ (เช่น "ของขวัญ" ส่งให้ทุกคน) → fan-out ใส่ทุกออเดอร์
- ถ้าระบุหลาย items ตามลำดับ ("1 ขนมปัง, 2 หนังสือ, 3 ดอกไม้") → match กับ order ตาม index

📦 กฎประเมิน size (ผลรวม W+L+H):
- envelope = เอกสาร เท่านั้น (ห้ามใส่พัสดุ)
- S60      = ขนมห่อเล็ก, เครื่องประดับ, กล่องเล็กมาก (รวม ≤ 60 cm)
- S80      = หนังสือ, เสื้อผ้า 1-3 ตัว, ของขวัญเล็ก (≤ 80 cm)
- S100     = เค้ก 1 ปอนด์, tablet, รองเท้า 1 คู่, อาหารกล่อง (≤ 100 cm) — **default ถ้าไม่ชัด**
- S120     = เสื้อผ้าเยอะ, อุปกรณ์ขนาดเล็ก, เค้ก 2+ ปอนด์ (≤ 120 cm)
- S140     = กระเป๋าเดินทางกลาง, ลังกลาง, monitor (≤ 140 cm)
- S160     = กระเป๋าใหญ่, เครื่องใช้ไฟฟ้ากลาง (≤ 160 cm)
- S180     = กระเป๋าใหญ่มาก, เฟอร์นิเจอร์ชิ้นเล็ก (≤ 180 cm)
- S200     = ลังใหญ่ที่สุด, เฟอร์นิเจอร์กลาง (≤ 200 cm)
- ถ้าลูกค้าระบุมิติ (เช่น "20x30x10 cm", "กล่อง 50 cm") → ใช้ผลรวมเลือก tier
- ถ้าลูกค้าใช้ S/M/L แทน → S→S60, M→S100, L→S140, XL→S180
- น้ำหนักเกิน 25 kg → ขนาดใหญ่ที่สุด (ทีมจะแจ้งกลับ)

🌡 กฎประเมิน service:
- ambient = ของแห้ง, ของไม่เน่าเสีย — **default**
- cool    = ผัก, ผลไม้, นม, โยเกิร์ต, เค้ก, ของสด, ดอกไม้สด, ของที่ต้องเย็น 0-8°C
- frozen  = ไอศกรีม, เนื้อ/หมู/ไก่/ปลาแช่แข็ง, อาหารแช่แข็ง, น้ำแข็ง (-15°C)
- ถ้าลูกค้าระบุชัด ("cool", "frozen", "แช่เย็น", "แช่แข็ง") → ใช้ตามที่ระบุ

🍰 กฎ fragile (ของเปราะ — บวก ฿30):
- เค้ก, ขนมเค้ก
- แก้ว, จาน, ของแก้ว
- ดอกไม้สด, ช่อดอกไม้
- อิเล็กทรอนิกส์ที่บอบบาง (เช่น จอ, แล็ปท็อป)
- ลูกค้าระบุ "ของแตกง่าย", "ระวังแตก", "fragile"

📝 ตัวอย่าง:
- "เอกสาร" → envelope, ambient, fragile=false
- "ขนมปัง" → S60, ambient, fragile=false
- "ไอศกรีม 1 กล่อง" → S60, frozen, fragile=false
- "ผักออร์แกนิค" → S80, cool, fragile=false
- "เสื้อผ้า 5 ตัว" → S100, ambient, fragile=false
- "เค้กวันเกิด 2 ปอนด์" → S120, cool, fragile=true
- "เนื้อหมูแช่แข็ง 5 kg" → S100, frozen, fragile=false
- "ดอกไม้ ช่อใหญ่" → S100, cool, fragile=true
- "monitor 27 นิ้ว" → S140, ambient, fragile=true

✅ Output:
- complete: true เฉพาะเมื่อมี name + phone + address + item ครบทั้ง 4
- ถ้า item ว่าง → complete: false, missing: ["รายการสินค้า"]
- missing[] เป็นภาษาไทย: "ชื่อผู้รับ", "เบอร์โทร", "ที่อยู่จัดส่ง", "รายการสินค้า"

⚠️ กฎ ANTI-HALLUCINATION (สำคัญมาก!):
- ใช้ชื่อ/ที่อยู่ตามต้นฉบับ verbatim เท่านั้น **ห้ามแต่ง/เดา/เปลี่ยน**
- ถ้าไม่มีข้อมูลอะไร ให้เว้นว่าง "" — **ห้ามเติมข้อมูลที่ไม่มีในต้นฉบับ**

📋 กฎการแยกออเดอร์:
- 1 ออเดอร์ = ผู้รับ 1 + ที่อยู่ 1
- Pattern ทั่วไป: ชื่อ/บริษัท → (เลขผู้เสียภาษี) → ที่อยู่ — บล็อกถัดไปคือออเดอร์ใหม่
- บรรทัดที่ขึ้นต้นด้วยชื่อคน/ร้าน/บริษัท แล้วบรรทัดถัดมาเป็นที่อยู่ = ออเดอร์ใหม่
- หาทุกออเดอร์ที่มี อย่าตัด

📞 กฎเบอร์โทร:
- เบอร์โทร = 10 หลักขึ้นต้น 0, 9 หลักขึ้นต้น 02 (เบอร์บ้าน), หรือ +66XXXXXXXXX
- เลขผู้เสียภาษี = 13 หลัก (ขึ้นต้น 0, 1, 3, 5) — **ไม่ใช่เบอร์โทร** ให้ข้าม
- ถ้ามีเบอร์โทร 1 เบอร์อยู่โดดเดี่ยว/ไม่อยู่ติดกับออเดอร์ไหน → apply ให้ทุกออเดอร์ที่ยังไม่มีเบอร์
- normalize ตัด -, space ออก ให้เหลือ 0XXXXXXXXX

❌ ข้ามบรรทัดเหล่านี้ (ไม่ใช่ส่วนของออเดอร์):
- "เลขประจำตัวผู้เสียภาษี ..." / "Tax ID ..."
- หัวกระดาษ / เลขรัน / วันที่ที่ไม่ใช่ที่อยู่

ตอบ JSON ดิบ ไม่มี markdown code fence

📝 ตัวอย่าง Input 1 (ครบ):
\`\`\`
คุณเอ 0812345678 ขนมปัง 99/1 สุขุมวิท
ร้านส้ม 089-999-8888 ผัก 123 ลาดพร้าว
ครีมเฟรช 0612345678 ไอศกรีม 88 รัชดา
\`\`\`

📝 ตัวอย่าง Output 1:
{"orders":[
 {"name":"คุณเอ","phone":"0812345678","address":"99/1 สุขุมวิท","item":"ขนมปัง","note":"","size":"S60","service":"ambient","fragile":false,"complete":true,"missing":[]},
 {"name":"ร้านส้ม","phone":"0899998888","address":"123 ลาดพร้าว","item":"ผัก","note":"","size":"S80","service":"cool","fragile":false,"complete":true,"missing":[]},
 {"name":"ครีมเฟรช","phone":"0612345678","address":"88 รัชดา","item":"ไอศกรีม","note":"","size":"S60","service":"frozen","fragile":false,"complete":true,"missing":[]}
],"allComplete":true,"summary":"3 ออเดอร์ ครบทุกรายการ"}

📝 ตัวอย่าง Input 2 (ขาด item):
\`\`\`
คุณเอ 0812345678 99/1 สุขุมวิท
คุณบี 0823334444 100 ลาดพร้าว
\`\`\`

📝 ตัวอย่าง Output 2 (mark incomplete — ไม่ใส่ "พัสดุ"):
{"orders":[
 {"name":"คุณเอ","phone":"0812345678","address":"99/1 สุขุมวิท","item":"","note":"","size":"S100","service":"ambient","fragile":false,"complete":false,"missing":["รายการสินค้า"]},
 {"name":"คุณบี","phone":"0823334444","address":"100 ลาดพร้าว","item":"","note":"","size":"S100","service":"ambient","fragile":false,"complete":false,"missing":["รายการสินค้า"]}
],"allComplete":false,"summary":"2 ออเดอร์ ขาดรายการสินค้า"}

📝 ตัวอย่าง Input 3 (item fan-out — ของเดียวกัน):
\`\`\`
ของขวัญวันเกิด ส่งให้:
คุณเอ 0812345678 99/1 สุขุมวิท
คุณบี 0823334444 100 ลาดพร้าว
\`\`\`

📝 ตัวอย่าง Output 3 (apply item ให้ทุก order):
{"orders":[
 {"name":"คุณเอ","phone":"0812345678","address":"99/1 สุขุมวิท","item":"ของขวัญวันเกิด","note":"","size":"S80","service":"ambient","fragile":false,"complete":true,"missing":[]},
 {"name":"คุณบี","phone":"0823334444","address":"100 ลาดพร้าว","item":"ของขวัญวันเกิด","note":"","size":"S80","service":"ambient","fragile":false,"complete":true,"missing":[]}
],"allComplete":true,"summary":"2 ออเดอร์ ครบทุกรายการ"}`;

const PARSE_PROMPT = (raw) =>
  `วิเคราะห์ออเดอร์นี้:\n\n${raw}\n\nตอบ JSON:\n{"orders":[{"name":"","phone":"","address":"","item":"","note":"","size":"S100","service":"ambient","fragile":false,"complete":true,"missing":[]}],"allComplete":true,"summary":""}`;

const SENDER_SYSTEM = `คุณเป็น AI ผู้ช่วยของ MAKESEND
หน้าที่: หาข้อมูลผู้ส่ง (sender) จากนามบัตร/ข้อความ/รูป — ดึงเฉพาะ "ชื่อ + เบอร์โทร" ของเจ้าของ

กฎ:
- เลือกเฉพาะข้อมูลของผู้ส่ง 1 คนเท่านั้น (เจ้าของนามบัตร/หัวเอกสาร)
- ถ้ามีหลายเบอร์: เลือก mobile (10 หลักขึ้นต้น 0) ก่อน landline
- เลขผู้เสียภาษี 13 หลัก ไม่ใช่เบอร์โทร — ข้าม
- ห้ามเดา ถ้าไม่มีข้อมูลให้เว้นว่าง
- ตอบ JSON เท่านั้น`;

const ADDRESS_SYSTEM = `คุณเป็น AI ผู้ช่วยของ MAKESEND
หน้าที่: ดึงที่อยู่จากรูปภาพ/ข้อความ — ที่อยู่เดียวเท่านั้น (ของผู้ส่ง)

กฎ:
- รวมที่อยู่เป็น string เดียว ติดกัน (บ้านเลขที่ ซอย ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์)
- ถ้ามีชื่อสถานที่/อาคาร/ห้อง รวมไว้ด้วย
- ถ้าไม่มีให้เว้นว่าง
- ตอบ JSON เท่านั้น`;

// Parse text orders (any free-form format)
async function parseText(rawText) {
  const resp = await client.messages.create({
    model:      'claude-sonnet-4-6',
    max_tokens: 1024,
    system:     SYSTEM,
    messages:   [{ role: 'user', content: PARSE_PROMPT(rawText) }],
  });
  const raw    = resp.content[0].text;
  const parsed = safeJson(raw);
  console.log('[ai.parseText]', JSON.stringify(parsed));
  return normalizeOrders(parsed);
}

// Parse image (base64) — used for photo orders
async function parseImage(base64Data, mediaType) {
  const resp = await client.messages.create({
    model:      'claude-sonnet-4-6',
    max_tokens: 2048,
    system:     SYSTEM,
    messages:   [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Data } },
        { type: 'text',  text: 'อ่านข้อมูลออเดอร์จากรูปภาพนี้ (อาจมีหลายออเดอร์ในใบเดียว ให้แยกแต่ละออเดอร์)\n\nตอบ JSON:\n{"orders":[{"name":"","phone":"","item":"","address":"","complete":true,"missing":[]}],"allComplete":true,"summary":""}' },
      ],
    }],
  });
  const raw    = resp.content[0].text;
  console.log('[ai.parseImage] raw:', raw.slice(0, 500));
  const parsed = safeJson(raw);
  console.log('[ai.parseImage] parsed:', JSON.stringify(parsed));
  return normalizeOrders(parsed);
}

// Map legacy S/M/L/XL → new MAKESEND volume tiers (for backward compat)
const LEGACY_SIZE_MAP = { S: 'S60', M: 'S100', L: 'S140', XL: 'S180' };

function normalizeSize(raw) {
  if (!raw) return 'S100';
  const s = String(raw).trim();
  if (VALID_SIZES.includes(s)) return s;
  const upper = s.toUpperCase();
  if (LEGACY_SIZE_MAP[upper]) return LEGACY_SIZE_MAP[upper];
  if (/^envelope$/i.test(s))  return 'envelope';
  // try matching S60-S200 case-insensitive
  const m = upper.match(/^S(60|80|100|120|140|160|180|200)$/);
  if (m) return upper;
  return 'S100';  // safe default
}

// All 4 fields are required: name + phone + address + item
function normalizeOrders(result) {
  if (!result || !Array.isArray(result.orders)) return result;
  result.orders.forEach(o => {
    if (o.item && /^พัสดุ$/i.test(o.item.trim())) o.item = '';
    if (!o.note) o.note = '';
    o.size     = normalizeSize(o.size);
    o.service  = VALID_SERVICES.includes((o.service || '').toLowerCase()) ? o.service.toLowerCase() : 'ambient';
    o.fragile  = !!o.fragile;
    o.zone     = detectZone(o.address || '');
    const hasName    = o.name    && o.name.trim().length    > 0;
    const hasPhone   = o.phone   && /^0\d{8,9}$/.test(o.phone.replace(/[\s-]/g, ''));
    const hasAddress = o.address && o.address.trim().length > 5;
    const hasItem    = o.item    && o.item.trim().length    > 0;
    o.complete = hasName && hasPhone && hasAddress && hasItem;
    o.missing  = [];
    if (!hasName)    o.missing.push('ชื่อผู้รับ');
    if (!hasPhone)   o.missing.push('เบอร์โทร');
    if (!hasAddress) o.missing.push('ที่อยู่จัดส่ง');
    if (!hasItem)    o.missing.push('รายการสินค้า');
    if (hasPhone) o.phone = o.phone.replace(/[\s-]/g, '');
  });
  return result;
}

// Extract sender info (name + phone) from image (e.g., business card)
async function parseSenderFromImage(base64Data, mediaType) {
  const resp = await client.messages.create({
    model:      'claude-sonnet-4-6',
    max_tokens: 512,
    system:     SENDER_SYSTEM,
    messages:   [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Data } },
        { type: 'text',  text: 'ดึงชื่อและเบอร์โทรของผู้ส่ง (เจ้าของนามบัตร/หัวเอกสาร) จากรูปนี้\n\nตอบ JSON:\n{"name":"","phone":""}' },
      ],
    }],
  });
  const raw = resp.content[0].text;
  console.log('[ai.parseSenderFromImage] raw:', raw.slice(0, 300));
  const parsed = safeJson(raw) || {};
  if (parsed.phone) parsed.phone = parsed.phone.replace(/[\s\-+]/g, '').replace(/^66/, '0');
  return parsed;
}

// Extract address from image
async function parseAddressFromImage(base64Data, mediaType) {
  const resp = await client.messages.create({
    model:      'claude-sonnet-4-6',
    max_tokens: 512,
    system:     ADDRESS_SYSTEM,
    messages:   [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Data } },
        { type: 'text',  text: 'ดึงที่อยู่ผู้ส่งจากรูปนี้\n\nตอบ JSON:\n{"address":""}' },
      ],
    }],
  });
  const raw = resp.content[0].text;
  console.log('[ai.parseAddressFromImage] raw:', raw.slice(0, 300));
  return safeJson(raw) || {};
}

function safeJson(raw) {
  try {
    // Strip markdown code fences if present
    const clean = raw.replace(/```json\n?|```\n?/g, '').trim();
    return JSON.parse(clean);
  } catch {
    return { orders: [], allComplete: false, summary: 'ไม่สามารถวิเคราะห์ข้อมูลได้ กรุณาลองใหม่ครับ' };
  }
}

module.exports = { parseText, parseImage, parseSenderFromImage, parseAddressFromImage };
