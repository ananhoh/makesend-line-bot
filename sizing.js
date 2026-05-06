'use strict';

/**
 * Item sizing — fallback keyword inference.
 *
 * AI in ai.js handles primary size/service classification. This module is the
 * safety net when AI returns blank/invalid values. Future direction:
 *   - Image-based dimension estimation (CV model)
 *   - Weight inference from item NLP
 *   - User shipping history
 *
 * Sizes follow MAKESEND volume buckets (W+L+H sum):
 *   envelope (docs only) | S60 | S80 | S100 | S120 | S140 | S160 | S180 | S200
 */

const FROZEN_KEYWORDS = [
  'ไอศกรีม', 'ไอติม', 'ice cream', 'frozen', 'แช่แข็ง', 'น้ำแข็ง',
  'เนื้อแช่แข็ง', 'หมูแช่แข็ง', 'ไก่แช่แข็ง', 'ปลาแช่แข็ง',
  'อาหารแช่แข็ง',
];

const COOL_KEYWORDS = [
  'ผัก', 'ผลไม้', 'นม', 'โยเกิร์ต', 'เค้ก', 'ของสด', 'ดอกไม้สด', 'ช่อดอกไม้',
  'แช่เย็น', 'cool', 'chilled', 'อาหารสด', 'น้ำผลไม้', 'ครีม',
  'ขนมเค้ก', 'ขนมเย็น',
];

const FRAGILE_KEYWORDS = [
  'เค้ก', 'แก้ว', 'จาน', 'ดอกไม้สด', 'ช่อดอกไม้',
  'ของแตกง่าย', 'ระวังแตก', 'fragile', 'broken',
  'monitor', 'จอ', 'แล็ปท็อป', 'laptop',
];

// Size keyword groups (rough)
const ENVELOPE_KEYWORDS = ['เอกสาร', 'จดหมาย', 'document', 'certificate', 'ใบรับรอง', 'สัญญา'];
const S60_KEYWORDS  = ['ขนม', 'เครื่องประดับ', 'แหวน', 'ต่างหู', 'ลังเล็ก', 'ซอง'];
const S80_KEYWORDS  = ['หนังสือ', 'เสื้อผ้า', 'ของขวัญ', 'รองเท้า'];
const S100_KEYWORDS = ['tablet', 'เค้ก 1 ปอนด์', 'อาหารกล่อง'];
const S120_KEYWORDS = ['เค้ก 2 ปอนด์', 'เค้ก 3 ปอนด์', 'อุปกรณ์เล็ก'];
const S140_KEYWORDS = ['monitor', 'จอ', 'printer', 'เครื่องพิมพ์', 'กระเป๋ากลาง'];
const S160_KEYWORDS = ['กระเป๋าเดินทาง', 'suitcase', 'เครื่องใช้ไฟฟ้า'];
const S180_KEYWORDS = ['กระเป๋าใหญ่', 'ลังใหญ่'];
const S200_KEYWORDS = ['เฟอร์นิเจอร์', 'ตู้', 'โต๊ะ', 'เตียง'];

function lowercased(s) { return (s || '').toLowerCase(); }
function matchAny(item, keywords) {
  const lower = lowercased(item);
  return keywords.some(k => lower.includes(k.toLowerCase()));
}

function inferFromKeywords(item) {
  if (!item) return { size: null, service: null, fragile: null };

  let service = null;
  if (matchAny(item, FROZEN_KEYWORDS))     service = 'frozen';
  else if (matchAny(item, COOL_KEYWORDS))  service = 'cool';

  let size = null;
  if (matchAny(item, ENVELOPE_KEYWORDS)) size = 'envelope';
  else if (matchAny(item, S200_KEYWORDS)) size = 'S200';
  else if (matchAny(item, S180_KEYWORDS)) size = 'S180';
  else if (matchAny(item, S160_KEYWORDS)) size = 'S160';
  else if (matchAny(item, S140_KEYWORDS)) size = 'S140';
  else if (matchAny(item, S120_KEYWORDS)) size = 'S120';
  else if (matchAny(item, S100_KEYWORDS)) size = 'S100';
  else if (matchAny(item, S80_KEYWORDS))  size = 'S80';
  else if (matchAny(item, S60_KEYWORDS))  size = 'S60';

  const fragile = matchAny(item, FRAGILE_KEYWORDS) ? true : null;

  return { size, service, fragile };
}

/**
 * Apply fallback if any field is missing. Mutates and returns the recipient.
 * Default size: S100 (mid-range, conservative)
 * Default service: ambient
 * Default fragile: false
 */
function ensureSizing(recipient) {
  const inferred = inferFromKeywords(recipient.item || '');
  if (!recipient.size)    recipient.size    = inferred.size    || 'S100';
  if (!recipient.service) recipient.service = inferred.service || 'ambient';
  if (recipient.fragile === undefined || recipient.fragile === null) {
    recipient.fragile = inferred.fragile === true;
  }
  return recipient;
}

module.exports = { inferFromKeywords, ensureSizing };
