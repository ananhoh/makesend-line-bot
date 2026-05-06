'use strict';

// Parses free-text orders in format: ชื่อ / เบอร์ / สินค้า / ที่อยู่
// Each line = one order. Separator can be / | or ,
function parseTextOrders(raw) {
  const orders = [];
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);

  for (const line of lines) {
    const parts = line.split(/[\/|]/).map(s => s.trim());
    if (parts.length >= 4) {
      orders.push({
        name:    parts[0],
        phone:   parts[1],
        item:    parts[2],
        address: parts.slice(3).join(' ').trim(),
        valid:   /^0[0-9]{8,9}$/.test(parts[1].replace(/[-\s]/g, '')),
      });
    } else if (parts.length > 0 && parts[0]) {
      // Incomplete line — flag it
      orders.push({ raw: line, valid: false, incomplete: true });
    }
  }
  return orders;
}

module.exports = { parseTextOrders };
