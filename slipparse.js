/* Reads the text of a Thai bank-transfer slip (from OCR) and pulls out what we need. */
(function (root) {
  'use strict';

  var TH = '\u0E00-\u0E7F';
  var MONTHS = {
    'มค': 0, 'มกราคม': 0, 'กพ': 1, 'กุมภาพันธ์': 1, 'มีค': 2, 'มีนาคม': 2, 'เมย': 3, 'เมษายน': 3,
    'พค': 4, 'พฤษภาคม': 4, 'มิย': 5, 'มิถุนายน': 5, 'กค': 6, 'กรกฎาคม': 6, 'สค': 7, 'สิงหาคม': 7,
    'กย': 8, 'กันยายน': 8, 'ตค': 9, 'ตุลาคม': 9, 'พย': 10, 'พฤศจิกายน': 10, 'ธค': 11, 'ธันวาคม': 11,
    'jan': 0, 'feb': 1, 'mar': 2, 'apr': 3, 'may': 4, 'jun': 5, 'jul': 6, 'aug': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dec': 11
  };

  /** Thai OCR often puts spaces between Thai letters: join them, keep other spaces. */
  function joinThai(s) {
    return s.replace(new RegExp('([' + TH + '])[ \\t]+(?=[' + TH + '])', 'g'), '$1');
  }
  function clean(text) {
    return String(text || '').replace(/\r/g, '').split('\n')
      .map(function (l) {
        l = l.replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, '$1\u0E33')      // OCR writes ำ as ํ + า
             .replace(/\u0E32\u0E4D/g, '\u0E33');
        return joinThai(l).replace(/[ \t]+/g, ' ').replace(/[|]/g, ' ').trim();
      })
      .filter(function (l) { return l.length > 0; });
  }

  var SLIP_WORDS = /โอนเงิน|โอน.ิน|โอนสำเร็จ|ทำรายการสำเร็จ|รายการสำเร็จ|สำเร็|จำนวนเงิน|จ.?านวน|อ.?.?างอิง|ค่าธรรมเนียม|เลขที่รายการ|รหัสอ้างอิง|เลขที่อ้างอิง|รหัสรายการ|ชำระเงิน|จ่ายบิล|ชำระบิล|พร้อมเพย์|transfer|successful|success|amount|fee|ref|promptpay|payment|บาท|thb/gi;
  var EXCLUDE = /ค่าธรรมเนียม|fee|คงเหลือ|balance|available|วงเงิน/i;
  var LABEL_AMT = /จำนวนเงิน|จ.?.?านวน|amount|ยอดเงิน|ยอดชำระ|ยอดโอน|ยอดรวม|total|ราคา/i;
  var MONEY = /(?:฿\s*)?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?![\d])(?!\.\d)/g;

  function moneyIn(line) {
    var out = [], m;
    MONEY.lastIndex = 0;
    while ((m = MONEY.exec(line))) {
      var before = line.slice(0, m.index);
      if (/[\d.,]$/.test(before) && !/฿\s*$/.test(before)) continue;     // part of a longer number/date
      var v = parseFloat(m[1].replace(/,/g, '') + '.' + m[2]);
      var after = line.slice(m.index + m[0].length);
      var unit = /^\s*(บาท|thb|baht)/i.test(after) || /฿/.test(m[0]) || /(thb|฿)\s*$/i.test(before);
      out.push({ v: v, unit: unit });
    }
    return out;
  }

  function findAmount(lines) {
    var cands = [];
    lines.forEach(function (l, i) {
      if (EXCLUDE.test(l)) return;
      var found = moneyIn(l);
      var labelled = LABEL_AMT.test(l);
      if (!found.length && labelled && i + 1 < lines.length && !EXCLUDE.test(lines[i + 1])) {
        moneyIn(lines[i + 1]).forEach(function (f) { cands.push({ v: f.v, score: 3 + (f.unit ? 2 : 0) }); });
      }
      found.forEach(function (f) {
        var prevLabel = i > 0 && LABEL_AMT.test(lines[i - 1]) && !moneyIn(lines[i - 1]).length;
        cands.push({ v: f.v, score: (labelled || prevLabel ? 3 : 0) + (f.unit ? 2 : 0) });
      });
    });
    cands = cands.filter(function (c) { return c.v > 0 && c.v < 10000000; });
    if (!cands.length) return 0;
    cands.sort(function (a, b) { return b.score - a.score || b.v - a.v; });
    return cands[0].v;
  }

  var PAYEE_LABEL = /^(ไปยัง|ถึง|to|ผู้รับเงิน|ผู้รับ|ชื่อผู้รับ|ชื่อบัญชีผู้รับ|บัญชีปลายทาง|โอนให้|ร้านค้า|merchant|biller|ชำระให้|ผู้ให้บริการ)\s*[:：]?\s*/i;
  var NAME_START = /^(นาย|นางสาว|นาง|น\.ส\.?|นส\.?|ด\.ช\.?|ด\.ญ\.?|mr\.?|mrs\.?|ms\.?|miss|บจก\.?|บริษัท|หจก\.?|บมจ\.?|ร้าน|company|co\.)/i;
  var NOISE = /^(จาก|from|ธนาคาร|bank|บัญชี|account|เลขที่|ref|วันที่|date|เวลา|time|จำนวน|amount|ค่าธรรมเนียม|fee|สแกน|scan|บันทึกช่วยจำ|memo|note|โอนเงินสำเร็จ|ทำรายการสำเร็จ)/i;

  function tidyName(s) {
    return s.replace(/[xX*•\d][-xX*•\d]{5,}/g, ' ')               // masked account numbers
      .replace(/\b(kbank|scb|ktb|bbl|bay|ttb|gsb|kplus|k plus)\b/gi, ' ')
      .replace(/(ธนาคาร\S*|กสิกรไทย|ไทยพาณิชย์|กรุงไทย|กรุงเทพ|กรุงศรี\S*|ทหารไทยธนชาต|ออมสิน|พร้อมเพย์)/g, ' ')
      .replace(/[:：>›»]+/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|บจก\.|หจก\.|บมจ\.|ร้าน)\s*/, '$1 ').slice(0, 40);
  }

  function findPayee(lines, myNames) {
    var mine = (myNames || []).map(key);
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(PAYEE_LABEL);
      if (m) {
        var rest = tidyName(lines[i].slice(m[0].length));
        if (rest.length >= 2) return { payee: rest };
        for (var j = i + 1; j < Math.min(lines.length, i + 3); j++) {
          var n = tidyName(lines[j]);
          if (n.length >= 2 && !NOISE.test(n)) return { payee: n };
        }
      }
    }
    var names = lines.filter(function (l) { return NAME_START.test(l.replace(/\s+/g, '')) || NAME_START.test(l); })
      .map(tidyName).filter(function (n) { return n.length >= 3; });
    if (names.length >= 2) return { payee: names[names.length - 1], sender: names[0] };
    if (names.length === 1 && mine.indexOf(key(names[0])) < 0) return { payee: names[0] };
    return { payee: '' };
  }

  function findRef(lines) {
    var lab = /(เลขที่รายการ|(?:รหัส|เลขที่|หมายเลข)\S{0,2}อ\S{0,2}างอิง|รหัสรายการ|ref(?:erence)?\.?\s*(?:no|id|code)?\.?|transaction\s*(?:id|no)\.?)\s*[:：]?\s*([A-Za-z0-9]{8,})/i;
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(lab);
      if (m) return m[2];
    }
    for (i = 0; i < lines.length; i++) {
      var t = lines[i].match(/\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{12,}\b/) || lines[i].match(/\b\d{15,}\b/);
      if (t) return t[0];
    }
    return '';
  }

  /** Returns a Date (local) or null. Accepts "17 ธ.ค. 69", "17 ธ.ค. 2569", "17 Dec 2026", "17/12/2569". */
  function findDate(lines) {
    var text = lines.join('\n');
    var re = new RegExp('(\\d{1,2})\\s*([' + TH + '.]{2,12}|[A-Za-z]{3,9})\\.?\\s*(\\d{2,4})(?:[^\\d\\n]{0,12}(\\d{1,2})[:.](\\d{2}))?', 'g');
    var m, d, mo, y, hh = 12, mm = 0;
    while ((m = re.exec(text))) {
      var k = m[2].replace(/[.\s]/g, '').toLowerCase();
      if (/[a-z]/.test(k)) k = k.slice(0, 3);
      if (MONTHS.hasOwnProperty(k)) { d = +m[1]; mo = MONTHS[k]; y = +m[3]; if (m[4]) { hh = +m[4]; mm = +m[5]; } break; }
    }
    if (mo === undefined) {
      m = text.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:[^\d\n]{0,12}(\d{1,2})[:.](\d{2}))?/);
      if (m) { d = +m[1]; mo = +m[2] - 1; y = +m[3]; if (m[4]) { hh = +m[4]; mm = +m[5]; } }
    }
    if (mo === undefined || !(d >= 1 && d <= 31) || mo < 0 || mo > 11) return null;
    if (y < 100) y = y >= 40 ? 2500 + y - 543 : 2000 + y;   // 69 -> 2569 BE -> 2026
    if (y > 2400) y -= 543;
    if (hh > 23 || mm > 59) { hh = 12; mm = 0; }
    var dt = new Date(y, mo, d, hh, mm);
    return isNaN(dt) ? null : dt;
  }

  function key(name) {
    return String(name || '').toLowerCase()
      .replace(/^(นาย|นางสาว|นาง|น\.?ส\.?|ด\.?ช\.?|ด\.?ญ\.?|mr\.?|mrs\.?|ms\.?|miss)\s*/i, '')
      .replace(/[^a-z0-9\u0E00-\u0E7F]/g, '').slice(0, 24);
  }

  /** keyword rules -> default category names */
  var RULES = [
    ['ค่าน้ำไฟ', /การไฟฟ้า|\bpea\b|\bmea\b|การประปา|ประปา|\bpwa\b|\bmwa\b|ค่าไฟ|ค่าน้ำประปา/],
    ['โทรศัพท์', /advanced ?info|แอดวานซ์|\bais\b|true ?move|true ?online|ทรูมูฟ|ทรูออนไลน์|\bdtac\b|ดีแทค|\b3bb\b|triple ?t|ทริปเปิลที|nt broadband|โทรคมนาคม|อินเทอร์เน็ต|internet|ค่าโทรศัพท์|เติมเงินมือถือ/],
    ['อาหาร', /grab ?food|line ?man|ไลน์แมน|foodpanda|robinhood|shopee ?food|ร้านอาหาร|ก.?วยเต.{0,2}ยว|ข้าวมัน|ข้าวแกง|หมูกระทะ|ชาบู|สุกี้|กาแฟ|คาเฟ่|\bcafe\b|coffee|starbucks|kfc|mcdonald|\bmk\b|bakery|เบเกอรี่|ส้มตำ|ร้านข้าว|ภัตตาคาร|ครัว/],
    ['เดินทาง', /\bbts\b|\bmrt\b|รถไฟฟ้า|\bptt\b|ปตท|shell|เชลล์|bangchak|บางจาก|caltex|คาลเท็กซ์|esso|เอสโซ่|ทางด่วน|easy ?pass|m-?flow|น้ำมัน|แท็กซี่|taxi|\bbolt\b|\bgrab\b|แกร็บ|airasia|แอร์เอเชีย|nok ?air|นกแอร์|thai lion|vietjet|ขนส่ง|รถทัวร์|การรถไฟ/],
    ['ของใช้', /7-?eleven|seven ?eleven|เซเว่น|ซีพี ?ออลล์|cp ?all|family ?mart|แฟมิลี่มาร์ท|lawson|ลอว์สัน|watsons|วัตสัน|\bboots\b|go ?fresh|mini ?big ?c/],
    ['ช้อปปิ้ง', /shopee|ช้อปปี้|lazada|ลาซาด้า|tiktok|central|เซ็นทรัล|robinson|โรบินสัน|the mall|เดอะมอลล์|big ?c|บิ๊กซี|lotus|โลตัส|\btops\b|ท็อปส์|makro|แม็คโคร|uniqlo|ikea|homepro|โฮมโปร|power ?buy/],
    ['สุขภาพ', /โรงพยาบาล|hospital|คลินิก|clinic|ร้านยา|เภสัช|pharmacy|ทันตกรรม|dental|\bรพ\./],
    ['บันเทิง', /major|เมเจอร์|sf ?cinema|เอสเอฟ|netflix|spotify|youtube|disney|steam|playstation|nintendo|cinema|โรงภาพยนตร์|คอนเสิร์ต|ticket/],
    ['การศึกษา', /มหาวิทยาลัย|university|โรงเรียน|school|กยศ|กองทุนเงินให้กู้ยืม|ค่าเทอม|tuition|academy|กวดวิชา/],
    ['ที่พัก', /หอพัก|อพาร์ท|apartment|คอนโด|condo|นิติบุคคล|ค่าเช่า|แมนชั่น|mansion|residence|เรสซิเดนซ์|ค่าห้อง/]
  ];

  /** cats: list of existing expense category names; learned: {payeeKey: cat} */
  function categorize(info, cats, learned) {
    var has = function (c) { return cats.indexOf(c) >= 0; };
    var k = key(info.payee);
    if (k && learned && learned[k] && has(learned[k])) return { cat: learned[k], how: 'learned' };
    var low = (info.payee + '\n' + info.text).toLowerCase();
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i][1].test(low) && has(RULES[i][0])) return { cat: RULES[i][0], how: 'keyword' };
    }
    return { cat: '', how: '' };
  }

  function parse(text, opts) {
    opts = opts || {};
    var lines = clean(text);
    var joined = lines.join('\n');
    var hits = (joined.match(SLIP_WORDS) || []).length;
    var amount = findAmount(lines);
    var p = findPayee(lines, opts.myNames);
    return {
      isSlip: (amount > 0 && hits >= 1) || hits >= 3,
      hits: hits,
      amount: amount,
      payee: p.payee,
      sender: p.sender || '',
      ref: findRef(lines),
      date: findDate(lines),
      text: joined
    };
  }

  root.SlipParse = { parse: parse, categorize: categorize, key: key, clean: clean };
})(typeof window !== 'undefined' ? window : this);
