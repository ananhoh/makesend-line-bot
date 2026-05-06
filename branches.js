'use strict';

// TODO: Replace with live API call from makesend.asia/branch/
// Source: https://www.makesend.asia/branch/
const BRANCHES = [
  {
    name:    'MAKESEND สำนักงานใหญ่',
    address: 'เลขที่ 6 หมู่บ้านไพลินปาร์ค ซ.รัตนาธิเบศร์ 28 แยก 2 นนทบุรี 11000',
    hours:   'จ–ศ 08:00–18:00 · ส 09:00–13:00',
    maps:    'https://maps.app.goo.gl/makesend-hq',
  },
  {
    name:    'MAKESEND GO สุขุมวิท',
    address: 'ถ.สุขุมวิท แขวงคลองเตย เขตคลองเตย กรุงเทพฯ 10110',
    hours:   'ทุกวัน 08:00–20:00',
    maps:    'https://maps.app.goo.gl/makesend-sukhumvit',
  },
  {
    name:    'MAKESEND GO ลาดพร้าว',
    address: 'ถ.ลาดพร้าว แขวงจอมพล เขตจตุจักร กรุงเทพฯ 10900',
    hours:   'ทุกวัน 08:00–20:00',
    maps:    'https://maps.app.goo.gl/makesend-ladprao',
  },
  {
    name:    'MAKESEND GO รัชดาภิเษก',
    address: 'ถ.รัชดาภิเษก แขวงห้วยขวาง เขตห้วยขวาง กรุงเทพฯ 10310',
    hours:   'ทุกวัน 08:00–20:00',
    maps:    'https://maps.app.goo.gl/makesend-ratchada',
  },
  {
    name:    'ShipSmile เซ็นทรัลพระราม 9',
    address: 'เซ็นทรัลพระราม 9 ชั้น G ถ.พระราม 9 เขตห้วยขวาง กรุงเทพฯ 10310',
    hours:   'ทุกวัน 10:00–22:00',
    maps:    'https://maps.app.goo.gl/shipsmile-rama9',
  },
];

module.exports = { BRANCHES };
