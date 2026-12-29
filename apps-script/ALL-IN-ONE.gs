/* ═══════════════════════════════════════════════════════════════════
   AssignCheck V2 — รวมทุกไฟล์ไว้ในไฟล์เดียว (วางครั้งเดียวจบ)
   ───────────────────────────────────────────────────────────────────
   วิธีใช้
     1. เปิด Google Sheet → เมนู "ส่วนขยาย (Extensions) → Apps Script"
     2. ลบโค้ดเดิมใน Code.gs ให้หมด แล้ววางไฟล์นี้ทั้งไฟล์
     3. กดบันทึก (Ctrl+S)
     4. กลับไปที่ Sheet แล้วรีเฟรชหน้า → จะเห็นเมนู "📗 AssignCheck"
     5. กดเมนู 📗 AssignCheck → 🚀 ติดตั้ง / ซ่อมแซมโครงสร้าง

   ⚠️ ไฟล์นี้สร้างจากการรวมไฟล์ในโฟลเดอร์ apps-script/ อัตโนมัติ
      ถ้าจะแก้โค้ด ให้แก้ที่ไฟล์ต้นทางแล้วรันใหม่: node tools/bundle.mjs
   ═══════════════════════════════════════════════════════════════════ */


/* ══════ 00_Constants.gs ══════ */

/**
 * AssignCheck V2 — ค่าคงที่และตัวช่วยพื้นฐาน
 * ระบบเก็บข้อมูล: Google Sheet ไฟล์เดียว, 1 ห้อง-วิชา = 1 แท็บ
 */

// ── เวอร์ชัน ────────────────────────────────────────────────
// ⚠️ ต้องตรงกับ APP_VERSION ใน js/version.js
//    ถ้าเลขไม่ตรง หน้าเว็บจะขึ้นแถบเตือนให้ผู้ใช้อัปเดต/Deploy ใหม่
var SERVER_VERSION = '2.21.1';

// ── ชื่อแท็บระบบ ────────────────────────────────────────────
var SHEET_CONFIG  = '⚙️ ตั้งค่า';
var SHEET_CLASSES = '🏫 ห้องเรียน';
var SHEET_HELP    = '📖 วิธีใช้';

// ── โครงแถวของแท็บห้องเรียน ────────────────────────────────
var R_TITLE = 1;   // แถวหัวเรื่อง (คนอ่าน)
var R_META  = 2;   // แถวข้อมูลระบบ (ซ่อน)
var R_GROUP = 3;   // แถวหัวกลุ่ม สีพื้น (คนอ่าน)
var R_KEY   = 4;   // แถวรหัสคอลัมน์ (ซ่อน)
var R_LABEL = 5;   // แถวชื่อคอลัมน์ (คนอ่าน)
var R_MAX   = 6;   // แถวคะแนนเต็ม (คนอ่าน)
var R_PASS  = 7;   // แถวเกณฑ์ผ่าน (คนอ่าน) — ว่าง = ไม่ตั้งเกณฑ์
var R_DATA  = 8;   // แถวแรกของข้อมูลนักเรียน

/* ⚠️ R_PASS เพิ่มเข้ามาทีหลัง (ชีตรุ่นก่อนหน้าไม่มีแถวนี้ ข้อมูลนักเรียนเริ่มที่แถว 7)
 *    ตัวอ่านรองรับทั้ง 2 แบบ ส่วนคำสั่งที่เขียนจะอัปโครงให้เองก่อนเสมอ
 *    ดู hasPassRow_ / ensureLayout_ ใน 02_ClassSheet.gs */

var C_NO   = 1;    // A เลขที่
var C_SID  = 2;    // B เลขประจำตัว
var C_NAME = 3;    // C ชื่อ-นามสกุล
var C_FIRST = 4;   // D คอลัมน์ข้อมูลแรก

// ── ลำดับบล็อกซ้าย → ขวา ───────────────────────────────────
// kind|half ใช้เป็นตัวจัดลำดับ คอลัมน์ใหม่จะถูกแทรกท้ายบล็อกของตัวเอง
var BLOCKS = [
  { kind: 'ATT',  half: 1, title: '🕐 เช็คชื่อ · ก่อนกลางภาค',        color: '#d7e3fc', bucket: 'att1'  },
  { kind: 'WORK', half: 1, title: '📝 ส่งงาน · ก่อนกลางภาค',          color: '#d4edda', bucket: 'work1' },
  { kind: 'QUIZ', half: 1, title: '✍️ สอบเก็บคะแนน · ก่อนกลางภาค',   color: '#fff3cd', bucket: 'quiz1' },
  { kind: 'MID',  half: 1, title: '📄 สอบกลางภาค',                    color: '#f8d7da', bucket: 'mid'   },
  { kind: 'ATT',  half: 2, title: '🕐 เช็คชื่อ · หลังกลางภาค',        color: '#c9d9fa', bucket: 'att2'  },
  { kind: 'WORK', half: 2, title: '📝 ส่งงาน · หลังกลางภาค',          color: '#c3e6cb', bucket: 'work2' },
  { kind: 'QUIZ', half: 2, title: '✍️ สอบเก็บคะแนน · หลังกลางภาค',   color: '#ffeaa7', bucket: 'quiz2' },
  { kind: 'FIN',  half: 2, title: '📕 สอบปลายภาค',                    color: '#f5c6cb', bucket: 'fin'   },
  { kind: 'SUM',  half: 0, title: '📊 สรุปคะแนนสำหรับกรอก SGS',       color: '#e2d4f7', bucket: null    }
];

// คอลัมน์ในบล็อกสรุป (เรียงตามลำดับคอลัมน์จริงในหน้า SGS)
var SUM_COLS = [
  { key: 'SUM|0|work1', label: 'SGS ช่อง 1\nส่งงาน',        max: 10  },
  { key: 'SUM|0|quiz1', label: 'SGS ช่อง 2\nสอบเก็บคะแนน',  max: 10  },
  { key: 'SUM|0|att1',  label: 'SGS ช่อง 3\nเข้าเรียน',      max: 5   },
  { key: 'SUM|0|mid',   label: 'SGS กลางภาค',                max: 20  },
  { key: 'SUM|0|work2', label: 'SGS ช่อง 10\nส่งงาน',        max: 10  },
  { key: 'SUM|0|quiz2', label: 'SGS ช่อง 11\nสอบเก็บคะแนน',  max: 10  },
  { key: 'SUM|0|att2',  label: 'SGS ช่อง 12\nเข้าเรียน',      max: 5   },
  { key: 'SUM|0|fin',   label: 'SGS ปลายภาค',                max: 30  },
  { key: 'SUM|0|total', label: 'รวม',                         max: 100 },
  { key: 'SUM|0|grade', label: 'เกรด',                        max: ''  },
  { key: 'SUM|0|pct',   label: '% เวลาเรียน',                 max: ''  },
  { key: 'SUM|0|flag',  label: 'หมายเหตุ',                    max: ''  }
];

// ── รหัสสถานะการเข้าเรียน (เก็บในชีตเป็นตัวอักษรไทยตัวเดียว) ──
var ATT_CODES = ['ม', 'ส', 'ล', 'ข'];   // มา / สาย / ลา / ขาด
var ATT_NAMES = { 'ม': 'มา', 'ส': 'สาย', 'ล': 'ลา', 'ข': 'ขาด' };

// ── รหัสสถานะการส่งงาน (บันทึกคู่กับคะแนนในเซลล์เดียว) ─────
//   เซลล์ว่าง = ยังไม่ตรวจ (งานส่งที่เริ่มตรวจแล้ว = ไม่ส่ง · blankMissCols_) | 'x' = ไม่ส่ง | '8' = ส่ง ได้ 8 | 'L8' = ส่งช้า ได้ 8
//   'R15/6' = สอบซ่อมได้ 15 · ครั้งแรกได้ 6 ('R15/x' = ครั้งแรกขาดสอบ) — คิดคะแนนด้วย 15
var NOT_SUBMITTED = 'x';
var LATE_PREFIX   = 'L';
var RETAKE_RE_    = /^r\s*(\d+(?:\.\d+)?)\s*\/\s*(x|\d+(?:\.\d+)?)$/i;

/** อ่านค่าในช่องเช็คงาน — ต้องตรงกับ parseWork ใน js/score.js (test/parity.mjs คุมไว้) */
function parseWork_(raw) {
  var s = (raw === undefined || raw === null) ? '' : String(raw).trim();
  if (s === '') return { status: 'none', score: 0 };
  if (s.toLowerCase() === NOT_SUBMITTED) return { status: 'miss', score: 0 };
  var rt = RETAKE_RE_.exec(s);
  if (rt) {
    return { status: 'ok', score: Number(rt[1]), retake: true,
      orig: rt[2].toLowerCase() === NOT_SUBMITTED ? null : Number(rt[2]) };
  }
  var late = /^l/i.test(s);
  var n = Number(late ? s.slice(1) : s);
  if (isNaN(n)) return { status: 'none', score: 0 };
  return { status: late ? 'late' : 'ok', score: n };
}

// ── ค่าตั้งต้นของ ⚙️ ตั้งค่า ────────────────────────────────
var CONFIG_DEFAULTS = [
  ['หมวด', 'คีย์', 'ค่า', 'คำอธิบาย'],
  ['ทั่วไป', 'year',        '2568', 'ปีการศึกษา'],
  ['ทั่วไป', 'term',        '1',    'ภาคเรียนที่'],
  ['ทั่วไป', 'teacher',     '',     'ชื่อครูผู้สอน'],
  ['ทั่วไป', 'apiKey',      '',     'รหัสลับสำรองสำหรับเชื่อมเว็บแอป (สร้างอัตโนมัติ ห้ามเผยแพร่)'],
  ['บัญชี Google', 'oauth_client_id', '', 'OAuth Client ID สำหรับปุ่ม "เข้าสู่ระบบด้วย Google" (เปิดเผยได้ ไม่ใช่ความลับ)'],
  ['บัญชี Google', 'allowed_emails',  '', 'อีเมลที่อนุญาต คั่นด้วยจุลภาค — เว้นว่าง = เฉพาะเจ้าของไฟล์นี้'],
  ['ทั่วไป', 'mid_date',    '',     'วันสอบกลางภาค (YYYY-MM-DD) — ใช้เดาว่าวันที่เช็คชื่ออยู่ช่วงก่อนหรือหลังกลางภาค'],
  ['ทั่วไป', 'student_portal', 'on', 'หน้าให้นักเรียนดูผลตัวเอง: on = เปิด | off = ปิด'],
  ['ทั่วไป', 'student_summary', 'off', 'หน้าสรุปผลภาคเรียน (คะแนนรวม + เกรด) ให้นักเรียนดู: on = เปิด | off = ปิด (ดูคะแนนรายชิ้นได้ตามปกติ)'],
  ['ทั่วไป', 'student_mid',     'on',  'คะแนนสอบกลางภาคให้นักเรียนเห็น: on = เปิด | off = ปิด (ปิดแล้วคะแนนสะสมไม่รวมส่วนนี้ และเกรดขึ้นว่า "รอ")'],
  ['ทั่วไป', 'student_fin',     'on',  'คะแนนสอบปลายภาคให้นักเรียนเห็น: on = เปิด | off = ปิด (ปิดแล้วคะแนนสะสมไม่รวมส่วนนี้ และเกรดขึ้นว่า "รอ")'],
  ['ทั่วไป', 'timetable',      '',   'ตารางสอน — ตั้งจากในแอป (⚙️ ตั้งค่า → การเช็คชื่อ → ตารางสอน) ไม่ต้องแก้ช่องนี้เอง'],

  ['น้ำหนักคะแนน', 'w_work1', '10', 'ส่งงาน ก่อนกลางภาค → SGS ช่อง 1'],
  ['น้ำหนักคะแนน', 'w_quiz1', '10', 'สอบเก็บคะแนน ก่อนกลางภาค → SGS ช่อง 2'],
  ['น้ำหนักคะแนน', 'w_att1',  '5',  'เข้าเรียน ก่อนกลางภาค → SGS ช่อง 3'],
  ['น้ำหนักคะแนน', 'w_mid',   '20', 'สอบกลางภาค → SGS กลางภาค'],
  ['น้ำหนักคะแนน', 'w_work2', '10', 'ส่งงาน หลังกลางภาค → SGS ช่อง 10'],
  ['น้ำหนักคะแนน', 'w_quiz2', '10', 'สอบเก็บคะแนน หลังกลางภาค → SGS ช่อง 11'],
  ['น้ำหนักคะแนน', 'w_att2',  '5',  'เข้าเรียน หลังกลางภาค → SGS ช่อง 12'],
  ['น้ำหนักคะแนน', 'w_fin',   '30', 'สอบปลายภาค → SGS ปลายภาค'],

  ['การเข้าเรียน', 'att_mode',   'ratio', 'ratio = คิดตามสัดส่วน | deduct = หักคะแนนจากเต็ม'],
  ['การเข้าเรียน', 'att_w_มา',   '1',    'โหมด ratio: น้ำหนักเมื่อ "มา"'],
  ['การเข้าเรียน', 'att_w_สาย',  '0.5',  'โหมด ratio: น้ำหนักเมื่อ "สาย"'],
  ['การเข้าเรียน', 'att_w_ลา',   '1',    'โหมด ratio: น้ำหนักเมื่อ "ลา"'],
  ['การเข้าเรียน', 'att_w_ขาด',  '0',    'โหมด ratio: น้ำหนักเมื่อ "ขาด"'],
  ['การเข้าเรียน', 'att_d_สาย',  '0.25', 'โหมด deduct: หักกี่คะแนนต่อการมาสาย 1 คาบ'],
  ['การเข้าเรียน', 'att_d_ลา',   '0',    'โหมด deduct: หักกี่คะแนนต่อการลา 1 คาบ'],
  ['การเข้าเรียน', 'att_d_ขาด',  '0.5',  'โหมด deduct: หักกี่คะแนนต่อการขาด 1 คาบ'],
  ['การเข้าเรียน', 'att_min_pct','80',   'เวลาเรียนขั้นต่ำ (%) ถ้าต่ำกว่านี้ติดธง "มส"'],
  ['การเข้าเรียน', 'att_count_ลา','TRUE','นับ "ลา" เป็นเวลาเรียนในการคิด % หรือไม่'],

  ['การให้คะแนน', 'ungraded_mode', 'ignore', 'ช่องว่างของข้อสอบ และของงานที่ยังไม่ได้ตรวจใครเลย: ignore = ไม่นำมาคิด | zero = นับเป็น 0 คะแนน (งานที่เริ่มตรวจแล้ว ช่องว่าง = ไม่ส่ง นับ 0 เสมอ)'],
  ['การให้คะแนน', 'pass_default_pct', '', 'เกณฑ์ผ่านตั้งต้น (% ของคะแนนเต็ม) ใช้กับรายการที่ไม่ได้ตั้งเกณฑ์เอง — เว้นว่าง = ตรวจเฉพาะรายการที่ตั้งเกณฑ์ไว้'],
  ['การให้คะแนน', 'late_penalty_pct', '0', 'ส่งช้าหักกี่ % ของคะแนนเต็ม (0 = ไม่หัก) ระบบหักให้ตอนกดปุ่ม "ส่งช้า"'],

  ['การปัดเศษ', 'round_digits', '0',    'ทศนิยมของคะแนนสรุป (0, 1 หรือ 2)'],
  ['การปัดเศษ', 'round_mode',   'half', 'half = ปัดครึ่งขึ้น | up = ปัดขึ้น | down = ปัดลง'],

  ['เกรด', 'grade_cuts', '80:4, 75:3.5, 70:3, 65:2.5, 60:2, 55:1.5, 50:1, 0:0', 'เกณฑ์คะแนนรวม:เกรด']
];

// ── ตัวช่วยทั่วไป ───────────────────────────────────────────
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function uid_(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, '').substring(0, 8);
}

function blockIndex_(kind, half) {
  for (var i = 0; i < BLOCKS.length; i++) {
    if (BLOCKS[i].kind === kind && (BLOCKS[i].kind === 'SUM' || BLOCKS[i].half === half)) return i;
  }
  return -1;
}

/** แยกรหัสคอลัมน์ "KIND|HALF|ID" */
function parseKey_(key) {
  if (!key) return null;
  var p = String(key).split('|');
  if (p.length < 3) return null;
  return { kind: p[0], half: Number(p[1]), id: p.slice(2).join('|'), key: String(key) };
}

function makeKey_(kind, half, id) { return kind + '|' + half + '|' + id; }

/** แปลง id ของคาบเรียน "20260807-2" → { date:'2026-08-07', period:2 } */
function parseAttId_(id) {
  var m = String(id).match(/^(\d{4})(\d{2})(\d{2})-(\d+)$/);
  if (!m) return null;
  return { date: m[1] + '-' + m[2] + '-' + m[3], period: Number(m[4]) };
}

/** คาบแรกของวันแสดงแค่วันที่ · คาบที่ 2 ขึ้นไปค่อยบอกเลขคาบ */
function attLabel_(id) {
  var a = parseAttId_(id);
  if (!a) return id;
  var d = a.date.split('-');
  return d[2] + '/' + d[1] + (a.period > 1 ? '\nคาบ ' + a.period : '');
}

function num_(v, dflt) {
  var n = Number(v);
  return isNaN(n) ? (dflt === undefined ? 0 : dflt) : n;
}

function bool_(v) {
  var s = String(v).trim().toUpperCase();
  return s === 'TRUE' || s === 'ใช่' || s === '1' || s === 'YES';
}


/* ══════ 01_Setup.gs ══════ */

/**
 * AssignCheck V2 — ติดตั้งครั้งแรก และเมนูใน Google Sheet
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📗 AssignCheck')
    .addItem('🚀 ติดตั้ง / ซ่อมแซมโครงสร้าง', 'setupWorkbook')
    .addItem('🔑 สร้างรหัสลับใหม่ (API Key)', 'regenerateApiKey')
    .addSeparator()
    .addItem('📊 คำนวณคะแนนสรุปแท็บนี้', 'recalcActiveSheet')
    .addItem('📊 คำนวณคะแนนสรุปทุกห้อง', 'recalcAllClasses')
    .addSeparator()
    .addItem('💾 สำรองไฟล์นี้เดี๋ยวนี้', 'backupNowMenu')
    .addToUi();
}

/** สร้างแท็บระบบทั้งหมด — เรียกซ้ำได้ ไม่ลบข้อมูลเดิม */
function setupWorkbook() {
  var ss = ss_();
  ensureConfigSheet_(ss);
  ensureClassesSheet_(ss);

  // สร้างรหัสลับก่อน เพื่อให้แท็บวิธีใช้แสดงรหัสได้ตั้งแต่รอบแรก
  if (!getConfig_().apiKey) {
    setConfigValue_('apiKey', Utilities.getUuid().replace(/-/g, ''));
    SpreadsheetApp.flush();
  }

  // ตั้งสำรองไฟล์อัตโนมัติทุกสัปดาห์ — เรียกซ้ำได้ ไม่สร้างทริกเกอร์ซ้ำ
  var backupErr = '';
  try {
    ensureAutoBackupTrigger_();
  } catch (e) {
    backupErr = String((e && e.message) || e);
    console.error('ตั้งสำรองอัตโนมัติไม่สำเร็จ: ' + backupErr);
  }

  // ปลุกระบบไว้ช่วงเวลาเรียน (ดู 08_KeepWarm.gs)
  try { ensureWarmTrigger_(); } catch (e) { console.error('ตั้งทริกเกอร์ปลุกระบบไม่สำเร็จ: ' + e); }

  /* อัปโครงแท็บห้องเรียนที่สร้างไว้ก่อนมีแถว "เกณฑ์ผ่าน"
   *
   * คำสั่งเขียนแต่ละตัวอัปให้เองอยู่แล้ว (ensureLayout_) แต่กว่าจะครบทุกห้อง
   * ต้องรอให้ครูไปแตะทีละห้อง ระหว่างนั้นชีตจะปนกันสองโครง ซึ่งอ่านออกก็จริง
   * แต่ครูที่เปิดชีตดูเองจะงงว่าทำไมบางแท็บมีแถวเกณฑ์ผ่าน บางแท็บไม่มี
   * ตรงนี้จึงกวาดให้ครบทีเดียวตอนกดซ่อมแซมโครงสร้าง */
  var upgraded = 0;
  listClasses_().forEach(function (c) {
    try {
      var csh = sheetForClass_(c.classId);
      if (csh && ensureLayout_(csh)) upgraded++;
      // ระดับชั้น/ห้องที่เลื่อนหนีไปตอนแทรกคอลัมน์ (ดู keepMeta_) — ซ่อมแล้วอัปสารบัญด้วย
      if (csh && repairClassMeta_(csh)) {
        var d = readClassBySheet_(csh);
        upsertClassRow_(d.meta, d.students.length);
      }
    } catch (e) {
      console.error('อัปโครงห้อง ' + c.classId + ' ไม่สำเร็จ: ' + e);
    }
  });

  ensureHelpSheet_(ss);

  // จัดลำดับแท็บระบบไว้หน้าสุด
  [SHEET_HELP, SHEET_CLASSES, SHEET_CONFIG].forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (sh) { ss.setActiveSheet(sh); ss.moveActiveSheet(1); }
  });
  ss.setActiveSheet(ss.getSheetByName(SHEET_HELP));

  // รายงานตามที่ตรวจได้จริง ไม่ใช่บอกว่าสำเร็จเสมอ
  //
  // การสร้างทริกเกอร์ล้มได้เงียบ ๆ (เช่นยังไม่ได้กดอนุญาตสิทธิ์ที่ Google ขอเพิ่ม)
  // ถ้ายังขึ้น "ติดตั้งเรียบร้อย" ทั้งที่ล้ม ครูจะเข้าใจว่ามีสำรองไฟล์แล้วทั้งที่ไม่มี
  // แล้วมารู้ตอนไฟล์เสีย ซึ่งสายไปแล้ว
  var backupMsg = autoBackupOn_()
    ? '💾 สำรองไฟล์อัตโนมัติ: เปิดอยู่ (ทุกวันอาทิตย์ ตี 3)'
    : '⚠️ ยังตั้งสำรองไฟล์อัตโนมัติไม่ได้\n' +
      (backupErr ? 'สาเหตุ: ' + backupErr + '\n' : '') +
      'วิธีแก้: Apps Script → ไอคอนนาฬิกา ⏰ → + Add Trigger\n' +
      'เลือกฟังก์ชัน scheduledBackup · Time-driven · Week timer · Sunday · 3am';

  var warmMsg = warmTriggerOn_()
    ? '\n⏰ ปลุกระบบช่วงเวลาเรียน: เปิดอยู่ (จ-ศ 06:30-16:30 ทุก 10 นาที)'
    : '\n⚠️ ยังตั้งทริกเกอร์ปลุกระบบไม่ได้ (เปิดแอปตอนเช้าจะช้ากว่าปกติ)';

  var upgradeMsg = upgraded
    ? '\n\n🆕 เพิ่มแถว "เกณฑ์ผ่าน" ให้แท็บห้องเรียนแล้ว ' + upgraded + ' ห้อง\n' +
      '   (แถวที่ 7 ใต้แถวคะแนนเต็ม — เว้นว่างไว้ = ไม่ตรวจเกณฑ์)'
    : '';

  try {
    SpreadsheetApp.getUi().alert('ติดตั้งเรียบร้อย ✅\n\n' + backupMsg + warmMsg + upgradeMsg +
      '\n\nดูขั้นตอนถัดไปได้ที่แท็บ "' + SHEET_HELP + '"');
  } catch (e) { /* เรียกจากสคริปต์ ไม่มี UI */ }
}

function regenerateApiKey() {
  var k = Utilities.getUuid().replace(/-/g, '');
  setConfigValue_('apiKey', k);
  SpreadsheetApp.flush();
  ensureHelpSheet_(ss_());
  try {
    // บัตรผ่านของแอปเซ็นด้วยรหัสลับ (ดู issueSession_ ใน 04_Api.gs) — เปลี่ยนรหัส = ทุกเครื่องหลุดพร้อมกัน
    SpreadsheetApp.getUi().alert('รหัสลับใหม่:\n\n' + k + '\n\nอย่าลืมไปอัปเดตในเว็บแอปด้วย\n\n' +
      'ทุกเครื่องที่เข้าสู่ระบบด้วย Google ไว้จะต้องเข้าสู่ระบบใหม่ ' +
      '(ใช้เป็นวิธี "ออกจากระบบทุกเครื่อง" ได้ เช่นตอนทำมือถือหาย)');
  } catch (e) {}
  return k;
}

// ── ⚙️ ตั้งค่า ──────────────────────────────────────────────
function ensureConfigSheet_(ss) {
  var sh = ss.getSheetByName(SHEET_CONFIG);
  if (!sh) {
    sh = ss.insertSheet(SHEET_CONFIG);
    sh.getRange(1, 1, CONFIG_DEFAULTS.length, 4).setValues(CONFIG_DEFAULTS);
  } else {
    // เติมเฉพาะคีย์ที่ยังไม่มี (ไม่ทับค่าที่ครูแก้ไว้)
    var have = {};
    var last = sh.getLastRow();
    if (last > 1) {
      sh.getRange(2, 2, last - 1, 1).getValues().forEach(function (r) { have[r[0]] = true; });
    }
    var add = CONFIG_DEFAULTS.slice(1).filter(function (r) { return !have[r[1]]; });
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 4).setValues(add);
  }

  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, 4)
    .setBackground('#37474f').setFontColor('#ffffff').setFontWeight('bold');
  sh.setColumnWidth(1, 130);
  sh.setColumnWidth(2, 130);
  sh.setColumnWidth(3, 180);
  sh.setColumnWidth(4, 460);
  sh.getRange(1, 1, sh.getMaxRows(), 4).setVerticalAlignment('middle');
  sh.getRange(2, 4, sh.getMaxRows() - 1, 1).setFontColor('#78909c').setWrap(true);
  sh.getRange(2, 3, sh.getMaxRows() - 1, 1).setBackground('#fffde7');
  return sh;
}

/* จำค่าไว้ตลอดคำขอเดียว — คำขอหนึ่งเรียก getConfig_() 3-5 ครั้ง
 * (handle_ → dispatch_ → recalcClass_ → upsertClassRow_) ซึ่งอ่านชีตซ้ำทุกครั้ง
 * ทั้งที่ค่าเปลี่ยนไม่ได้ระหว่างคำขอเดียว เว้นแต่เราเขียนเอง (setConfigValue_ ล้างให้)
 *
 * จงใจไม่เก็บข้าม request (CacheService) เพราะครูแก้ค่าในชีตแล้วต้องเห็นผลทันที */
var CONFIG_MEMO_ = null;

var DATE_ONLY_RE_ = /^\d{4}-\d{2}-\d{2}$/;

/**
 * แปลงค่าที่อ่านจากชีตให้กลับเป็นข้อความแบบที่เขียนลงไป
 *
 * ปัญหาที่เจอ: กดตั้ง "วันสอบกลางภาค" แล้วขึ้นว่าบันทึกแล้ว แต่ช่องวันที่ว่างเปล่า
 *
 * เพราะ setValue('2026-10-01') Google Sheets จะตีความเหมือนคนพิมพ์เอง
 * แล้วแปลงช่องนั้นเป็นชนิด "วันที่" ให้เอง พออ่านกลับด้วย getValues()
 * จึงได้ Date ไม่ใช่ข้อความ และ JSON แปลงต่อเป็น '2026-09-30T17:00:00.000Z'
 * (มีเวลากับเขตเวลาติดมา) ฝั่งเว็บตรวจด้วย /^\d{4}-\d{2}-\d{2}$/ จึงไม่ผ่าน
 * = แสดงผลเหมือนไม่เคยบันทึก ทั้งที่ค่าลงชีตไปแล้วจริง ๆ
 *
 * ใช้เขตเวลาของสเปรดชีต ไม่ใช่ UTC ไม่งั้นวันจะเพี้ยนไป 1 วันสำหรับไทย (UTC+7)
 */
function normalizeConfigValue_(v) {
  if (Object.prototype.toString.call(v) !== '[object Date]') return v;
  if (isNaN(v.getTime())) return '';
  return Utilities.formatDate(v, ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
}

function getConfig_() {
  if (CONFIG_MEMO_) return CONFIG_MEMO_;
  var sh = ss_().getSheetByName(SHEET_CONFIG);
  var out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 2, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    if (r[0] !== '') out[String(r[0]).trim()] = normalizeConfigValue_(r[1]);
  });
  CONFIG_MEMO_ = out;
  return out;
}

function setConfigValue_(key, value) {
  CONFIG_MEMO_ = null;
  var sh = ss_().getSheetByName(SHEET_CONFIG);
  var last = sh.getLastRow();
  var keys = sh.getRange(2, 2, Math.max(last - 1, 1), 1).getValues();
  for (var i = 0; i < keys.length; i++) {
    if (String(keys[i][0]).trim() === key) {
      writeConfigCell_(sh.getRange(i + 2, 3), value);
      return;
    }
  }
  sh.getRange(last + 1, 1, 1, 2).setValues([['เพิ่มเติม', key]]);
  writeConfigCell_(sh.getRange(last + 1, 3), value);
}

/** เขียนค่าลงช่องตั้งค่า — บังคับให้วันที่เก็บเป็นข้อความ ไม่ให้ Sheets แปลงชนิด */
function writeConfigCell_(cell, value) {
  if (DATE_ONLY_RE_.test(String(value))) cell.setNumberFormat('@');
  cell.setValue(value);
}

// ── 🏫 ห้องเรียน (สารบัญ) ───────────────────────────────────
var CLASSES_HEADER = ['รหัสห้อง', 'ชื่อวิชา', 'รหัสวิชา', 'ระดับชั้น', 'ห้อง',
                      'ชื่อแท็บ', 'จำนวน นร.', 'อัปเดตล่าสุด', 'สถานะ'];

function ensureClassesSheet_(ss) {
  var sh = ss.getSheetByName(SHEET_CLASSES);
  if (!sh) {
    sh = ss.insertSheet(SHEET_CLASSES);
    sh.getRange(1, 1, 1, CLASSES_HEADER.length).setValues([CLASSES_HEADER]);
  }
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, CLASSES_HEADER.length)
    .setBackground('#1b5e20').setFontColor('#ffffff').setFontWeight('bold');
  sh.setColumnWidth(1, 110);
  sh.setColumnWidth(2, 220);
  sh.setColumnWidth(6, 240);
  sh.setColumnWidth(8, 160);
  return sh;
}

/** เขียนแถวสารบัญของห้อง (สร้างใหม่ถ้ายังไม่มี) */
function upsertClassRow_(meta, studentCount) {
  var sh = ensureClassesSheet_(ss_());
  var last = sh.getLastRow();
  var row = -1;
  if (last > 1) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === meta.classId) { row = i + 2; break; }
    }
  }
  if (row < 0) row = last + 1;
  CLASSES_MEMO_ = null;
  sh.getRange(row, 1, 1, CLASSES_HEADER.length).setValues([[
    meta.classId, meta.subject, meta.subjectCode || '', meta.grade || '', meta.room || '',
    meta.sheetName, studentCount, new Date(), meta.status || 'ใช้งาน'
  ]]);
  sh.getRange(row, 8).setNumberFormat('dd/MM/yyyy HH:mm');
}

function removeClassRow_(classId) {
  CLASSES_MEMO_ = null;
  var sh = ss_().getSheetByName(SHEET_CLASSES);
  if (!sh || sh.getLastRow() < 2) return;
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === classId) sh.deleteRow(i + 2);
  }
}

/* เหตุผลเดียวกับ CONFIG_MEMO_ — สารบัญถูกอ่านหลายรอบต่อคำขอ
 * (bootstrap · หา sheetName ของห้อง · upsert) แต่เปลี่ยนได้เฉพาะตอนเราเขียนเอง */
var CLASSES_MEMO_ = null;

function listClasses_() {
  if (CLASSES_MEMO_) return CLASSES_MEMO_;
  var sh = ss_().getSheetByName(SHEET_CLASSES);
  if (!sh || sh.getLastRow() < 2) return [];
  CLASSES_MEMO_ = sh.getRange(2, 1, sh.getLastRow() - 1, CLASSES_HEADER.length).getValues()
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) {
      return {
        classId: String(r[0]), subject: r[1], subjectCode: r[2], grade: r[3], room: r[4],
        sheetName: r[5], studentCount: num_(r[6]),
        updatedAt: r[7] ? new Date(r[7]).toISOString() : null,
        status: r[8] || 'ใช้งาน'
      };
    });
  return CLASSES_MEMO_;
}

// ── 📖 วิธีใช้ ──────────────────────────────────────────────
function ensureHelpSheet_(ss) {
  var sh = ss.getSheetByName(SHEET_HELP);
  if (!sh) sh = ss.insertSheet(SHEET_HELP);
  sh.clear();

  var apiKey = getConfig_().apiKey || '(กดเมนู 📗 AssignCheck → ติดตั้ง เพื่อสร้าง)';
  var url = '(คัดลอกจาก Apps Script → Deploy → Web app URL)';
  var rows = [
    ['📗 AssignCheck — ระบบเช็คชื่อ เช็คงาน และสรุปคะแนนเข้า SGS'],
    [''],
    ['ไฟล์นี้คือ "ฐานข้อมูล" ทั้งหมดของระบบ ทุกอย่างอยู่ในไฟล์เดียวนี้'],
    [''],
    ['📁 แท็บในไฟล์นี้'],
    ['⚙️ ตั้งค่า', 'น้ำหนักคะแนน กติกาเช็คชื่อ การปัดเศษ และรหัสลับเชื่อมเว็บแอป'],
    ['🏫 ห้องเรียน', 'สารบัญห้อง/วิชาทั้งหมด — ห้ามแก้ด้วยมือ ระบบเขียนให้เอง'],
    ['ห้อง-วิชา ต่างๆ', '1 ห้อง-วิชา = 1 แท็บ เก็บทั้งรายชื่อ เช็คชื่อ คะแนน และสรุปไว้ในแท็บเดียว'],
    [''],
    ['🧭 อ่านแท็บห้องเรียนยังไง — ไล่จากซ้ายไปขวา'],
    ['คอลัมน์ A–C', 'เลขที่ · เลขประจำตัว · ชื่อ-นามสกุล (ตรึงไว้ให้เลื่อนตาม)'],
    ['บล็อกสีฟ้า', '🕐 เช็คชื่อ — 1 คอลัมน์ = 1 คาบเรียน (ม=มา ส=สาย ล=ลา ข=ขาด)'],
    ['บล็อกสีเขียว', '📝 ส่งงาน — 1 คอลัมน์ = 1 ชิ้นงาน (ตัวเลข=คะแนน, x=ไม่ส่ง, ว่าง=ยังไม่ตรวจ)'],
    ['บล็อกสีเหลือง', '✍️ สอบเก็บคะแนน — 1 คอลัมน์ = 1 ครั้ง'],
    ['บล็อกสีแดง', '📄 สอบกลางภาค / 📕 สอบปลายภาค'],
    ['บล็อกสีม่วง', '📊 สรุปคะแนน 8 ช่องตรงกับหน้า SGS พอดี — คัดลอกไปวางได้เลย'],
    ['', 'ครบ 4 บล็อกแรก = ก่อนกลางภาค, 4 บล็อกถัดไป = หลังกลางภาค'],
    [''],
    ['🎯 เกณฑ์ผ่าน (แถวที่ 7)'],
    ['ใส่ยังไง', 'พิมพ์คะแนนดิบที่ถือว่าผ่านลงใต้ชิ้นงาน/ข้อสอบนั้น เช่น เต็ม 20 ผ่าน 10 ก็ใส่ 10'],
    ['เว้นว่าง', 'ไม่ตรวจเกณฑ์ของรายการนั้น (หรือใช้ค่าตั้งต้น pass_default_pct ถ้าตั้งไว้)'],
    ['ได้อะไร', 'คนที่ต่ำกว่าเกณฑ์จะขึ้นสีแดงในแอป · โผล่ในรายชื่อคนต้องซ่อม · ติดหมายเหตุในบล็อกสรุป'],
    ['', 'ช่องที่ครูยังไม่ตรวจจะไม่ถือว่าไม่ผ่าน ส่วน "ไม่ส่ง" (x) นับเป็น 0 = ไม่ผ่าน'],
    ['สอบซ่อม', 'ในแอปกดปุ่ม "สอบซ่อม" (สอบเก็บคะแนน · กลางภาค) · ในชีตเก็บเป็น R15/6 = ซ่อมได้ 15 ครั้งแรกได้ 6'],
    ['', 'R15/x = ครั้งแรกขาดสอบ · คิดคะแนนด้วยคะแนนซ่อมตามที่กรอก · ซ่อมผ่านแล้วหลุดจากรายชื่อคนต้องซ่อมเอง'],
    [''],
    ['⚠️ แถวที่ 2 และแถวที่ 4 ถูกซ่อนไว้ เป็นข้อมูลระบบ อย่าลบหรือแก้'],
    [''],
    ['🚀 ขั้นตอนติดตั้ง'],
    ['1', 'เมนู 📗 AssignCheck → 🚀 ติดตั้ง / ซ่อมแซมโครงสร้าง (ทำแล้ว ✅)'],
    ['2', 'Apps Script → Deploy → New deployment → ประเภท "Web app"'],
    ['', '   Execute as: Me   |   Who has access: Anyone   → คัดลอก URL ที่ได้'],
    ['3', 'เปิดเว็บแอปบน GitHub Pages → วาง URL + รหัสลับด้านล่าง → เชื่อมต่อ'],
    [''],
    ['🔑 รหัสลับ (API Key) — เก็บเป็นความลับ ห้ามแชร์ไฟล์นี้แบบสาธารณะ'],
    ['', apiKey],
    [''],
    ['🔗 URL เว็บแอป (Apps Script)', url],
    [''],
    ['🗄️ สำรองข้อมูล'],
    ['อัตโนมัติ', 'สำเนาทั้งไฟล์ทุกวันอาทิตย์ตี 3 เก็บ ' + BACKUP_KEEP + ' ก้อนล่าสุด — ดูใน Google Drive โฟลเดอร์ "' + BACKUP_FOLDER_NAME + '"'],
    ['สำรองเอง', 'เมนู 📗 AssignCheck → 💾 สำรองไฟล์นี้เดี๋ยวนี้ (ทำก่อนแก้อะไรใหญ่ ๆ ได้)'],
    ['กู้คืน', 'เปิดไฟล์สำรองที่ต้องการ → Deploy เป็น Web app ใหม่ (URL จะเปลี่ยน ต้องอัปเดตในเว็บแอปด้วย)']
  ];

  sh.getRange(1, 1, rows.length, 2).setValues(rows.map(function (r) {
    return [r[0] || '', r[1] || ''];
  }));

  sh.getRange(1, 1).setFontSize(16).setFontWeight('bold').setFontColor('#1b5e20');

  // เน้นแถวหัวข้อ (แถวที่มีข้อความคอลัมน์เดียว) และแถวรหัสลับ — คำนวณจากข้อมูลจริง
  for (var i = 1; i < rows.length; i++) {
    var isHeading = rows[i][0] && !rows[i][1] && /^(🧭|📁|🚀|🔑|🔗|⚠️|🗄️|🎯)/u.test(rows[i][0]);
    if (isHeading) sh.getRange(i + 1, 1, 1, 2).setFontWeight('bold').setBackground('#e8f5e9');
    if (rows[i][1] === apiKey) sh.getRange(i + 1, 2).setFontFamily('Courier New').setBackground('#fff3e0');
  }
  sh.setColumnWidth(1, 200);
  sh.setColumnWidth(2, 700);
  sh.getRange(1, 1, rows.length, 2).setVerticalAlignment('middle').setWrap(true);
  sh.setHiddenGridlines(true);
  return sh;
}


/* ══════ 02_ClassSheet.gs ══════ */

/**
 * AssignCheck V2 — โครงสร้างแท็บห้องเรียน (1 ห้อง-วิชา = 1 แท็บ)
 *
 * เลย์เอาต์
 *   แถว 1  หัวเรื่อง (คนอ่าน)
 *   แถว 2  ข้อมูลระบบ  ← ซ่อน
 *   แถว 3  หัวกลุ่ม สีพื้นแยกบล็อก (คนอ่าน)
 *   แถว 4  รหัสคอลัมน์ KIND|HALF|ID  ← ซ่อน
 *   แถว 5  ชื่อคอลัมน์ (คนอ่าน)
 *   แถว 6  คะแนนเต็ม
 *   แถว 7  เกณฑ์ผ่าน (ว่าง = ไม่ตรวจ)
 *   แถว 8+ ข้อมูลนักเรียน
 *
 *   A เลขที่ | B เลขประจำตัว | C ชื่อ-นามสกุล | D.. บล็อกข้อมูลเรียงซ้าย→ขวา
 *
 * ⚠️ แถว 7 เพิ่มเข้ามาทีหลัง ชีตที่สร้างก่อนหน้านั้นข้อมูลนักเรียนเริ่มที่แถว 7
 *    ตัวอ่านรองรับทั้ง 2 แบบ · คำสั่งเขียนจะเรียก ensureLayout_ อัปโครงให้ก่อนเสมอ
 */

var BLOCK_SOFT = {
  'ATT|1': '#eef3fd', 'WORK|1': '#edf7f0', 'QUIZ|1': '#fffaeb', 'MID|1': '#fdeeef',
  'ATT|2': '#e9effc', 'WORK|2': '#e8f4ec', 'QUIZ|2': '#fff7e0', 'FIN|2': '#fce9eb',
  'SUM|0': '#f4edfc'
};

function softColor_(kind, half) { return BLOCK_SOFT[kind + '|' + (kind === 'SUM' ? 0 : half)] || '#f5f5f5'; }

// ── หา / สร้างแท็บห้องเรียน ─────────────────────────────────

/**
 * หาแท็บของห้องเรียนจากรหัสห้อง
 *
 * ถามสารบัญ 🏫 ห้องเรียน ก่อนเสมอ (อ่านครั้งเดียว แล้วจำไว้ทั้งคำขอ)
 * ของเดิมไล่เปิดทุกแท็บแล้วอ่านเซลล์ทีละใบ = ครูที่มี 8 ห้องเสียเวลาไปฟรี ๆ
 * 8 รอบต่อ "ทุกคำสั่งที่แตะห้องเรียน" ซึ่งรวมถึงการกดเช็คชื่อทีละคน
 *
 * ยังเหลือการไล่ดูทุกแท็บไว้เป็นทางสำรอง เผื่อสารบัญเพี้ยน/ครูเปลี่ยนชื่อแท็บเอง
 */
var SHEET_FOR_CLASS_MEMO_ = {};

function sheetForClass_(classId) {
  if (!classId) return null;
  var hit = SHEET_FOR_CLASS_MEMO_[classId];
  if (hit) return hit;

  var ss = ss_();

  // 1) ทางลัด — สารบัญบอกชื่อแท็บไว้แล้ว (ยังต้องตรวจว่าใช่ห้องนั้นจริง)
  var idx = listClasses_();
  for (var k = 0; k < idx.length; k++) {
    if (String(idx[k].classId) !== classId) continue;
    var byName = idx[k].sheetName ? ss.getSheetByName(String(idx[k].sheetName)) : null;
    if (byName && byName.getMaxRows() >= R_DATA &&
        String(byName.getRange(R_META, 1).getValue()) === classId) {
      SHEET_FOR_CLASS_MEMO_[classId] = byName;
      return byName;
    }
    break;
  }

  // 2) ทางสำรอง — ไล่ดูทุกแท็บ
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var sh = sheets[i];
    var n = sh.getName();
    if (n === SHEET_CONFIG || n === SHEET_CLASSES || n === SHEET_HELP) continue;
    if (sh.getMaxRows() < R_DATA) continue;
    if (String(sh.getRange(R_META, 1).getValue()) === classId) {
      SHEET_FOR_CLASS_MEMO_[classId] = sh;
      return sh;
    }
  }
  return null;
}

// ── โครงแถว: รองรับชีตรุ่นก่อนที่ยังไม่มีแถวเกณฑ์ผ่าน ──────

var PASS_MARK_ = 'เกณฑ์ผ่าน →';   // ป้ายในคอลัมน์ C ของแถวเกณฑ์ผ่าน — ใช้เป็นตัวบอกว่าชีตอัปโครงแล้ว

/**
 * ชีตแท็บนี้มีแถวเกณฑ์ผ่านหรือยัง
 *
 * ชีตรุ่นก่อนข้อมูลนักเรียนเริ่มที่แถว 7 · รุ่นใหม่แถว 7 เป็นเกณฑ์ผ่าน ข้อมูลเริ่มแถว 8
 * แยกด้วยป้ายในคอลัมน์ C ประกอบกับคอลัมน์ A ที่ต้องว่าง (รุ่นเก่าแถว 7 คือ นร. คนแรก
 * ซึ่งคอลัมน์ A มีเลขที่อยู่เสมอ) จึงไม่มีทางสับสนกับชื่อนักเรียนที่บังเอิญพ้องกัน
 *
 * @param head ตารางแถว 1..R_DATA ที่อ่านมาแล้ว (ถ้ามี จะได้ไม่ต้องอ่านชีตซ้ำ)
 */
function hasPassRow_(sh, head) {
  var a, c;
  if (head && head[R_PASS - 1]) {
    a = head[R_PASS - 1][C_NO - 1];
    c = head[R_PASS - 1][C_NAME - 1];
  } else {
    var row = sh.getRange(R_PASS, 1, 1, 3).getValues()[0];
    a = row[C_NO - 1]; c = row[C_NAME - 1];
  }
  return String(a).trim() === '' && String(c).trim() === PASS_MARK_;
}

/**
 * อัปโครงชีตให้มีแถวเกณฑ์ผ่าน — เรียกซ้ำได้ ไม่ทำอะไรถ้ามีอยู่แล้ว
 *
 * ⚠️ เรียกได้เฉพาะในคำสั่งที่ถือ lock อยู่ (คำสั่งเขียน) เท่านั้น
 *    คำสั่งอ่านไม่จับ lock ถ้าไปแทรกแถวตอนนั้นจะชนกับการเขียนที่ทำอยู่พร้อมกัน
 *    ฝั่งอ่านใช้วิธีรองรับทั้ง 2 โครงแทน (ดู readClassBySheet_)
 */
function ensureLayout_(sh) {
  if (hasPassRow_(sh)) return false;

  sh.insertRowBefore(R_PASS);        // ข้อมูลนักเรียนเลื่อนลงให้เองทั้งก้อน
  sh.getRange(R_PASS, 1, 1, 3).setValues([['', '', PASS_MARK_]])
    .setFontColor('#78909c').setFontSize(9)
    .setHorizontalAlignment('right').setBackground('#eceff1');
  sh.setFrozenRows(R_PASS);
  sh.setRowHeight(R_PASS, 20);
  return true;
}

function safeSheetName_(name) {
  var n = String(name).replace(/[[\]]/g, '').trim().substring(0, 95);
  if (!n) n = 'ห้องเรียน';
  var ss = ss_(), base = n, i = 2;
  while (ss.getSheetByName(n)) { n = base + ' (' + (i++) + ')'; }
  return n;
}

function buildSheetName_(meta) {
  var left = [meta.grade, meta.room].filter(String).join('/');
  return (left ? left + ' · ' : '') + (meta.subject || 'วิชาใหม่');
}

/**
 * สร้างห้องเรียนใหม่
 * meta: { subject, subjectCode, grade, room, teacher }
 * students: [{ no, sid, name }]
 */
function createClass_(meta, students) {
  var ss = ss_();
  var classId = uid_('C');
  var sheetName = safeSheetName_(buildSheetName_(meta));
  var sh = ss.insertSheet(sheetName);

  var cfg = getConfig_();
  var full = {
    classId: classId, subject: meta.subject || 'วิชาใหม่', subjectCode: meta.subjectCode || '',
    grade: meta.grade || '', room: meta.room || '',
    teacher: meta.teacher || cfg.teacher || '', year: cfg.year || '', term: cfg.term || '',
    sheetName: sheetName, status: 'ใช้งาน'
  };

  initClassLayout_(sh, full);
  if (students && students.length) setStudents_(sh, students);
  upsertClassRow_(full, students ? students.length : 0);
  return readClassBySheet_(sh);
}

function initClassLayout_(sh, meta) {
  sh.clear();
  if (sh.getMaxColumns() < 30) sh.insertColumnsAfter(sh.getMaxColumns(), 30 - sh.getMaxColumns());

  // แถว 1 — หัวเรื่อง
  sh.getRange(R_TITLE, 1, 1, 3).merge()
    .setValue('📘 ' + meta.subject + (meta.grade || meta.room ? '  ·  ' + [meta.grade, meta.room].filter(String).join('/') : ''))
    .setFontSize(13).setFontWeight('bold').setFontColor('#ffffff')
    .setBackground('#263238').setVerticalAlignment('middle');

  // แถว 2 — ข้อมูลระบบ (ซ่อน)
  sh.getRange(R_META, 1, 1, 8).setValues([[
    meta.classId, meta.subject, meta.subjectCode, meta.grade, meta.room,
    meta.teacher, meta.year, meta.term
  ]]);

  // หัวคอลัมน์คงที่ A–C
  sh.getRange(R_GROUP, 1, 1, 3).merge()
    .setValue('👤 ข้อมูลนักเรียน').setBackground('#cfd8dc')
    .setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange(R_KEY, 1, 1, 3).setValues([['NO', 'SID', 'NAME']]);
  sh.getRange(R_LABEL, 1, 1, 3).setValues([['เลขที่', 'เลขประจำตัว', 'ชื่อ-นามสกุล']])
    .setFontWeight('bold').setBackground('#eceff1');
  sh.getRange(R_MAX, 1, 1, 3).setValues([['', '', 'คะแนนเต็ม →']])
    .setFontColor('#78909c').setHorizontalAlignment('right').setBackground('#eceff1');
  sh.getRange(R_PASS, 1, 1, 3).setValues([['', '', PASS_MARK_]])
    .setFontColor('#78909c').setFontSize(9)
    .setHorizontalAlignment('right').setBackground('#eceff1');

  // บล็อกสรุป (สร้างครั้งเดียว อยู่ขวาสุดเสมอ)
  for (var i = 0; i < SUM_COLS.length; i++) {
    writeColumnHeader_(sh, C_FIRST + i, SUM_COLS[i].key, SUM_COLS[i].label, SUM_COLS[i].max);
  }

  sh.setFrozenRows(R_PASS);
  sh.setFrozenColumns(3);
  sh.setColumnWidth(1, 48);
  sh.setColumnWidth(2, 90);
  sh.setColumnWidth(3, 190);
  sh.setRowHeight(R_TITLE, 30);
  sh.setRowHeight(R_GROUP, 26);
  sh.setRowHeight(R_LABEL, 42);
  sh.setRowHeight(R_PASS, 20);
  sh.hideRows(R_META);
  sh.hideRows(R_KEY);
  sh.setHiddenGridlines(true);
  refreshGroupRow_(sh);
  return sh;
}

// ── ข้อมูลห้องในแถว 2 (ระดับชั้น · ห้อง) ─────────────────────
//
// แถว 2 เก็บข้อมูลห้องไว้ที่ A–H (รหัสห้อง วิชา รหัสวิชา ระดับชั้น ห้อง ครู ปี เทอม)
// แต่คอลัมน์คะแนนก็เริ่มที่ D (C_FIRST) เหมือนกัน
//
// ปัญหาที่เจอ: เลขห้องบนหน้าแรกของแอปหายกลายเป็น "—" (ชื่อวิชากับรหัสวิชายังอยู่)
// เพราะแทรก/ลบคอลัมน์ที่ D–H = ทั้งแถวเลื่อนตาม ระดับชั้น/ห้องหลุดออกจาก D/E
// แล้วคำนวณคะแนนรอบถัดไปก็คัดลอกช่องว่างไปทับสารบัญ 🏫 ห้องเรียน
// ห้องใหม่โดนแทบทุกห้อง เพราะคอลัมน์ชุดแรกของห้องต้องแทรกที่ D–H เสมอ

var META_W = 8;   // แถว 2 ใช้คอลัมน์ A–H

/** แทรก/ลบคอลัมน์ที่ตำแหน่ง col โดยให้ข้อมูลห้องในแถว 2 อยู่ที่เดิม */
function keepMeta_(sh, col, fn) {
  if (col > META_W) return fn();     // ขวาของ H ไม่กระทบ — ไม่ต้องเสียรอบคุยกับชีต
  var keep = sh.getRange(R_META, 1, 1, META_W).getValues()[0];
  var out = fn();
  // ช่อง I ล้างทิ้งด้วย — ตอนแทรก ค่าจาก H จะถูกดันไปค้างตรงนั้น
  sh.getRange(R_META, 1, 1, META_W + 1).setValues([keep.concat([''])]);
  return out;
}

/**
 * ระดับชั้น/ห้องจากหัวเรื่องแถว 1 ("📘 วิชา  ·  ม.1/1")
 * หัวเรื่องอยู่ A–C ไม่เลื่อนตามคอลัมน์ และถูกเขียนพร้อมกับแถว 2 ทุกครั้ง จึงใช้กู้คืนได้
 * @return { grade, room } · null = อ่านไม่ออก/ไม่มีระดับชั้นกับห้อง (ไม่แตะอะไร)
 *   ไม่มีตัวคั่นก็ไม่เดาว่า "ว่าง" — หัวเรื่องที่ครูแก้เองหรือรุ่นเก่าอาจเขียนต่างไป
 *   เดาผิดทีเดียว = ลบระดับชั้น/ห้องที่ถูกอยู่แล้วทิ้ง ซึ่งแย่กว่าไม่ซ่อม
 */
function gradeRoomFromTitle_(title) {
  var t = String(title || '');
  if (t.indexOf('📘') !== 0) return null;
  var at = t.lastIndexOf('  ·  ');
  if (at < 0) return null;
  var parts = t.slice(at + 5).trim().split('/');
  if (parts.length === 1) {
    // มีค่าเดียว (อีกค่าเว้นว่างไว้) — ตัวเลขล้วนคือห้อง อย่างอื่นคือระดับชั้น (ม.1, ป.6)
    return /^\d+$/.test(parts[0]) ? { grade: '', room: parts[0] } : { grade: parts[0], room: '' };
  }
  return { grade: parts.slice(0, -1).join('/').trim(), room: parts[parts.length - 1].trim() };
}

/** ค่าในช่องตรงกันไหม — ชีตแปลง "1" เป็นตัวเลข 1 ให้เอง จึงเทียบแบบตัวเลขด้วย */
function sameCell_(a, b) {
  var x = String(a == null ? '' : a).trim(), y = String(b == null ? '' : b).trim();
  return x === y || (x !== '' && y !== '' && !isNaN(x) && !isNaN(y) && Number(x) === Number(y));
}

/**
 * แถว 2 เลื่อนไปแล้วไหม
 * @param row1 row2 ค่าของแถว 1 และ 2 ที่อ่านมาแล้ว (กว้างเท่าไหร่ก็ได้)
 * @return { grade, room } ที่ถูกต้อง · null = ปกติดี
 */
function metaDrift_(row1, row2) {
  var gr = gradeRoomFromTitle_(row1[0]);
  var off = !!gr && (!sameCell_(row2[3], gr.grade) || !sameCell_(row2[4], gr.room));
  var spill = false;                                     // ค่าที่ถูกดันเลย H ไปค้างอยู่
  for (var c = META_W; c < row2.length && !spill; c++) spill = String(row2[c]).trim() !== '';
  if (!off && !spill) return null;
  return gr || { grade: row2[3], room: row2[4] };
}

/* ห้องที่อ่านแล้วเจอแถว 2 เลื่อน (เทียบกับหัวเรื่อง) — คำสั่งเขียนที่ตามมาในคำขอเดียวกันจะซ่อมให้
 * แยกไว้ตรงนี้ ไม่ใส่ในข้อมูลที่ส่งกลับ เพราะก้อนนั้นส่งตรงไปหน้าเว็บ */
var META_DRIFT_ = {};

/**
 * ซ่อมแถว 2 ของแท็บนี้ — คืน true ถ้าซ่อมจริง
 * ⚠️ เขียนชีต เรียกได้เฉพาะในคำสั่งที่ถือ lock อยู่
 */
function repairClassMeta_(sh) {
  var w = Math.max(sh.getLastColumn(), META_W + 1);
  var head = sh.getRange(R_TITLE, 1, 2, w).getValues();
  var fix = metaDrift_(head[0], head[1]);
  delete META_DRIFT_[sh.getName()];
  if (!fix) return false;

  // ครู/ปี/เทอม (F–H) ไม่มีที่ไหนใช้ แต่ก็เลื่อนมาพร้อมกัน — ตั้งกลับเป็นค่าจากหน้าตั้งค่าแบบตอนสร้างห้อง
  var cfg = getConfig_();
  var row = head[1].slice(0, 3).concat([fix.grade, fix.room, cfg.teacher || '', cfg.year || '', cfg.term || '']);
  for (var c = META_W; c < w; c++) row.push('');
  sh.getRange(R_META, 1, 1, w).setValues([row]);
  return true;
}

/**
 * กวาดซ่อมทุกห้องครั้งเดียวหลังอัปโค้ดรุ่นนี้
 *
 * ซ่อมทีละห้องตอนคำนวณคะแนนก็จริง แต่ห้องที่ครูยังไม่ได้แตะ สารบัญจะค้าง "—" ต่อไปเรื่อย ๆ
 * จำไว้ใน Script Properties ว่าทำแล้ว คำขอถัดไปเสียแค่อ่านค่าเดียว
 * จับ lock เอง เพราะถูกเรียกก่อนแยกคำสั่งอ่าน/เขียน (เปิดแอป = bootstrap ซึ่งไม่จับ lock)
 */
var META_HEAL_KEY_ = 'meta_heal_v1';

function healMetaOnce_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(META_HEAL_KEY_)) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;                   // มีงานเขียนค้างอยู่ — รอบหน้าค่อยทำ ไม่ให้เปิดแอปค้าง
  try {
    if (props.getProperty(META_HEAL_KEY_)) return;    // อีกคำขอทำไปแล้วระหว่างรอ lock
    listClasses_().forEach(function (c) {
      try {
        var sh = sheetForClass_(c.classId);
        if (!sh || !repairClassMeta_(sh)) return;
        var d = readClassBySheet_(sh);
        upsertClassRow_(d.meta, d.students.length);
      } catch (e) {
        console.error('ซ่อมข้อมูลห้อง ' + c.classId + ' ไม่สำเร็จ: ' + e);
      }
    });
    props.setProperty(META_HEAL_KEY_, new Date().toISOString());
  } finally {
    lock.releaseLock();
  }
}

// ── คอลัมน์ ─────────────────────────────────────────────────

function columnsOf_(sh) {
  var lastCol = sh.getLastColumn();
  if (lastCol < C_FIRST) return [];
  var n = lastCol - C_FIRST + 1;
  // แถว 4-7 ติดกัน จึงขอทีเดียวได้ (เดิมขอทีละแถว = คุยกับ Google เกินจำเป็น)
  var hasPass = hasPassRow_(sh);
  var head   = sh.getRange(R_KEY, C_FIRST, (hasPass ? R_PASS : R_MAX) - R_KEY + 1, n).getValues();
  var keys   = head[0];
  var labels = head[R_LABEL - R_KEY];
  var maxes  = head[R_MAX - R_KEY];
  var passes = hasPass ? head[R_PASS - R_KEY] : [];
  var notes  = sh.getRange(R_LABEL, C_FIRST, 1, n).getNotes()[0];   // รายละเอียดงาน
  var out = [];
  for (var i = 0; i < n; i++) {
    var p = parseKey_(keys[i]);
    if (!p) continue;
    out.push({
      key: p.key, kind: p.kind, half: p.half, id: p.id,
      label: String(labels[i]), desc: String(notes[i] || ''),
      max: maxes[i] === '' ? null : num_(maxes[i]),
      pass: (passes[i] === undefined || passes[i] === '') ? null : num_(passes[i]),
      col: C_FIRST + i
    });
  }
  return out;
}

function writeColumnHeader_(sh, col, key, label, max, desc, pass) {
  var p = parseKey_(key);
  var soft = softColor_(p.kind, p.half);
  sh.getRange(R_KEY, col).setValue(key);
  sh.getRange(R_LABEL, col).setValue(label)
    .setFontWeight('bold').setFontSize(9).setWrap(true)
    .setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setBackground(soft)
    .setNote(desc ? String(desc) : null);       // รายละเอียดงาน — เอาเมาส์ชี้ที่หัวคอลัมน์แล้วเห็น
  sh.getRange(R_MAX, col).setValue(max === '' || max == null ? '' : max)
    .setFontColor('#546e7a').setFontSize(9)
    .setHorizontalAlignment('center').setBackground(soft);
  // เกณฑ์ผ่านของรายการนี้ — ว่าง = ไม่ตรวจ (หรือใช้ค่าตั้งต้นจาก ⚙️ ตั้งค่า ถ้าตั้งไว้)
  sh.getRange(R_PASS, col).setValue(pass === '' || pass == null ? '' : pass)
    .setFontColor('#c62828').setFontSize(9)
    .setHorizontalAlignment('center').setBackground(soft);

  var body = sh.getRange(R_DATA, col, Math.max(sh.getMaxRows() - R_DATA + 1, 1), 1);
  body.setHorizontalAlignment('center').setVerticalAlignment('middle').setFontSize(10);

  if (p.kind === 'ATT') {
    sh.setColumnWidth(col, 46);
    body.setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(ATT_CODES, true)
        .setAllowInvalid(false).build()
    );
  } else if (p.kind === 'SUM') {
    sh.setColumnWidth(col, p.id === 'flag' ? 150 : 68);
    if (p.id === 'total') body.setFontWeight('bold');
  } else {
    sh.setColumnWidth(col, 76);
    body.setNumberFormat('0.##');
  }
}

/** คืนดัชนีคอลัมน์ของ key — สร้างใหม่ถ้ายังไม่มี */
function ensureColumn_(sh, key, label, max, desc, pass) {
  var p = parseKey_(key);
  if (!p) throw new Error('รหัสคอลัมน์ไม่ถูกต้อง: ' + key);

  ensureLayout_(sh);   // ต้องมีแถวเกณฑ์ผ่านก่อน ไม่งั้นเขียนไปตกบนหัวนักเรียนคนแรก

  var cols = columnsOf_(sh);
  for (var i = 0; i < cols.length; i++) if (cols[i].key === key) {
    if (label != null) sh.getRange(R_LABEL, cols[i].col).setValue(label);
    if (max != null)   sh.getRange(R_MAX,   cols[i].col).setValue(max);
    if (desc != null)  sh.getRange(R_LABEL, cols[i].col).setNote(String(desc) || null);
    // '' = สั่งล้างเกณฑ์ทิ้ง · null/undefined = ไม่ได้สั่งอะไร ปล่อยของเดิมไว้
    if (pass !== null && pass !== undefined) {
      sh.getRange(R_PASS, cols[i].col).setValue(pass === '' ? '' : pass);
    }
    return cols[i].col;
  }

  var bi = blockIndex_(p.kind, p.half);
  var insertAt = C_FIRST;
  for (var j = 0; j < cols.length; j++) {
    if (blockIndex_(cols[j].kind, cols[j].half) <= bi) insertAt = cols[j].col + 1;
  }

  keepMeta_(sh, insertAt, function () {
    if (insertAt > sh.getMaxColumns()) sh.insertColumnAfter(sh.getMaxColumns());
    else sh.insertColumnBefore(insertAt);

    // ล้างรูปแบบที่ติดมาจากคอลัมน์ข้างเคียง
    sh.getRange(1, insertAt, sh.getMaxRows(), 1).clear({ contentsOnly: false })
      .setDataValidation(null).setBackground(null).setFontColor(null).setFontWeight('normal');
  });

  writeColumnHeader_(sh, insertAt, key, label || p.id, max, desc, pass);
  refreshGroupRow_(sh);
  return insertAt;
}

function deleteColumn_(sh, key) {
  var cols = columnsOf_(sh);
  for (var i = 0; i < cols.length; i++) {
    if (cols[i].key === key) {
      if (cols[i].kind === 'SUM') throw new Error('ลบคอลัมน์สรุปไม่ได้');
      var at = cols[i].col;
      keepMeta_(sh, at, function () { sh.deleteColumn(at); });
      refreshGroupRow_(sh);
      return true;
    }
  }
  return false;
}

/** วาดแถบหัวกลุ่มใหม่ทั้งแถว ให้สีและชื่อบล็อกตรงกับคอลัมน์ปัจจุบัน */
function refreshGroupRow_(sh) {
  var lastCol = Math.max(sh.getLastColumn(), C_FIRST);
  var span = lastCol - C_FIRST + 1;
  var range = sh.getRange(R_GROUP, C_FIRST, 1, span);
  range.breakApart();
  range.clearContent().setBackground('#ffffff').setBorder(false, false, false, false, false, false);

  var cols = columnsOf_(sh);
  if (!cols.length) return;

  // จัดกลุ่มคอลัมน์ที่ติดกันและอยู่บล็อกเดียวกันเป็นแถบเดียว
  var runStart = 0;
  for (var i = 1; i <= cols.length; i++) {
    var sameBlock = i < cols.length &&
      blockIndex_(cols[i].kind, cols[i].half) === blockIndex_(cols[runStart].kind, cols[runStart].half) &&
      cols[i].col === cols[i - 1].col + 1;
    if (sameBlock) continue;
    paintGroup_(sh, cols[runStart], cols[i - 1].col);
    runStart = i;
  }
}

function paintGroup_(sh, firstCol, lastColIdx) {
  var b = BLOCKS[blockIndex_(firstCol.kind, firstCol.half)];
  if (!b) return;
  var r = sh.getRange(R_GROUP, firstCol.col, 1, lastColIdx - firstCol.col + 1);
  if (lastColIdx > firstCol.col) r.merge();
  r.setValue(b.title)
    .setBackground(b.color).setFontWeight('bold').setFontSize(10)
    .setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setBorder(true, true, true, true, false, false, '#ffffff', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
}

// ── นักเรียน ────────────────────────────────────────────────

function studentsOf_(sh) {
  var lastRow = sh.getLastRow();
  if (lastRow < R_DATA) return [];
  var vals = sh.getRange(R_DATA, C_NO, lastRow - R_DATA + 1, 3).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][2]).trim() === '' && String(vals[i][1]).trim() === '') continue;
    out.push({
      no: String(vals[i][0]), sid: String(vals[i][1]), name: String(vals[i][2]),
      row: R_DATA + i
    });
  }
  return out;
}

/** เขียนทับรายชื่อทั้งหมด (ข้อมูลคะแนนเดิมจะถูกย้ายตาม sid) */
function setStudents_(sh, students) {
  ensureLayout_(sh);   // ต้องรู้แถวเริ่มข้อมูลที่ถูกต้องก่อนเขียนทับรายชื่อ
  var old = studentsOf_(sh);
  var cols = columnsOf_(sh).filter(function (c) { return c.kind !== 'SUM'; });

  /* เก็บค่าเดิมไว้ตาม sid
   *
   * ต้องหยิบจาก "แถวจริงของคนนั้น" ไม่ใช่ลำดับที่เท่าไหร่ในรายชื่อ
   * รายชื่อมีแถวว่างคั่นกลางได้ (ครูลบชื่อคนที่ย้ายออกแต่ไม่ได้ลบแถว)
   * ถ้าหยิบตามลำดับ คะแนนทุกคนใต้แถวว่างจะเลื่อนไปสวมของคนข้างบนทั้งห้อง */
  var keep = {};
  var lastOldRow = old.length ? old[old.length - 1].row : R_DATA - 1;
  if (old.length && cols.length) {
    var lastCol = sh.getLastColumn();
    var grid = sh.getRange(R_DATA, C_FIRST, lastOldRow - R_DATA + 1, lastCol - C_FIRST + 1).getValues();
    old.forEach(function (s) {
      keep[s.sid] = {};
      cols.forEach(function (c) { keep[s.sid][c.key] = grid[s.row - R_DATA][c.col - C_FIRST]; });
    });
  }

  // ขยายชีตก่อนล้าง — ช่วงที่จะล้างต้องอยู่ในชีตจริงแล้ว ไม่งั้น getRange จะโยนขอบชีต
  var need = R_DATA + students.length - 1;
  if (need > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());

  // ล้างเฉพาะช่วงแถวที่เคยมีข้อมูลจริง — อย่ากวาดถึงท้ายชีต (ช้ามากเมื่อชีตมี 1000 แถว)
  // นับถึงแถวสุดท้ายที่เคยมีคนอยู่ ไม่ใช่จำนวนคน — ไม่งั้นแถวว่างท้ายรายชื่อจะค้างของเก่าไว้
  var clearRows = Math.max(lastOldRow - R_DATA + 1, students.length);
  if (clearRows > 0) {
    sh.getRange(R_DATA, 1, clearRows, Math.max(sh.getLastColumn(), 3)).clearContent();
  }

  if (!students.length) return;

  var rows = students.map(function (s, i) {
    return [s.no || (i + 1), s.sid || ('T' + (i + 1)), s.name || ''];
  });
  sh.getRange(R_DATA, 1, rows.length, 3).setValues(rows);
  sh.getRange(R_DATA, C_NO, rows.length, 1).setHorizontalAlignment('center');
  sh.getRange(R_DATA, C_SID, rows.length, 1).setHorizontalAlignment('center').setNumberFormat('@');
  sh.getRange(R_DATA, 1, rows.length, 3).setBackground('#fafafa');

  // คืนค่าคะแนนเดิมของ sid ที่ยังอยู่
  if (cols.length) {
    var width = sh.getLastColumn() - C_FIRST + 1;
    var grid2 = [];
    for (var i = 0; i < rows.length; i++) {
      var row = new Array(width).fill('');
      var prev = keep[String(rows[i][1])];
      if (prev) cols.forEach(function (c) { row[c.col - C_FIRST] = prev[c.key] === undefined ? '' : prev[c.key]; });
      grid2.push(row);
    }
    sh.getRange(R_DATA, C_FIRST, grid2.length, width).setValues(grid2);
  }

  // จัดรูปแบบรายแถวเฉพาะตอนจำนวนนักเรียนเปลี่ยน — เป็นขั้นตอนที่ช้าที่สุดของฟังก์ชันนี้
  if (rows.length !== old.length) applyBanding_(sh, rows.length);
}

function applyBanding_(sh, count) {
  if (count < 1) return;
  sh.getRange(R_DATA, 1, count, Math.max(sh.getLastColumn(), 3))
    .setBorder(null, null, true, null, null, true, '#e0e0e0', SpreadsheetApp.BorderStyle.SOLID);
  sh.setRowHeights(R_DATA, count, 24);
}

// ── อ่านห้องเรียนทั้งแท็บ ───────────────────────────────────

/**
 * อ่านทั้งแท็บด้วยการเรียกชีตครั้งเดียว
 *
 * ของเดิมอ่านทีละส่วน (ข้อมูลระบบ · รายชื่อ · รหัสคอลัมน์ · ชื่อคอลัมน์ ·
 * โน้ต · คะแนนเต็ม · ตารางค่า) = คุยกับ Google 7-9 รอบต่อการเปิดห้อง 1 ครั้ง
 * ซึ่งเป็นคำสั่งที่ถูกเรียกบ่อยที่สุดในระบบ (เปิดแอป · สลับห้อง · หลังบันทึกทุกครั้ง)
 *
 * ตอนนี้ขอตารางทั้งผืนทีเดียวแล้วแยกเอาเองในหน่วยความจำ เหลือ 2 รอบ
 * (ค่า + โน้ตของแถวชื่อคอลัมน์ ซึ่งขอรวมกับค่าไม่ได้)
 */
function readClassBySheet_(sh) {
  var lastRow = Math.max(sh.getLastRow(), R_PASS);
  var lastCol = Math.max(sh.getLastColumn(), Math.min(8, sh.getMaxColumns()));
  var grid = sh.getRange(1, 1, lastRow, lastCol).getValues();

  /* ชีตรุ่นก่อนไม่มีแถวเกณฑ์ผ่าน ข้อมูลนักเรียนจึงเริ่มเร็วกว่า 1 แถว
   * ตรงนี้ต้องรองรับทั้ง 2 แบบ เพราะคำสั่งอ่านไม่จับ lock จะไปแทรกแถวเองไม่ได้
   * (คำสั่งเขียนจะอัปโครงให้เองผ่าน ensureLayout_ แล้วอาการนี้จะหายไปเอง) */
  var hasPass = hasPassRow_(sh, grid);
  var dataRow = hasPass ? R_DATA : R_PASS;

  var m = grid[R_META - 1];
  var meta = {
    classId: String(m[0] || ''), subject: m[1], subjectCode: m[2], grade: m[3], room: m[4],
    teacher: m[5], year: m[6], term: m[7], sheetName: sh.getName()
  };

  // แถว 2 เลื่อน (ดู keepMeta_) — แสดงค่าที่ถูกไปก่อนเลย ส่วนการเขียนซ่อมรอคำสั่งที่ถือ lock
  var drift = metaDrift_(grid[R_TITLE - 1], m);
  if (drift) {
    meta.grade = drift.grade; meta.room = drift.room;
    META_DRIFT_[meta.sheetName] = true;
  }

  // รายชื่อ — ข้ามแถวที่ทั้งเลขประจำตัวและชื่อว่าง (เกณฑ์เดียวกับ studentsOf_)
  var students = [];
  for (var r = dataRow - 1; r < grid.length; r++) {
    var row = grid[r];
    if (String(row[C_SID - 1]).trim() === '' && String(row[C_NAME - 1]).trim() === '') continue;
    students.push({
      no: String(row[C_NO - 1]), sid: String(row[C_SID - 1]), name: String(row[C_NAME - 1]),
      row: r + 1
    });
  }

  // คอลัมน์ — โน้ต (รายละเอียดงาน) อยู่คนละชั้นกับค่า ต้องขอแยก
  var n = lastCol - C_FIRST + 1;
  var notes = n > 0 ? sh.getRange(R_LABEL, C_FIRST, 1, n).getNotes()[0] : [];
  var cols = [];
  for (var i = 0; i < n; i++) {
    var p = parseKey_(grid[R_KEY - 1][C_FIRST - 1 + i]);
    if (!p) continue;
    var mx = grid[R_MAX - 1][C_FIRST - 1 + i];
    var ps = hasPass ? grid[R_PASS - 1][C_FIRST - 1 + i] : '';
    cols.push({
      key: p.key, kind: p.kind, half: p.half, id: p.id,
      label: String(grid[R_LABEL - 1][C_FIRST - 1 + i]),
      desc: String(notes[i] || ''),
      max: mx === '' ? null : num_(mx),
      pass: (ps === '' || ps === null || ps === undefined) ? null : num_(ps),
      col: C_FIRST + i
    });
  }

  var values = {};
  cols.forEach(function (c) {
    var m2 = {};
    for (var j = 0; j < students.length; j++) {
      var v = grid[students[j].row - 1][c.col - 1];
      if (v !== '' && v !== null) m2[students[j].sid] = v;
    }
    values[c.key] = m2;
  });

  return {
    meta: meta,
    students: students.map(function (s) { return { no: s.no, sid: s.sid, name: s.name }; }),
    columns: cols.map(function (c) {
      var o = { key: c.key, kind: c.kind, half: c.half, id: c.id, label: c.label, desc: c.desc || '', max: c.max, pass: c.pass };
      if (c.kind === 'ATT') {
        var a = parseAttId_(c.id);
        if (a) { o.date = a.date; o.period = a.period; }
      }
      return o;
    }),
    values: values
  };
}

function readClass_(classId) {
  var sh = sheetForClass_(classId);
  if (!sh) throw new Error('ไม่พบห้องเรียน: ' + classId);
  return readClassBySheet_(sh);
}

// ── เขียนค่าเป็นชุด ─────────────────────────────────────────

/** cells: [{ key, sid, value }] — value '' หรือ null = ล้างค่า */
function writeCells_(sh, cells) {
  if (!cells || !cells.length) return 0;
  ensureLayout_(sh);   // ชีตรุ่นเก่าแถวเลื่อนไป 1 ถ้าไม่อัปก่อน คะแนนจะลงผิดแถว
  var students = studentsOf_(sh);
  var rowOf = {};
  students.forEach(function (s) { rowOf[s.sid] = s.row; });

  var colOf = {};
  columnsOf_(sh).forEach(function (c) { colOf[c.key] = c.col; });

  // จัดกลุ่มตามคอลัมน์ แล้วเขียนทีละคอลัมน์เป็นช่วงเดียว
  var byCol = {};
  cells.forEach(function (c) {
    var col = colOf[c.key];
    var row = rowOf[String(c.sid)];
    if (!col || !row) return;
    if (!byCol[col]) byCol[col] = [];
    byCol[col].push({ row: row, value: (c.value === null || c.value === undefined) ? '' : c.value });
  });

  var written = 0;
  /* นับถึงแถวจริงของคนสุดท้าย ไม่ใช่จำนวนคน — รายชื่อมีแถวว่างคั่นได้ (ลบชื่อคนย้ายออกแต่ไม่ลบแถว)
   * เดิมใช้จำนวนคน ช่วงจึงสั้นไป คนท้ายห้องเขียนไม่ลงและคำสั่งทั้งก้อนล้ม */
  var first = R_DATA;
  var count = students.length ? students[students.length - 1].row - first + 1 : 0;
  Object.keys(byCol).forEach(function (col) {
    var range = sh.getRange(first, Number(col), count, 1);
    var cur = range.getValues();
    byCol[col].forEach(function (u) { cur[u.row - first][0] = u.value; written++; });
    range.setValues(cur);
  });
  return written;
}


/* ══════ 03_Score.gs ══════ */

/**
 * AssignCheck V2 — เครื่องคำนวณคะแนนสรุปเข้า SGS
 *
 * ถังคะแนน 8 ถัง = 8 ช่องในหน้า SGS
 *   ก่อนกลางภาค : work1(10) quiz1(10) att1(5)  mid(20)
 *   หลังกลางภาค : work2(10) quiz2(10) att2(5)  fin(30)
 */

var BUCKET_OF = {
  'WORK|1': 'work1', 'QUIZ|1': 'quiz1', 'ATT|1': 'att1', 'MID|1': 'mid',
  'WORK|2': 'work2', 'QUIZ|2': 'quiz2', 'ATT|2': 'att2', 'FIN|2': 'fin'
};
var BUCKET_ORDER = ['work1', 'quiz1', 'att1', 'mid', 'work2', 'quiz2', 'att2', 'fin'];

function scoreSettings_(cfg) {
  return {
    weight: {
      work1: num_(cfg.w_work1, 10), quiz1: num_(cfg.w_quiz1, 10), att1: num_(cfg.w_att1, 5),  mid: num_(cfg.w_mid, 20),
      work2: num_(cfg.w_work2, 10), quiz2: num_(cfg.w_quiz2, 10), att2: num_(cfg.w_att2, 5),  fin: num_(cfg.w_fin, 30)
    },
    attMode: String(cfg.att_mode || 'ratio').toLowerCase(),
    attW: { 'ม': num_(cfg['att_w_มา'], 1), 'ส': num_(cfg['att_w_สาย'], 0.5), 'ล': num_(cfg['att_w_ลา'], 1), 'ข': num_(cfg['att_w_ขาด'], 0) },
    attD: { 'ม': 0, 'ส': num_(cfg['att_d_สาย'], 0.25), 'ล': num_(cfg['att_d_ลา'], 0), 'ข': num_(cfg['att_d_ขาด'], 0.5) },
    minPct: num_(cfg.att_min_pct, 80),
    countLeave: cfg['att_count_ลา'] === undefined ? true : bool_(cfg['att_count_ลา']),
    ungraded: String(cfg.ungraded_mode || 'ignore').toLowerCase(),
    // เกณฑ์ผ่านตั้งต้น (% ของคะแนนเต็ม) — ว่าง/อ่านไม่ออก = null คือไม่ตรวจอะไรเลย
    // ต้องเป็น null ไม่ใช่ 0 เพราะ 0 แปลว่า "ผ่านหมดทุกคน" ซึ่งคนละเรื่องกับ "ไม่ตรวจ"
    passPct: passPct_(cfg.pass_default_pct),
    digits: num_(cfg.round_digits, 0),
    roundMode: String(cfg.round_mode || 'half').toLowerCase(),
    cuts: parseCuts_(cfg.grade_cuts)
  };
}

/** อ่านเกณฑ์ผ่านตั้งต้น — คืน null เมื่อว่างหรืออ่านไม่ออก (คนละความหมายกับ 0)
 *  ⚠️ ต้องตรงกับ settingsFrom().passPct ใน js/score.js เสมอ */
function passPct_(v) {
  var s = String(v === undefined || v === null ? '' : v).trim();
  if (s === '') return null;
  var x = Number(s);
  return isNaN(x) ? null : x;
}

/**
 * เกณฑ์ผ่านของรายการนี้ — คืน null เมื่อไม่ต้องตรวจ
 *
 * เก็บเป็นคะแนนดิบ ไม่ใช่ % เพื่อให้ครูอ่านเทียบกับคะแนนเต็มในแถวเหนือมันได้ทันที
 * ลำดับ: เกณฑ์ของรายการนั้นเอง → ค่าตั้งต้นเป็น % จาก ⚙️ ตั้งค่า → ไม่ตรวจ
 *
 * ⚠️ ต้องตรงกับ passMarkOf() ใน js/score.js เสมอ (test/parity.mjs คุมไว้)
 */
function passMarkOf_(c, S) {
  if (!c || c.kind === 'ATT' || c.kind === 'SUM') return null;
  if (c.pass !== null && c.pass !== undefined && c.pass !== '') {
    var p = Number(c.pass);
    return isNaN(p) ? null : p;
  }
  var full = c.max == null ? 0 : Number(c.max);
  if (S == null || S.passPct == null || !(full > 0)) return null;
  return full * S.passPct / 100;
}

/**
 * นักเรียนคนนี้ผ่านเกณฑ์ของรายการนี้ไหม
 * true = ผ่าน · false = ไม่ผ่าน · null = ตัดสินไม่ได้ (ไม่ได้ตั้งเกณฑ์ หรือยังไม่ตรวจ)
 *
 * "ยังไม่ตรวจ" ต้องไม่นับเป็นไม่ผ่าน ไม่งั้นวันแรกที่สร้างข้อสอบ ทั้งห้องจะติดธงทันที
 * ส่วน "ไม่ส่ง" (x) นับเป็น 0 คะแนน = ไม่ผ่าน ซึ่งตรงกับความจริง
 *
 * ⚠️ ต้องตรงกับ passOf() ใน js/score.js เสมอ
 */
function passOf_(c, raw, S) {
  var mark = passMarkOf_(c, S);
  if (mark === null) return null;
  var w = parseWork_(raw);
  if (w.status === 'none') return null;
  return w.score >= mark;
}

/**
 * งานส่งที่ครูเริ่มตรวจแล้ว (บันทึกให้ใครสักคนแล้ว) — ช่องที่ยังว่างของชิ้นนั้นแปลว่า "ยังไม่ส่ง"
 * แอป v3.15 เลิกมีปุ่ม "ไม่ส่ง" ของงานส่ง ครูกดแค่คนที่ส่ง · งานที่ยังไม่ได้ตรวจของใครเลยยังเป็น "ยังไม่ตรวจ"
 * ข้อสอบไม่เข้ากติกานี้ (ช่องว่าง = ครูยังกรอกไม่ครบ)
 *
 * ⚠️ ต้องตรงกับ blankMissCols() ใน js/score.js เสมอ
 * @return { "<คีย์คอลัมน์>": true } เฉพาะงานส่งที่เริ่มตรวจแล้ว
 */
function blankMissCols_(data) {
  var V = data.values || {};
  var out = {};
  (data.columns || []).forEach(function (c) {
    if (c.kind !== 'WORK') return;
    var vals = V[c.key] || {};
    var started = (data.students || []).some(function (s) { return parseWork_(vals[s.sid]).status !== 'none'; });
    if (started) out[c.key] = true;
  });
  return out;
}

/** ค่าที่ใช้คิดจริงของช่องนี้ — ช่องว่างของงานที่เริ่มตรวจแล้ว = ไม่ส่ง */
function effectiveRaw_(raw, blankMiss) {
  return blankMiss && parseWork_(raw).status === 'none' ? NOT_SUBMITTED : raw;
}

var DEFAULT_CUTS_ = '80:4,75:3.5,70:3,65:2.5,60:2,55:1.5,50:1,0:0';

/**
 * แปลงข้อความเกณฑ์เกรด "80:4,75:3.5,…" เป็นรายการช่วง
 *
 * ต้องเช็คว่าเป็นตัวเลขจริง ๆ — ของเดิมใช้ num_() ที่แปลงค่าที่อ่านไม่ออกเป็น 0
 * แล้วค่อยกรอง isNaN ทีหลัง ซึ่งกรองไม่ออกสักตัวเพราะไม่มีทางเป็น NaN แล้ว
 * ผลคือพิมพ์ผิดตัวเดียว เช่น "8O:4" (ตัว O แทนเลขศูนย์) เกณฑ์นั้นกลายเป็น 0:4
 * นักเรียนที่ได้ 0 คะแนนก็จะได้เกรด 4 กันทั้งห้องโดยไม่มีอะไรเตือน
 *
 * ⚠️ ต้องตรงกับ parseCuts() ใน js/score.js เสมอ (test/parity.mjs คุมไว้)
 */
function parseCuts_(s) {
  var good = String(s || DEFAULT_CUTS_)
    .split(',').map(function (p) {
      var kv = p.split(':');
      var raw = String(kv[0] === undefined || kv[0] === null ? '' : kv[0]).trim();
      var min = Number(raw);
      var grade = String(kv[1] === undefined || kv[1] === null ? '' : kv[1]).trim();
      return { min: min, grade: grade, ok: raw !== '' && isFinite(min) && grade !== '' };
    }).filter(function (c) { return c.ok; })
      .map(function (c) { return { min: c.min, grade: c.grade }; });

  // พังทั้งชุด → ใช้เกณฑ์มาตรฐาน ดีกว่าปล่อยให้ตัดเกรดมั่ว
  var out = good.length ? good : parseCuts_(DEFAULT_CUTS_);
  out.sort(function (a, b) { return b.min - a.min; });
  return out;
}

function roundScore_(v, digits, mode) {
  var f = Math.pow(10, digits);
  var x = v * f;
  if (mode === 'up')   x = Math.ceil(x - 1e-9);
  else if (mode === 'down') x = Math.floor(x + 1e-9);
  else x = Math.round(x - 1e-9 + (x >= 0 ? 2e-9 : 0));
  return x / f;
}

/**
 * คำนวณคะแนนของทั้งห้อง
 * @return { rows: [{ sid, no, name, work1..fin, total, grade, pct, flag }], columnsPerBucket }
 */
function computeClassScores_(data, settings) {
  var S = settings;
  var byBucket = {};
  BUCKET_ORDER.forEach(function (b) { byBucket[b] = []; });
  data.columns.forEach(function (c) {
    var b = BUCKET_OF[c.kind + '|' + c.half];
    if (b) byBucket[b].push(c);
  });
  var missBlank = blankMissCols_(data);

  var rows = data.students.map(function (st) {
    var r = { sid: st.sid, no: st.no, name: st.name };
    var attStat = { total: 0, present: 0, missing: 0 };
    var pending = 0, filled = 0, late = 0, dataN = 0;
    var failed = [];   // ชื่อรายการที่คนนี้สอบไม่ผ่านเกณฑ์ (เรียงซ้าย→ขวาตามชีต)

    BUCKET_ORDER.forEach(function (b) {
      var cols = byBucket[b];
      var w = S.weight[b];

      if (b === 'att1' || b === 'att2') {
        var checked = 0, gained = 0, deducted = 0;
        cols.forEach(function (c) {
          var v = String((data.values[c.key] || {})[st.sid] || '').trim();
          if (!v || ATT_CODES.indexOf(v) < 0) return;      // ยังไม่ได้เช็คคาบนี้
          checked++;
          gained   += S.attW[v] || 0;
          deducted += S.attD[v] || 0;
          attStat.total++;
          if (v === 'ม' || v === 'ส' || (v === 'ล' && S.countLeave)) attStat.present++;
        });
        // ยังไม่เช็คสักคาบ = ยังไม่มีข้อมูล → 0 (ไม่ใช่ให้เต็มไว้ก่อน)
        var raw = S.attMode === 'deduct' ? Math.max(0, w - deducted) : w * (gained / (checked || 1));
        r[b] = checked ? clampRound_(raw, w, S) : 0;
        r['_has_' + b] = checked > 0;
        r['_' + b + '_n'] = checked;
        if (checked) dataN++;
        return;
      }

      var got = 0, max = 0, blank = 0;
      cols.forEach(function (c) {
        var full = c.max == null ? 0 : c.max;
        var raw = effectiveRaw_((data.values[c.key] || {})[st.sid], missBlank[c.key]);
        var w = parseWork_(raw);
        if (passOf_(c, raw, S) === false) failed.push(c.label || c.id);
        if (w.status === 'none') {
          blank++;
          if (S.ungraded === 'zero') max += full;             // นับเป็น 0 คะแนน
          return;                                            // ignore = ไม่นับในตัวหาร
        }
        max += full; filled++;
        if (w.status === 'late') late++;
        if (w.status === 'miss') return;                      // ไม่ส่ง = 0 คะแนน
        got += w.score;
      });
      pending += blank;
      r[b] = max > 0 ? clampRound_(w * (got / max), w, S) : 0;
      r['_has_' + b] = max > 0;
      r['_' + b + '_n'] = cols.length - blank;
      r['_' + b + '_of'] = cols.length;
      if (max > 0) dataN++;
    });

    r.total = BUCKET_ORDER.reduce(function (a, b) { return a + r[b]; }, 0);
    r.total = roundScore_(r.total, S.digits, S.roundMode);
    r.pct = attStat.total ? Math.round(attStat.present / attStat.total * 1000) / 10 : 100;
    r.attN = attStat.total;
    r.dataN = dataN;          // จำนวนช่อง SGS ที่มีข้อมูลจริง (0 = ยังไม่ได้กรอกอะไรเลย)
    r.pending = pending;
    r.late = late;
    r.failed = failed;
    r.failN = failed.length;

    // ถือว่าจบเทอมเมื่อกรอกคะแนนปลายภาคของคนนี้แล้ว
    // ใช้ parseWork_ ไม่ใช่ || '' — คะแนนปลายภาค 0 (ตัวเลข) ต้องนับว่ากรอกแล้ว ไม่งั้นคนได้ 0 ไม่ติดธงเสี่ยงติด 0
    var termDone = byBucket.fin.some(function (c) {
      return parseWork_((data.values[c.key] || {})[st.sid]).status !== 'none';
    });

    var flags = [];
    if (attStat.total > 0 && r.pct < S.minPct) flags.push('มส (เวลาเรียน ' + r.pct + '%)');
    if (pending > 0) flags.push('ยังไม่ตรวจ ' + pending + ' รายการ');
    if (failed.length) flags.push('ไม่ผ่านเกณฑ์ ' + failed.length + ' รายการ (' + failed.join(', ') + ')');
    if (termDone && filled > 0 && pending === 0 && r.total < 50) flags.push('เสี่ยงติด 0');
    r.flag = flags.join(' · ');
    // ยังไม่มีข้อมูลสักช่อง = ยังตัดเกรดไม่ได้ (อย่าโชว์ 0 ให้เข้าใจผิดว่าตก)
    if (dataN === 0) r.grade = '—';
    else if (attStat.total > 0 && r.pct < S.minPct) r.grade = 'มส';
    else r.grade = gradeOf_(r.total, S.cuts);

    return r;
  });

  return { rows: rows, buckets: byBucket, missBlank: missBlank };
}

function clampRound_(v, max, S) {
  var x = roundScore_(v, S.digits, S.roundMode);
  return Math.max(0, Math.min(max, x));
}

function gradeOf_(total, cuts) {
  for (var i = 0; i < cuts.length; i++) if (total >= cuts[i].min) return cuts[i].grade;
  return '0';
}

/**
 * จัดผลคำนวณให้ตรงแถวจริงของนักเรียนแต่ละคน ก่อนเขียนลงบล็อกสรุป
 *
 * รายชื่อในชีตมีแถวว่างคั่นกลางได้ (ครูลบชื่อคนที่ย้ายออกแต่ไม่ได้ลบแถวทิ้ง)
 * ทั้ง studentsOf_ และ readClassBySheet_ ข้ามแถวเหล่านี้ด้วยเกณฑ์เดียวกัน
 * ลำดับคนจึงตรงกันเสมอ จับคู่ตามลำดับได้เลย (เลขประจำตัวซ้ำ/ว่างก็ไม่สับสน)
 *
 * @param rows     ผลจาก computeClassScores_ (เรียงตาม data.students)
 * @param students ผลจาก studentsOf_ (มีเลขแถวจริงติดมา)
 * @return { start, height, rows } — rows[i] คือแถว start+i · null = แถวว่าง (ล้างทิ้ง)
 *         คืน null เมื่อไม่มีอะไรให้เขียน
 */
function summaryBlock_(rows, students) {
  var n = Math.min(rows.length, students.length);
  if (!n) return null;

  var start = students[0].row;
  var height = students[n - 1].row - start + 1;
  var out = [];
  for (var i = 0; i < height; i++) out.push(null);
  for (var j = 0; j < n; j++) out[students[j].row - start] = rows[j];
  return { start: start, height: height, rows: out };
}

/** คำนวณแล้วเขียนกลับลงบล็อกสรุปในแท็บ */
function recalcClass_(classId) {
  var sh = sheetForClass_(classId);
  if (!sh) throw new Error('ไม่พบห้องเรียน: ' + classId);
  ensureLayout_(sh);   // คำนวณแล้วต้องเขียนคะแนนสรุปลงแถวนักเรียน ต้องอัปโครงก่อน
  var data = readClassBySheet_(sh);
  // แถว 2 เลื่อน (ดู keepMeta_ ใน 02_ClassSheet.gs) — data.meta แก้ไว้แล้ว ตรงนี้เขียนลงชีตให้ถาวร
  if (META_DRIFT_[data.meta.sheetName]) repairClassMeta_(sh);
  var S = scoreSettings_(getConfig_());
  var res = computeClassScores_(data, S);

  /* ให้แน่ใจว่าคอลัมน์สรุปมีครบ (กรณีไฟล์เก่า)
   *
   * ต้องเช็คก่อนว่าขาดจริงไหม แล้วค่อยเรียก ensureColumn_ เฉพาะตัวที่ขาด
   * ของเดิมยิงครบทั้ง 12 ตัวทุกครั้ง และ ensureColumn_ แต่ละครั้งอ่านหัวคอลัมน์
   * ทั้งแท็บใหม่หมดแล้วเขียนทับชื่อ/คะแนนเต็มซ้ำของเดิม — คุยกับ Google ~80 รอบ
   * ต่อการคำนวณ 1 ครั้ง ทั้งที่แทบทุกครั้งไม่มีอะไรขาดเลย
   *
   * นี่คือคำสั่งที่ตามหลังการกรอกคะแนนทุกครั้ง (setCells + recalc)
   * จึงเป็นต้นเหตุหลักที่ครูรู้สึกว่า "กดแล้วรอ"
   */
  var colOf = {};
  var cols0 = columnsOf_(sh);
  cols0.forEach(function (c) { if (c.kind === 'SUM') colOf[c.id] = c.col; });

  var missing = SUM_COLS.filter(function (sc) { return !colOf[parseKey_(sc.key).id]; });
  if (missing.length) {
    missing.forEach(function (sc) { ensureColumn_(sh, sc.key, sc.label, sc.max); });
    colOf = {};
    columnsOf_(sh).forEach(function (c) { if (c.kind === 'SUM') colOf[c.id] = c.col; });
  }

  if (res.rows.length) {
    var order = ['work1', 'quiz1', 'att1', 'mid', 'work2', 'quiz2', 'att2', 'fin', 'total', 'grade', 'pct', 'flag'];
    var cellOf = function (r, id) {
      // ช่องที่ยังไม่มีข้อมูล ปล่อยว่างไว้ อย่าเขียน 0 ให้เข้าใจผิดว่าได้ 0 คะแนน
      if (BUCKET_ORDER.indexOf(id) >= 0) return r['_has_' + id] ? r[id] : '';
      if (id === 'total') return r.dataN ? r.total : '';
      if (id === 'pct')   return r.attN ? r.pct + '%' : '';
      return r[id] === undefined ? '' : r[id];
    };

    /* บล็อกสรุปอยู่ขวาสุดและเรียงตาม SUM_COLS เสมอ (ensureColumn_ แทรกคอลัมน์อื่น
     * ไว้ก่อนหน้ามันเสมอ) จึงเขียนรวดเดียวได้ — 1 รอบแทน 12 รอบ
     * ถ้าไฟล์เก่าเรียงไม่ตรง ก็ถอยไปเขียนทีละคอลัมน์เหมือนเดิม ไม่เสี่ยงเขียนผิดช่อง */
    var run = order.filter(function (id) { return !!colOf[id]; });
    var solid = run.length === order.length && run.every(function (id, i) {
      return colOf[id] === colOf[run[0]] + i;
    });

    /* ต้องรู้แถวจริงของแต่ละคน อย่าไล่เขียนติดกันลงไปจากแถวแรก
     * readClassBySheet_ ข้ามแถวว่างทิ้ง (ครูลบชื่อคนที่ย้ายออกแต่ไม่ได้ลบแถว)
     * ถ้าเขียนไล่จาก R_DATA ติดกันรวดเดียว คะแนนสรุปของทุกคนใต้แถวว่าง
     * จะเลื่อนขึ้นไปสวมของคนข้างบน โดยช่องของคนสุดท้ายค้างว่าง — ไม่มีอะไรเตือนเลย */
    var block = summaryBlock_(res.rows, studentsOf_(sh));

    if (block) {
      if (solid) {
        sh.getRange(block.start, colOf[run[0]], block.height, run.length).setValues(
          block.rows.map(function (r) {
            return r === null ? run.map(function () { return ''; })
                              : run.map(function (id) { return cellOf(r, id); });
          }));
      } else {
        run.forEach(function (id) {
          sh.getRange(block.start, colOf[id], block.height, 1).setValues(
            block.rows.map(function (r) { return [r === null ? '' : cellOf(r, id)]; }));
        });
      }

      var flagCol = colOf['flag'];
      if (flagCol) sh.getRange(block.start, flagCol, block.height, 1)
        .setFontSize(9).setFontColor('#c62828').setHorizontalAlignment('left');
    }
  }

  upsertClassRow_(data.meta, data.students.length);
  SpreadsheetApp.flush();
  return { meta: data.meta, rows: res.rows };
}

// ── เรียกจากเมนู ────────────────────────────────────────────

function recalcActiveSheet() {
  var sh = ss_().getActiveSheet();
  var cid = String(sh.getRange(R_META, 1).getValue());
  if (!cid) { SpreadsheetApp.getUi().alert('แท็บนี้ไม่ใช่แท็บห้องเรียน'); return; }
  recalcClass_(cid);
  SpreadsheetApp.getUi().alert('คำนวณคะแนนสรุปเรียบร้อย ✅');
}

function recalcAllClasses() {
  var list = listClasses_();
  list.forEach(function (c) {
    try { recalcClass_(c.classId); } catch (e) { console.error(c.classId, e); }
  });
  try { SpreadsheetApp.getUi().alert('คำนวณครบ ' + list.length + ' ห้องแล้ว ✅'); } catch (e) {}
}


/* ══════ 04_Api.gs ══════ */

/**
 * AssignCheck V2 — Web API (เว็บแอปบน GitHub Pages เรียกเข้ามาที่นี่)
 *
 * เรียกด้วย POST เท่านั้น และตั้ง Content-Type เป็น text/plain
 * เพื่อเลี่ยง CORS preflight ที่ Apps Script ตอบไม่ได้
 *
 *   body = { key: "<apiKey>", action: "<ชื่อคำสั่ง>", payload: {...} }
 */

/**
 * เปิดลิงก์ /exec ตรง ๆ ในเบราว์เซอร์
 *
 * หน้าครูกับหน้านักเรียนอยู่บน GitHub Pages ทั้งคู่ (ตั้งแต่ 3.14 เลิกให้ Apps Script เสิร์ฟหน้าเว็บเอง)
 * ลิงก์นี้มีไว้ให้หน้าเว็บเรียก API เท่านั้น ใครเปิดตรง ๆ ได้หน้าบอกทางแทนหน้าขาว
 *
 *   ?api=1 = ข้อมูลสาธารณะเป็น JSON (เวอร์ชัน · Client ID ของปุ่มเข้าสู่ระบบด้วย Google)
 *            ไม่มีความลับ — Google Client ID ถูกออกแบบมาให้เปิดเผยได้อยู่แล้ว
 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.api === '1') return apiInfo_();

  // ลิงก์เก่าที่อาจยังค้างในบุ๊กมาร์ก/กลุ่มไลน์ (หน้าครู · หน้านักเรียน ?page=student)
  var student = p.page === 'student' || p.s === '1';
  return HtmlService.createHtmlOutput(
    '<div style="font-family:system-ui,sans-serif;max-width:440px;margin:60px auto;padding:0 20px;' +
    'line-height:1.8;color:#56635d;text-align:center">' +
    '<div style="font-size:18px;font-weight:700;color:#131917;margin-bottom:8px">' +
    (student ? 'หน้าดูผลของนักเรียนย้ายที่แล้ว' : 'ลิงก์นี้ไม่ใช่หน้าแอป') + '</div>' +
    '<div style="font-size:14px">' +
    (student
      ? 'ขอลิงก์ใหม่หรือสแกน QR จากครูประจำวิชา'
      : 'AssignCheck เปิดจากลิงก์ GitHub Pages ของโรงเรียน<br>ลิงก์นี้มีไว้ให้แอปส่งข้อมูลเข้าชีตเท่านั้น') +
    '</div></div>')
    .setTitle('AssignCheck');
}

function apiInfo_() {
  var cfg = getConfig_();
  return json_({
    ok: true,
    service: 'AssignCheck V2',
    version: SERVER_VERSION,
    time: new Date().toISOString(),
    clientId: String(cfg.oauth_client_id || ''),
    googleSignIn: !!String(cfg.oauth_client_id || '').trim()
  });
}

/**
 * ตรวจ ID token จาก Google แล้วเทียบกับรายชื่ออีเมลที่อนุญาต
 * ผลลัพธ์ถูกแคชไว้ เพื่อไม่ต้องยิงออกเน็ตทุกคำขอ (ช้า)
 */
function verifyIdToken_(idToken, cfg) {
  if (!idToken) return null;

  var cache = CacheService.getScriptCache();
  var ck = 'idt_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  var hit = cache.get(ck);
  if (hit) return JSON.parse(hit);

  var resp = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) return null;

  var info;
  try { info = JSON.parse(resp.getContentText()); } catch (e) { return null; }

  var clientId = String(cfg.oauth_client_id || '').trim();
  if (!clientId) throw new Error('ยังไม่ได้ตั้ง oauth_client_id ในแท็บ ⚙️ ตั้งค่า');
  if (String(info.aud) !== clientId) return null;
  if (String(info.email_verified) !== 'true') return null;

  var expMs = Number(info.exp) * 1000;
  if (!(expMs > Date.now())) return null;

  var email = String(info.email || '').toLowerCase();
  if (!isAllowedEmail_(email, cfg)) throw new Error('บัญชี ' + email + ' ไม่มีสิทธิ์ใช้ไฟล์นี้');

  var user = { email: email, name: info.name || email };
  var ttl = Math.max(60, Math.min(1800, Math.floor((expMs - Date.now()) / 1000) - 60));
  cache.put(ck, JSON.stringify(user), ttl);
  return user;
}

/** ว่างไว้ = อนุญาตเฉพาะเจ้าของไฟล์ (คนที่ deploy) */
function isAllowedEmail_(email, cfg) {
  var raw = String(cfg.allowed_emails || '').trim();
  if (!raw) {
    var owner = '';
    try { owner = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (e) {}
    return !owner || owner === email;
  }
  return raw.toLowerCase().split(/[,\s;]+/).filter(String).indexOf(email) >= 0;
}

// ── บัตรผ่านของแอป (จำการเข้าสู่ระบบ) ─────────────────────────

/**
 * ทำไมต้องออกบัตรเอง แทนที่จะใช้ ID token ของ Google ตรง ๆ
 *
 * ID token อายุแค่ 1 ชั่วโมง ปิดเว็บแล้วเปิดใหม่จึงต้องให้ Google ล็อกอินให้เงียบ ๆ
 * ซึ่งล้มบ่อยในชีวิตจริง — Safari/iPhone บล็อกคุกกี้ที่มันต้องใช้ · มีหลายบัญชี Google
 * ในเบราว์เซอร์ก็เลือกให้เองไม่ได้ · Google พักการล็อกอินอัตโนมัติ 10 นาทีหลังครั้งก่อน
 * ผลคือครูเจอหน้าเข้าสู่ระบบแทบทุกครั้งที่เปิดเว็บ
 *
 * ตรวจ ID token ผ่านครั้งเดียว ชีตจึงออกบัตรของตัวเองให้ อายุ SESSION_DAYS_ วัน
 * และออกใบใหม่ให้เมื่อใบที่ถืออยู่เก่ากว่า 1 วัน = เปิดแอปอย่างน้อยเดือนละครั้งไม่ต้องล็อกอินอีก
 *
 * รูปแบบ:  v1.<หมดอายุ ms>.<อีเมล base64>.<ลายเซ็น HMAC-SHA256>
 * กุญแจเซ็นมาจาก apiKey — คนที่รู้ apiKey เข้าได้ทุกอย่างอยู่แล้ว จึงไม่ได้เปิดช่องใหม่ และได้ 2 อย่างฟรี
 *   · เอาอีเมลออกจาก allowed_emails = บัตรของคนนั้นใช้ไม่ได้ทันที (ตรวจทุกคำขอ)
 *   · สร้างรหัสลับใหม่ = บัตรทุกใบทุกเครื่องใช้ไม่ได้ (ออกจากระบบทุกเครื่อง)
 */
var SESSION_DAYS_ = 30;
var DAY_MS_ = 24 * 60 * 60 * 1000;

function sessionSig_(body, cfg) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(body, 'assigncheck-session:' + String(cfg.apiKey)));
}

/** ออกบัตรผ่านให้อีเมลนี้ — คืน { token, exp } ให้หน้าเว็บเก็บไว้ */
function issueSession_(email, cfg) {
  var exp = Date.now() + SESSION_DAYS_ * DAY_MS_;
  var body = 'v1.' + exp + '.' + Utilities.base64EncodeWebSafe(String(email).toLowerCase());
  return { token: body + '.' + sessionSig_(body, cfg), exp: exp };
}

/** ใบที่ถืออยู่ออกมาเกิน 1 วันแล้ว — ถึงเวลาต่ออายุ */
function sessionDue_(exp) {
  return exp - Date.now() < (SESSION_DAYS_ - 1) * DAY_MS_;
}

/**
 * ตรวจบัตรผ่าน — ทำในเครื่องล้วน ๆ ไม่ต้องยิงไปถาม Google จึงเร็วกว่าตรวจ ID token
 * @returns {{email, exp}} หรือ null ถ้าบัตรใช้ไม่ได้ (ปลอม · หมดอายุ · รหัสลับเปลี่ยน)
 * @throws ถ้าบัตรแท้แต่อีเมลไม่มีสิทธิ์แล้ว — หน้าเว็บจะได้รู้ว่าล็อกอินใหม่ด้วยบัญชีเดิมก็ไม่ช่วย
 */
function verifySession_(token, cfg) {
  var parts = String(token || '').split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  if (!sameText_(parts[3], sessionSig_(parts.slice(0, 3).join('.'), cfg))) return null;

  var exp = Number(parts[1]);
  if (!(exp > Date.now())) return null;

  var email;
  try { email = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[2])).getDataAsString(); }
  catch (e) { return null; }
  if (!email) return null;
  if (!isAllowedEmail_(email, cfg)) throw new Error('บัญชี ' + email + ' ไม่มีสิทธิ์ใช้ไฟล์นี้');
  return { email: email, exp: exp };
}

/** เทียบข้อความโดยใช้เวลาเท่ากันทุกกรณี — กันการเดาลายเซ็นทีละตัวจากเวลาที่ตอบ */
function sameText_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}


function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'อ่านคำขอไม่ได้ (JSON ไม่ถูกต้อง)' });
  }
  return handle_(req);
}


function handle_(req) {

  var cfg = getConfig_();
  if (!cfg.apiKey) return json_({ ok: false, error: 'ยังไม่ได้ติดตั้ง — เปิด Sheet แล้วกดเมนู 📗 AssignCheck → ติดตั้ง' });

  // ── ทางเข้าของนักเรียน: เปิดสาธารณะโดยตั้งใจ ──────────────
  // อ่านอย่างเดียว · คืนข้อมูลคนเดียว · ไม่แตะชีต (ดูกติกาใน 05_Student.gs)
  if (String(req.action || '') === 'studentGet') {
    if (!studentPortalOn_(cfg)) {
      return json_({ ok: false, error: 'ครูปิดหน้าดูผลของนักเรียนไว้อยู่' });
    }
    if (!studentRateOk_()) {
      return json_({ ok: false, error: 'มีการค้นหาถี่เกินไป กรุณาลองใหม่ในอีกสักครู่' });
    }
    try {
      var sview = studentViewFor_(studentGet_((req.payload || {}).sid), cfg);
      return json_({ ok: true, data: sview, version: SERVER_VERSION });
    } catch (serr) {
      return json_({ ok: false, error: String(serr && serr.message ? serr.message : serr) });
    }
  }

  // ผ่านได้ 3 ทาง เรียงตามความสะดวก
  //   1) บัตรผ่านที่ชีตออกให้เอง (ตรวจในเครื่อง ไม่ต้องยิงออกเน็ต)
  //   2) ID token จาก Google Sign-In — ผ่านแล้วออกบัตรผ่านให้
  //   3) รหัสลับ (วิธีสำรอง)
  var user;
  var session = null;   // บัตรผ่านใบใหม่ที่จะส่งกลับไปให้หน้าเว็บเก็บ (ถ้ามี)

  try {
    var held = verifySession_(req.session, cfg);
    if (held) {
      user = { email: held.email, name: held.email };
      if (sessionDue_(held.exp)) session = issueSession_(held.email, cfg);
    } else {
      user = verifyIdToken_(req.idToken, cfg);
      if (user) session = issueSession_(user.email, cfg);
    }
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err), code: 'FORBIDDEN' });
  }
  if (!user && String(req.key || '') !== String(cfg.apiKey)) {
    return json_({
      ok: false, code: 'AUTH',
      error: (req.session || req.idToken) ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' : 'ยังไม่ได้เข้าสู่ระบบ'
    });
  }

  var action = String(req.action || '');
  var pl = req.payload || {};
  if (user) pl.__user = user;

  /* คำสั่งที่อ่านอย่างเดียว ไม่ต้องเข้าคิวรอ lock
   *
   * ของเดิมทุกคำขอไปคว้า lock ตัวเดียวกันหมด เวลาครูกรอกคะแนนแล้วกดเปิดห้องอื่น
   * ต่อทันที คำสั่ง "อ่าน" จะต้องยืนรอคำสั่ง "เขียน" ที่แอปส่งเบื้องหลังให้เสร็จก่อน
   * = รอ 2 เด้ง 4-6 วินาที ทั้งที่การอ่านไม่ได้แก้อะไรในชีตเลย
   *
   * แลกกับการที่ค่าที่อ่านได้อาจเก่ากว่าคำสั่งเขียนที่ยังส่งไม่ถึงเสี้ยววินาที
   * ฝั่งเว็บกันไว้แล้วด้วยการทับค่าที่ยังค้างคิวลงไป (withPending ใน js/state.js)
   */
  // ซ่อมระดับชั้น/ห้องที่หายของทุกห้อง — ทำครั้งเดียวหลังอัปโค้ด (ดู healMetaOnce_)
  try { healMetaOnce_(); } catch (e) { console.error('healMetaOnce_: ' + e); }
  try { ensureWarmOnce_(); } catch (e) { console.error('ensureWarmOnce_: ' + e); }

  if (readOnlyReq_(action, pl)) return run_(action, pl, cfg, user, session);

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
  } catch (err) {
    return json_({ ok: false, error: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' });
  }

  try {
    return run_(action, pl, cfg, user, session);
  } finally {
    lock.releaseLock();
  }
}

/** คำสั่งใน batch ที่ทำให้คะแนนสรุปเปลี่ยน (updateColumn/deleteColumn คำนวณเองอยู่แล้ว) */
var RECALC_AFTER_ = { setCells: true, setStudents: true, addColumn: true };

/** คำสั่งที่ไม่แตะข้อมูลในชีตเลย */
var READ_ONLY_ACTIONS_ = { ping: true, bootstrap: true, getClass: true };

/** batch นับเป็น "อ่านอย่างเดียว" ต่อเมื่อทุกคำสั่งข้างในอ่านอย่างเดียวทั้งหมด
 *  (ตอนเปิดแอปยิง batch ของ bootstrap + getClass ซึ่งเข้าเงื่อนไขนี้พอดี) */
function readOnlyReq_(action, p) {
  if (READ_ONLY_ACTIONS_[action]) return true;
  if (action !== 'batch') return false;
  var ops = (p && p.ops) || [];
  if (!ops.length) return false;
  for (var i = 0; i < ops.length; i++) {
    if (!READ_ONLY_ACTIONS_[String((ops[i] && ops[i].action) || '')]) return false;
  }
  return true;
}

function run_(action, pl, cfg, user, session) {
  try {
    var out = { ok: true, data: dispatch_(action, pl, cfg), user: user, version: SERVER_VERSION };
    if (session) out.session = session;
    return json_(out);
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ── ตัวกระจายคำสั่ง ─────────────────────────────────────────

function dispatch_(action, p, cfg) {
  switch (action) {

    case 'ping':
      return { year: cfg.year, term: cfg.term, teacher: cfg.teacher, user: p.__user || null };

    case 'bootstrap':
      return { config: publicConfig_(cfg), classes: listClasses_() };

    case 'saveConfig': {
      Object.keys(p.entries || {}).forEach(function (k) {
        if (k === 'apiKey') return;                       // ห้ามแก้รหัสลับผ่าน API
        setConfigValue_(k, p.entries[k]);
      });
      return publicConfig_(getConfig_());
    }

    // ── ห้องเรียน ───────────────────────────────────────────
    case 'getClass':
      return readClass_(p.classId);

    case 'createClass':
      return createClass_(p.meta || {}, normalizeStudents_(p.students || []));

    case 'updateClassMeta': {
      var sh = requireSheet_(p.classId);
      var cur = sh.getRange(R_META, 1, 1, 8).getValues()[0];
      var m = p.meta || {};
      var next = [
        cur[0],
        m.subject !== undefined ? m.subject : cur[1],
        m.subjectCode !== undefined ? m.subjectCode : cur[2],
        m.grade !== undefined ? m.grade : cur[3],
        m.room !== undefined ? m.room : cur[4],
        m.teacher !== undefined ? m.teacher : cur[5],
        m.year !== undefined ? m.year : cur[6],
        m.term !== undefined ? m.term : cur[7]
      ];
      sh.getRange(R_META, 1, 1, 8).setValues([next]);
      sh.getRange(R_TITLE, 1).setValue(
        '📘 ' + next[1] + ((next[3] || next[4]) ? '  ·  ' + [next[3], next[4]].filter(String).join('/') : '')
      );
      if (m.renameSheet !== false) {
        var want = buildSheetName_({ subject: next[1], grade: next[3], room: next[4] });
        if (want !== sh.getName()) sh.setName(safeSheetName_(want));
      }
      var data = readClassBySheet_(sh);
      upsertClassRow_(data.meta, data.students.length);
      return data.meta;
    }

    case 'deleteClass': {
      var sh2 = requireSheet_(p.classId);
      ss_().deleteSheet(sh2);
      delete SHEET_FOR_CLASS_MEMO_[p.classId];   // อยู่ใน batch เดียวกันแล้วเรียกซ้ำ จะได้ไม่ได้แท็บที่ลบไปแล้ว
      removeClassRow_(p.classId);
      return { deleted: p.classId };
    }

    // สำรองทั้งไฟล์ → ตั้งปี/ภาคเรียนใหม่ → ล้างคะแนนหรือลบห้องตามที่เลือก (ดู 09_NewTerm.gs)
    case 'newTerm':
      return newTerm_(p);

    // ── นักเรียน ────────────────────────────────────────────
    case 'setStudents': {
      var sh3 = requireSheet_(p.classId);
      setStudents_(sh3, normalizeStudents_(p.students || []));
      var d3 = readClassBySheet_(sh3);
      upsertClassRow_(d3.meta, d3.students.length);
      return d3;
    }

    // ── คอลัมน์ (คาบเรียน / ชิ้นงาน / ข้อสอบ) ───────────────
    case 'addColumn': {
      var sh4 = requireSheet_(p.classId);
      var spec = columnSpec_(p);
      ensureColumn_(sh4, spec.key, spec.label, spec.max, spec.desc, spec.pass);
      return readClassBySheet_(sh4);
    }

    case 'updateColumn': {
      var sh5 = requireSheet_(p.classId);
      ensureLayout_(sh5);                                  // ต้องมีแถวเกณฑ์ผ่านก่อนถึงจะเขียนลงไปได้
      var cols5 = columnsOf_(sh5);
      var hit = cols5.filter(function (c) { return c.key === p.key; })[0];
      if (!hit) throw new Error('ไม่พบคอลัมน์: ' + p.key);
      if (p.label !== undefined) sh5.getRange(R_LABEL, hit.col).setValue(p.label);
      if (p.max !== undefined)   sh5.getRange(R_MAX,   hit.col).setValue(p.max);
      if (p.desc !== undefined)  sh5.getRange(R_LABEL, hit.col).setNote(String(p.desc) || null);
      if (p.pass !== undefined) {
        // เทียบกับคะแนนเต็มค่าใหม่ถ้าแก้มาพร้อมกัน ไม่งั้นเทียบกับของเดิมในชีต
        sh5.getRange(R_PASS, hit.col).setValue(
          passValue_(p.pass, p.max !== undefined ? p.max : hit.max));
      }
      // เปลี่ยนคะแนนเต็มหรือเกณฑ์ผ่าน = คะแนนสรุปกับธงหมายเหตุเปลี่ยนตาม
      if (p.max !== undefined || p.pass !== undefined) recalcClass_(p.classId);
      return readClassBySheet_(sh5);
    }

    case 'deleteColumn': {
      var sh6 = requireSheet_(p.classId);
      deleteColumn_(sh6, p.key);
      recalcClass_(p.classId);        // ลบแล้วต้องคิดใหม่ ไม่งั้นคะแนนเดิมค้างอยู่ในชีต
      return readClassBySheet_(sh6);
    }

    // ── บันทึกค่า ───────────────────────────────────────────
    case 'setCells': {
      var sh7 = requireSheet_(p.classId);
      var n = writeCells_(sh7, p.cells || []);
      var out = { written: n };
      if (p.recalc) out.summary = recalcClass_(p.classId).rows;
      return out;
    }

    /**
     * ส่งงานค้างจากโหมดออฟไลน์เป็นชุดเดียว
     * ops: [{ action, payload }]  ทำตามลำดับ ข้ามตัวที่พัง แล้วรายงานกลับ
     */
    case 'batch': {
      var results = [];
      var dirty = {};   // ห้องที่คะแนน/รายชื่อเปลี่ยนในก้อนนี้ → ต้องเขียนบล็อกสรุปใหม่
      (p.ops || []).forEach(function (op, i) {
        try {
          results.push({ i: i, ok: true, data: dispatch_(op.action, op.payload || {}, cfg) });
          var cid = op.payload && op.payload.classId;
          if (cid && RECALC_AFTER_[op.action]) dirty[cid] = true;
        } catch (err) {
          results.push({ i: i, ok: false, error: String(err && err.message ? err.message : err) });
        }
      });

      /* เขียนบล็อกสรุปในชีตให้ตรงกับที่แอปเห็น
       *
       * แอปคำนวณสรุปเองในเครื่อง แต่ของเดิมไม่เคยสั่งให้ชีตคำนวณตามเลย
       * บล็อกสรุปในชีตจึงว่างเปล่า/ค้างค่าเก่า จนกว่าครูจะไปกด "💾 บันทึกลงชีต"
       * ในหน้าสรุปเอง ซึ่งแทบไม่มีใครรู้ว่าต้องกด
       *
       * ทำครั้งเดียวต่อห้องต่อก้อน (คิวรวมการกดหลายครั้งเป็นก้อนเดียวอยู่แล้ว)
       * คำนวณพลาดต้องไม่ทำให้งานที่เขียนสำเร็จแล้วถูกนับว่าล้มเหลว
       * ไม่งั้นแอปจะส่งคะแนนชุดเดิมซ้ำไม่รู้จบ */
      Object.keys(dirty).forEach(function (cid) {
        try { recalcClass_(cid); } catch (err) { console.error('recalc ' + cid, err); }
      });
      return { results: results };
    }

    // ── สรุป ────────────────────────────────────────────────
    case 'recalc':
      return recalcClass_(p.classId);

    case 'recalcAll':
      return listClasses_().map(function (c) {
        try { return { classId: c.classId, ok: true, rows: recalcClass_(c.classId).rows.length }; }
        catch (err) { return { classId: c.classId, ok: false, error: String(err) }; }
      });

    // รายงานปัญหาจากเครื่องครู — ยิงแล้วลืม ไม่คืนอะไรที่แอปต้องใช้
    // (ดู 07_ErrorLog.gs · แท็บจะถูกสร้างต่อเมื่อมีปัญหาเกิดขึ้นจริง)
    case 'logError':
      return logClientError_(p, p.__user || null);

    default:
      throw new Error('ไม่รู้จักคำสั่ง: ' + action);
  }
}

// ── ตัวช่วยของ API ──────────────────────────────────────────

function requireSheet_(classId) {
  var sh = sheetForClass_(classId);
  if (!sh) throw new Error('ไม่พบห้องเรียน: ' + classId);
  return sh;
}

function publicConfig_(cfg) {
  var out = {};
  Object.keys(cfg).forEach(function (k) { if (k !== 'apiKey') out[k] = cfg[k]; });
  return out;
}

function normalizeStudents_(list) {
  var seen = {};
  return list.map(function (s, i) {
    var sid = String(s.sid == null ? '' : s.sid).trim() || ('T' + (i + 1));
    while (seen[sid]) sid = sid + '_';           // กันเลขประจำตัวซ้ำ
    seen[sid] = true;
    return {
      no: String(s.no == null || s.no === '' ? (i + 1) : s.no).trim(),
      sid: sid,
      name: String(s.name == null ? '' : s.name).trim()
    };
  });
}

/**
 * แปลง payload เป็นรหัส/ชื่อ/คะแนนเต็มของคอลัมน์
 *   ATT  → ต้องมี date (YYYY-MM-DD) และ period
 *   WORK/QUIZ/MID/FIN → ต้องมี label และ max
 */
function columnSpec_(p) {
  var kind = String(p.kind || '').toUpperCase();
  var half = num_(p.half, 1);
  if (kind === 'MID') half = 1;
  if (kind === 'FIN') half = 2;

  if (kind === 'ATT') {
    var d = String(p.date || '').replace(/-/g, '');
    var period = num_(p.period, 1);
    if (!/^\d{8}$/.test(d)) throw new Error('รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
    if (period < 1) throw new Error('เลขคาบต้องมากกว่า 0');
    var id = d + '-' + period;
    return { key: makeKey_('ATT', half, id), label: attLabel_(id), max: '', desc: '', pass: '' };
  }

  if (['WORK', 'QUIZ', 'MID', 'FIN'].indexOf(kind) < 0) throw new Error('ประเภทคอลัมน์ไม่ถูกต้อง: ' + kind);
  var id2 = String(p.id || '').trim() || uid_(kind.charAt(0).toLowerCase());
  var label = String(p.label || '').trim();
  if (!label) throw new Error('กรุณาตั้งชื่อรายการ');
  var max = num_(p.max, 10);
  if (max <= 0) throw new Error('คะแนนเต็มต้องมากกว่า 0');
  return {
    key: makeKey_(kind, half, id2), label: label, max: max, desc: String(p.desc || ''),
    pass: passValue_(p.pass, max)
  };
}

/**
 * ตรวจค่าเกณฑ์ผ่านที่ส่งมา — คืน '' เมื่อไม่ตั้งเกณฑ์
 *
 * เกณฑ์เก็บเป็น "คะแนนดิบ" ไม่ใช่ % เพราะครูอ่านเทียบกับคะแนนเต็มในแถวบนได้ทันที
 * และไม่ต้องมาเดาว่าปัดเศษยังไงตอนคะแนนเต็มเป็นเลขคี่ (เต็ม 15 ผ่าน 50% = 7.5)
 */
function passValue_(v, max) {
  if (v === undefined || v === null || String(v).trim() === '') return '';
  var n = Number(v);
  if (!isFinite(n)) throw new Error('เกณฑ์ผ่านต้องเป็นตัวเลข');
  if (n < 0) throw new Error('เกณฑ์ผ่านต้องไม่ติดลบ');
  if (max != null && max !== '' && n > num_(max)) {
    throw new Error('เกณฑ์ผ่าน (' + n + ') มากกว่าคะแนนเต็ม (' + max + ') — ไม่มีใครผ่านได้เลย');
  }
  return n;
}


/* ══════ 05_Student.gs ══════ */

/**
 * AssignCheck V2 — หน้าดูผลของนักเรียน (เปิดสาธารณะ อ่านอย่างเดียว)
 *
 * ⚠️ ไฟล์นี้เป็นทางเข้าเดียวที่ "ไม่ต้องล็อกอิน" — ทุกอย่างในนี้ต้องปลอดภัยเสมอ
 *    กติกา 3 ข้อที่ห้ามละเมิด:
 *      1. อ่านอย่างเดียว ห้ามเขียนอะไรลงชีตเด็ดขาด
 *      2. คืนข้อมูลของนักเรียน "คนเดียว" ที่กรอกเลขประจำตัวถูกเท่านั้น
 *      3. ห้ามมีคำสั่งที่ไล่ดูรายชื่อทั้งหมดได้ (กัน bot กวาดข้อมูล)
 *
 * ครูปิดหน้านี้ได้ด้วยการตั้ง student_portal = off ในแท็บ ⚙️ ตั้งค่า
 */

var STU_CACHE_SEC = 180;      // แคชผลไว้ 3 นาที — ครูแก้คะแนนแล้วเห็นช้าสุด 3 นาที
var STU_MAX_LOOKUPS = 40;     // จำนวนครั้งที่ค้นได้ต่อ 1 ชั่วโมง (กันไล่สุ่มเลขทีละใบ)

function studentPortalOn_(cfg) {
  return String((cfg || getConfig_()).student_portal || 'on').toLowerCase() !== 'off';
}

/**
 * หน้าสรุปผลภาคเรียน (คะแนนรวม + เกรด) เปิดให้นักเรียนดูไหม — แยกจากการดูคะแนนรายชิ้น
 * ตั้งต้นเป็นปิด: เกรดเป็นเรื่องที่ครูอยากเลือกจังหวะประกาศเอง (เช่นหลังส่ง ปพ. แล้ว)
 * ชีตที่ติดตั้งก่อนมีคีย์นี้จะไม่มีแถวนี้เลย = ปิด จนกว่าครูจะเปิดจากหน้าตั้งค่า
 */
function studentSummaryOn_(cfg) {
  return String((cfg || getConfig_()).student_summary || 'off').toLowerCase() === 'on';
}

/**
 * ตัดข้อมูลสรุปผลออกเมื่อครูปิดไว้ — ตัดที่ฝั่งชีต ไม่ใช่แค่ซ่อนปุ่มในหน้าเว็บ
 * ไม่งั้นนักเรียนเปิดเครื่องมือของเบราว์เซอร์ก็เห็นเกรดได้อยู่ดี
 * แคชเก็บฉบับเต็มไว้ (ตัดตอนส่งออก) ครูเปิด/ปิดแล้วมีผลทันที ไม่ต้องรอแคชหมดอายุ
 */
function studentViewFor_(view, cfg) {
  cfg = cfg || getConfig_();
  var on = studentSummaryOn_(cfg);
  var hide = ['mid', 'fin'].filter(function (id) { return !studentExamOn_(id, cfg); });
  var S = on ? scoreSettings_(cfg) : null;
  var out = JSON.parse(JSON.stringify(view));
  out.summary = on;
  out.hidden = hide;
  (out.classes || []).forEach(function (c) {
    if (hide.length) hideExams_(c, hide);
    if (!on) { delete c.total; delete c.letter; delete c.termDone; }
    else studentProj_(c, S);
  });
  return out;
}

/**
 * เกรดประมาณการ (ยังไม่จบภาค) — ได้ ÷ คะแนนเต็มของช่องที่ตรวจแล้ว × 100 แล้วตัดเกรดตามเกณฑ์
 *
 * เกรดจริงคิดจากเต็ม 100 ช่วงกลางภาคปลายภาคยังว่าง นักเรียนที่ทำได้ 88% จึงเห็นเกรด 2
 * ตัวนี้ใช้แค่แสดงผลในหน้านักเรียน — ไม่เขียนลงชีต ไม่แตะเกรดจริงในบล็อกสรุป/SGS
 * ⚠️ ต้องเรียกหลัง hideExams_ — คิดจาก earned/outOf ที่ตัดคะแนนสอบที่ครูปิดไว้แล้ว
 *    ไม่งั้นเกรดประมาณจะบอกใบ้คะแนนสอบที่ยังไม่ประกาศ
 * ⚠️ สูตรเดียวกับ r.proj / r.projGrade ใน js/score.js (หน้าครู)
 */
function studentProj_(c, S) {
  if (!(c.outOf > 0)) return;
  var pct = roundScore_(Math.min(100, c.earned / c.outOf * 100), S.digits, S.roundMode);
  c.proj = pct;
  c.projLetter = c.att && c.att.risk ? 'มส' : gradeOf_(pct, S.cuts);
}

/**
 * คะแนนสอบกลางภาค (mid) / ปลายภาค (fin) ให้นักเรียนเห็นไหม — ครูเลือกจังหวะประกาศเอง
 * ตั้งต้นเป็นเปิด: ชีตที่ติดตั้งก่อนมีคีย์นี้ นักเรียนยังเห็นคะแนนสอบเหมือนเดิม
 */
function studentExamOn_(id, cfg) {
  return String((cfg || getConfig_())['student_' + id] || 'on').toLowerCase() !== 'off';
}

/**
 * ตัดคะแนนสอบที่ครูยังปิดไว้ออกจากข้อมูล 1 วิชา — ตัดที่ฝั่งชีตด้วยเหตุผลเดียวกับเกรด
 *
 * ต้องตัดคะแนนรวมกับเกรดทิ้งด้วย ไม่งั้นเอาคะแนนรวมลบส่วนที่เห็นก็ได้คะแนนสอบคืนมา
 * (เกรดก็เช่นกัน รู้ช่วงคะแนนรวมแล้วเดาคะแนนสอบได้) — หน้าเว็บจะขึ้นว่า "รอ" แทน
 * คะแนนสะสม (earned/outOf) คิดใหม่จากส่วนที่ยังเห็นอยู่
 */
function hideExams_(c, hide) {
  var earned = 0, outOf = 0;
  (c.buckets || []).forEach(function (b) {
    if (hide.indexOf(b.id) >= 0) { b.score = null; b.has = false; b.hidden = true; }
    if (b.has) { earned += Number(b.score) || 0; outOf += Number(b.max) || 0; }
  });
  c.earned = Math.round(earned * 100) / 100;
  c.outOf = Math.round(outOf * 100) / 100;

  // สถานะรายชิ้นก็บอกได้ว่าสอบแล้ว/ขาดสอบ/ผ่านเกณฑ์ไหม — เหลือแค่ชื่อกับคะแนนเต็ม
  (c.items || []).forEach(function (it) {
    if (hide.indexOf(it.bucket) < 0) return;
    it.hidden = true; it.status = 'none'; it.score = null;
    it.retake = false; it.orig = null; it.passed = null;
  });

  delete c.total; delete c.letter; delete c.termDone; delete c.failN;
}

/**
 * ทางเข้าหลัก — คืนข้อมูลของนักเรียน 1 คน
 * โยน Error ถ้าไม่พบ (ข้อความเดียวกันเสมอ ไม่บอกว่าเลขนี้มีอยู่จริงไหม)
 */
function studentGet_(sid) {
  sid = String(sid == null ? '' : sid).trim();
  if (!sid) throw new Error('กรอกเลขประจำตัวก่อน');
  if (sid.length > 30) throw new Error('เลขประจำตัวไม่ถูกต้อง');

  var cache = CacheService.getScriptCache();
  var hit = cache.get('stu_' + sid);
  if (hit) return JSON.parse(hit);

  // แคชหมดอายุ → อ่านชีตรอบเดียวแล้วเก็บของนักเรียน "ทุกคน" ไว้
  // คนถัดไปที่เข้ามาจะได้จากแคชทันที ไม่ต้องอ่านชีตซ้ำ
  var all = buildStudentViews_();
  var keys = Object.keys(all);
  for (var i = 0; i < keys.length; i += 40) {
    var chunk = {};
    keys.slice(i, i + 40).forEach(function (k) { chunk['stu_' + k] = JSON.stringify(all[k]); });
    try { cache.putAll(chunk, STU_CACHE_SEC); } catch (e) {}
  }
  if (!all[sid]) throw new Error('ไม่พบเลขประจำตัวนี้ — ลองตรวจตัวเลขอีกครั้ง หรือถามครูผู้สอน');
  return all[sid];
}

/** จำกัดจำนวนครั้งที่ค้นได้ต่อชั่วโมง เพื่อไม่ให้ไล่สุ่มเลขประจำตัวทีละใบ */
function studentRateOk_() {
  var cache = CacheService.getScriptCache();
  var slot = 'rate_' + Math.floor(Date.now() / 3600000);
  var n = Number(cache.get(slot) || 0) + 1;
  cache.put(slot, String(n), 3900);
  return n <= STU_MAX_LOOKUPS * 20;   // เผื่อทั้งโรงเรียนเปิดพร้อมกัน แต่ยังกันบอทกวาด
}

/**
 * อ่านทุกแท็บห้องเรียนครั้งเดียว แล้วสร้างข้อมูลฝั่งนักเรียนของทุกคน
 * @return { "<เลขประจำตัว>": { sid, name, classes: [...] } }
 */
function buildStudentViews_() {
  var cfg = getConfig_();
  var S = scoreSettings_(cfg);
  var out = {};
  var now = new Date().toISOString();

  listClasses_().forEach(function (c) {
    var sh = sheetForClass_(c.classId);
    if (!sh) return;

    var data = readClassBySheet_(sh);
    var res = computeClassScores_(data, S);
    var byBucket = res.buckets;

    res.rows.forEach(function (r, idx) {
      var st = data.students[idx];
      if (!st || !st.sid) return;

      if (!out[st.sid]) out[st.sid] = { sid: st.sid, name: st.name || '', updated: now, classes: [] };
      if (!out[st.sid].name) out[st.sid].name = st.name || '';

      out[st.sid].classes.push(studentClassView_(data, r, st, byBucket, S, res.missBlank));
    });
  });

  return out;
}

/** ข้อมูลของนักเรียน 1 คน ในวิชา 1 วิชา */
function studentClassView_(data, r, st, byBucket, S, missBlank) {
  var V = data.values || {};

  // ── 8 ช่องคะแนนของ SGS ──
  var buckets = BUCKET_ORDER.map(function (id) {
    var b = STU_BUCKET_META[id];
    return {
      id: id, label: b.label, phase: b.phase, sgs: b.sgs,
      score: r[id], max: S.weight[id], has: !!r['_has_' + id]
    };
  });

  // คะแนนที่ครูกรอกแล้วเท่านั้น — ไม่เอาช่องว่างมาถ่วงให้ดูน่าตกใจ
  var earned = 0, outOf = 0;
  buckets.forEach(function (b) { if (b.has) { earned += b.score; outOf += b.max; } });

  // ── การเข้าเรียน ──
  var att = { 'ม': 0, 'ส': 0, 'ล': 0, 'ข': 0, checked: 0 };
  (data.columns || []).forEach(function (c) {
    if (c.kind !== 'ATT') return;
    var v = String((V[c.key] || {})[st.sid] || '').trim();
    if (ATT_CODES.indexOf(v) < 0) return;
    att[v]++; att.checked++;
  });

  // ── งานและข้อสอบรายชิ้น ──
  var items = [];
  BUCKET_ORDER.forEach(function (id) {
    (byBucket[id] || []).forEach(function (c) {
      if (c.kind === 'ATT') return;
      // งานส่งที่ครูเริ่มตรวจแล้ว ช่องว่าง = ยังไม่ส่ง (ไม่ใช่ "ครูยังไม่ได้ตรวจ") — กติกาเดียวกับคะแนนรวม
      var raw = effectiveRaw_((V[c.key] || {})[st.sid], (missBlank || {})[c.key]);
      var w = parseWork_(raw);
      var mark = passMarkOf_(c, S);
      items.push({
        label: c.label || c.id,
        desc: c.desc || '',
        kind: c.kind,
        exam: c.kind !== 'WORK',
        phase: c.half === 2 ? 2 : 1,
        bucket: id,
        max: c.max == null ? 0 : c.max,
        status: w.status,
        score: w.status === 'ok' || w.status === 'late' ? w.score : null,
        // สอบซ่อม: score คือคะแนนซ่อม (ใช้คิดจริง) · orig คือคะแนนครั้งแรก (null = ขาดสอบ)
        // ครูเลือกให้นักเรียนเห็นทั้งคู่ — ถามเรื่องคะแนนเมื่อไหร่ก็อธิบายจากหน้าเดียวกันได้
        retake: !!w.retake,
        orig: w.retake ? w.orig : null,
        // เกณฑ์ผ่านของชิ้นนี้ · null = ครูไม่ได้ตั้งเกณฑ์ไว้ จึงไม่ต้องบอกว่าผ่าน/ไม่ผ่าน
        pass: mark,
        passed: passOf_(c, raw, S)
      });
    });
  });

  // ถือว่าจบภาคเรียนเมื่อครูกรอกคะแนนปลายภาคของคนนี้แล้ว (เกณฑ์เดียวกับธง "เสี่ยงติด 0")
  // หน้าสรุปผลใช้บอกนักเรียนว่าเกรดที่เห็นยังเปลี่ยนได้อีกไหม
  var termDone = (byBucket.fin || []).some(function (c) {
    return parseWork_((V[c.key] || {})[st.sid]).status !== 'none';   // คะแนน 0 = กรอกแล้ว
  });

  return {
    subject: data.meta.subject || '',
    subjectCode: data.meta.subjectCode || '',
    grade: data.meta.grade || '',
    room: data.meta.room || '',
    no: st.no || '',
    buckets: buckets,
    earned: Math.round(earned * 100) / 100,
    outOf: Math.round(outOf * 100) / 100,
    fullTotal: 100,
    // คะแนนรวมทั้งภาคเรียนกับเกรด — ตัวเดียวกับที่ครูเห็นในบล็อกสรุปของชีต
    // (ต้องเป็นค่าที่ปัดเศษตามตั้งค่าแล้ว ไม่งั้นนักเรียนเห็นคนละเลขกับใบ SGS)
    total: r.total,
    letter: r.grade,
    termDone: termDone,
    att: {
      present: att['ม'], late: att['ส'], leave: att['ล'], absent: att['ข'],
      checked: att.checked, pct: r.pct, minPct: S.minPct,
      risk: att.checked > 0 && r.pct < S.minPct
    },
    items: items,
    pending: r.pending,
    failN: r.failN || 0
  };
}

var STU_BUCKET_META = {
  work1: { label: 'ส่งงาน',       phase: 1, sgs: 'ช่อง 1' },
  quiz1: { label: 'สอบเก็บคะแนน', phase: 1, sgs: 'ช่อง 2' },
  att1:  { label: 'เข้าเรียน',     phase: 1, sgs: 'ช่อง 3' },
  mid:   { label: 'สอบกลางภาค',   phase: 1, sgs: 'กลางภาค' },
  work2: { label: 'ส่งงาน',       phase: 2, sgs: 'ช่อง 10' },
  quiz2: { label: 'สอบเก็บคะแนน', phase: 2, sgs: 'ช่อง 11' },
  att2:  { label: 'เข้าเรียน',     phase: 2, sgs: 'ช่อง 12' },
  fin:   { label: 'สอบปลายภาค',   phase: 2, sgs: 'ปลายภาค' }
};


/* ══════ 06_Backup.gs ══════ */

/**
 * AssignCheck V2 — สำรองไฟล์อัตโนมัติ
 *
 * ทำไมต้องมี: ข้อมูลจริงทั้งหมดอยู่ใน Google Sheet ไฟล์เดียว ไม่มีฐานข้อมูล
 * สำรอง — ถ้าไฟล์เสีย ถูกลบผิด หรือมีคนแก้พลาดจนพังทั้งไฟล์ Google เก็บ
 * Version History ให้อยู่แล้วแต่กู้ยาก (ต้องรู้ว่าจะย้อนไปช่วงไหน)
 * ไฟล์นี้จึงทำสำเนาทั้งไฟล์แยกไว้ต่างหากเป็นระยะ กู้คืนได้ง่ายแค่เปิดไฟล์สำรอง
 *
 *   BACKUP_KEEP  ก้อนล่าสุด — เกินกว่านี้ลบก้อนเก่าสุดทิ้งอัตโนมัติ
 *
 * ติดตั้งทริกเกอร์อัตโนมัติทุกครั้งที่กด "🚀 ติดตั้ง / ซ่อมแซมโครงสร้าง"
 * (ดู setupWorkbook() ใน 01_Setup.gs) — ไม่ต้องตั้งอะไรเพิ่ม
 */

var BACKUP_FOLDER_NAME = 'AssignCheck — สำรองข้อมูล';
var BACKUP_KEEP = 8;                 // ทุกสัปดาห์ ~2 เดือนย้อนหลัง
/* ⚠️ ห้ามลงท้ายชื่อนี้ด้วย _ เด็ดขาด
 * Apps Script ถือว่าฟังก์ชันที่ลงท้ายด้วย _ เป็นฟังก์ชันส่วนตัว ทริกเกอร์เรียกไม่ได้
 * และไม่โผล่ในรายการให้เลือกตอนตั้งทริกเกอร์เองด้วย
 * ของเดิมเป็น 'scheduledBackup_' จึงตั้งทริกเกอร์ไม่สำเร็จมาตลอดโดยไม่มีอะไรบอก */
var BACKUP_TRIGGER_FN = 'scheduledBackup';
var BACKUP_TRIGGER_FN_OLD = 'scheduledBackup_';   // ชื่อเดิมที่ใช้ไม่ได้ — ไว้ตามเก็บกวาด

/** สำเนาไฟล์นี้ทั้งไฟล์ไปไว้ในโฟลเดอร์สำรอง แล้วลบก้อนเก่าสุดถ้าเกิน BACKUP_KEEP */
function backupNow_() {
  var file = DriveApp.getFileById(ss_().getId());
  var parents = file.getParents();
  var parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  var folder = getOrCreateBackupFolder_(parent);

  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Bangkok', 'yyyy-MM-dd HH:mm');
  var copy = file.makeCopy('สำรอง ' + stamp + ' — ' + file.getName(), folder);
  pruneBackups_(folder);
  return copy;
}

/** หาโฟลเดอร์สำรองในที่เดียวกับไฟล์ต้นฉบับ สร้างใหม่ถ้ายังไม่มี */
function getOrCreateBackupFolder_(parent) {
  var it = parent.getFoldersByName(BACKUP_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return parent.createFolder(BACKUP_FOLDER_NAME);
}

/** เหลือไว้แค่ก้อนล่าสุด BACKUP_KEEP ก้อน ก้อนเก่ากว่านั้นย้ายลงถังขยะ */
function pruneBackups_(folder) {
  var files = [];
  var it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  if (files.length <= BACKUP_KEEP) return;

  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(BACKUP_KEEP).forEach(function (f) { f.setTrashed(true); });
}

/** เมนู "💾 สำรองไฟล์นี้เดี๋ยวนี้" — ทำก่อนจะแก้อะไรใหญ่ ๆ เอง */
function backupNowMenu() {
  try {
    var copy = backupNow_();
    SpreadsheetApp.getUi().alert(
      'สำรองแล้ว ✅\n\n' + copy.getName() +
      '\n\nอยู่ในโฟลเดอร์เดียวกับไฟล์นี้ ในโฟลเดอร์ "' + BACKUP_FOLDER_NAME + '"');
  } catch (err) {
    SpreadsheetApp.getUi().alert('สำรองไม่สำเร็จ: ' + String(err && err.message ? err.message : err));
  }
}

/** ตอนนี้มีทริกเกอร์สำรองอัตโนมัติอยู่จริงไหม — ใช้รายงานผลตามความจริง */
function autoBackupOn_() {
  try {
    return ScriptApp.getProjectTriggers().some(function (t) {
      return t.getHandlerFunction() === BACKUP_TRIGGER_FN;
    });
  } catch (e) {
    return false;
  }
}

/** ติดตั้งทริกเกอร์รายสัปดาห์ — เรียกซ้ำได้ ไม่สร้างซ้ำ */
function ensureAutoBackupTrigger_() {
  var triggers = ScriptApp.getProjectTriggers();

  // เก็บกวาดทริกเกอร์ที่ชี้ไปชื่อเดิมซึ่งเรียกไม่ได้ ถ้าเผลอสร้างค้างไว้
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === BACKUP_TRIGGER_FN_OLD) ScriptApp.deleteTrigger(t);
  });

  var exists = triggers.some(function (t) {
    return t.getHandlerFunction() === BACKUP_TRIGGER_FN;
  });
  if (exists) return;
  ScriptApp.newTrigger(BACKUP_TRIGGER_FN)
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(3)
    .create();
}

/**
 * ทริกเกอร์เรียกอันนี้ — ห้ามให้พังจนกระทบงานอื่นของสคริปต์
 * ชื่อต้องไม่ลงท้ายด้วย _ ไม่งั้นทริกเกอร์เรียกไม่ได้ (ดูหมายเหตุที่ BACKUP_TRIGGER_FN)
 */
function scheduledBackup() {
  try { backupNow_(); } catch (err) { console.error('สำรองอัตโนมัติล้มเหลว: ' + err); }
}


/* ══════ 07_ErrorLog.gs ══════ */

/**
 * AssignCheck V2 — บันทึกปัญหาที่เกิดขึ้นบนเครื่องครู
 *
 * ทำไมต้องมี
 * ──────────
 * เดิมเวลาแอปเปิดไม่ขึ้นที่เครื่องครู หน้าจอจะบอกให้ "ส่งข้อความนี้ให้คนดูแลระบบ"
 * ซึ่งดีกว่าค้างเงียบ ๆ มาก แต่ในทางปฏิบัติครูไม่ส่ง เพราะต้องพิมพ์เอง
 * คนดูแลจึงไม่มีทางรู้เลยว่ามีอะไรพัง จนกว่าจะมีคนโทรมาบ่น
 *
 * ไฟล์นี้เปิดทางให้แอปส่งรายงานขึ้นมาเก็บในชีตเองเงียบ ๆ
 * แท็บจะถูกสร้างต่อเมื่อมีปัญหาเกิดขึ้นจริงเท่านั้น — ไฟล์ที่ใช้งานปกติจะไม่มีแท็บนี้
 *
 * กติกา
 *   · เก็บแค่ ERRLOG_KEEP แถวล่าสุด แถวใหม่อยู่บนสุด
 *   · จำกัดจำนวนครั้งต่อชั่วโมง กันแอปที่พังวนลูปยิงรัวจนชีตบวม
 *   · ตัดข้อความยาว ๆ ทิ้ง ไม่ให้เซลล์เดียวกินพื้นที่ทั้งไฟล์
 */

var ERRLOG_SHEET = '🐞 บันทึกปัญหา';
var ERRLOG_KEEP = 200;             // แถวที่เก็บไว้
var ERRLOG_MAX_PER_HOUR = 60;      // ทั้งระบบรวมกัน
var ERRLOG_MAX_LEN = 1500;         // ตัวอักษรต่อช่อง

var ERRLOG_HEAD = ['เวลา', 'ผู้ใช้', 'เวอร์ชันแอป', 'หน้าที่ค้างอยู่', 'งานค้างในคิว', 'เบราว์เซอร์', 'ข้อความ'];

function errLogSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(ERRLOG_SHEET);
  if (sh) return sh;

  sh = ss.insertSheet(ERRLOG_SHEET);
  sh.getRange(1, 1, 1, ERRLOG_HEAD.length).setValues([ERRLOG_HEAD])
    .setFontWeight('bold').setBackground('#f4f7f6');
  sh.setFrozenRows(1);
  sh.setColumnWidth(1, 145);   // เวลา
  sh.setColumnWidth(2, 190);   // ผู้ใช้
  sh.setColumnWidth(3, 90);    // เวอร์ชัน
  sh.setColumnWidth(4, 110);   // หน้า
  sh.setColumnWidth(5, 100);   // คิว
  sh.setColumnWidth(6, 260);   // เบราว์เซอร์
  sh.setColumnWidth(7, 520);   // ข้อความ
  return sh;
}

/** จำกัดจำนวนรายงานต่อชั่วโมง — แอปที่พังวนลูปยิงได้เป็นร้อยครั้งต่อนาที */
function errLogRateOk_() {
  var cache = CacheService.getScriptCache();
  var slot = 'errlog_' + Math.floor(Date.now() / 3600000);
  var n = Number(cache.get(slot) || 0) + 1;
  cache.put(slot, String(n), 3900);
  return n <= ERRLOG_MAX_PER_HOUR;
}

var errLogCut_ = function (v) {
  return String(v == null ? '' : v).slice(0, ERRLOG_MAX_LEN);
};

/**
 * รับรายงานจากหน้าเว็บ
 * คืน { ok: true } เสมอเมื่อรับได้ — ฝั่งแอปไม่ต้องสนใจผลลัพธ์
 */
function logClientError_(p, user) {
  if (!errLogRateOk_()) return { ok: false, reason: 'ถี่เกินไป' };

  var sh = errLogSheet_();
  var row = [
    Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'),
    errLogCut_(user && user.email ? user.email : '—'),
    errLogCut_(p.version),
    errLogCut_(p.view),
    Number(p.queued) || 0,
    errLogCut_(p.ua),
    errLogCut_(p.message)
  ];

  // แถวใหม่อยู่บนสุด จะได้เห็นของล่าสุดทันทีที่เปิดแท็บ
  sh.insertRowBefore(2);
  sh.getRange(2, 1, 1, row.length).setValues([row]);

  var extra = sh.getLastRow() - 1 - ERRLOG_KEEP;
  if (extra > 0) sh.deleteRows(2 + ERRLOG_KEEP, extra);

  return { ok: true };
}


/* ══════ 08_KeepWarm.gs ══════ */

/**
 * AssignCheck — ปลุกระบบไว้ช่วงเวลาเรียน
 *
 * ทำไมต้องมี: ถ้าไม่มีใครเรียกสคริปต์สักพัก Google จะพักเครื่องที่รันโค้ดไว้
 * คำขอแรกหลังจากนั้นต้องรอเปิดเครื่องใหม่ + เปิดไฟล์ชีตใหม่ ช้ากว่าปกติหลายวินาที
 * ครูเจอทุกเช้าตอนเปิดแอปครั้งแรก และทุกครั้งที่เว้นช่วงไปนาน ๆ ระหว่างวัน
 *
 * ทริกเกอร์นี้เรียกสคริปต์ทุก 10 นาที ให้เปิดไฟล์ชีตอ่านค่าเบา ๆ ไว้
 * นอกเวลาเรียน (เย็น กลางคืน เสาร์-อาทิตย์) ออกทันทีโดยไม่แตะชีต
 *
 * โควตา: รอบละไม่ถึง 1 วินาที × 144 รอบ/วัน ≈ 2 นาที จากโควตา 90 นาที/วัน ของบัญชีฟรี
 *
 * ติดตั้งให้เองตอนกด "🚀 ติดตั้ง / ซ่อมแซมโครงสร้าง" และครั้งแรกที่แอปเรียกเข้ามา
 * หลังอัปโค้ด (ดู ensureWarmOnce_) — ไม่ต้องตั้งอะไรเพิ่ม
 */

/* ⚠️ ห้ามลงท้ายด้วย _ — ทริกเกอร์เรียกฟังก์ชันส่วนตัวไม่ได้ (ดูหมายเหตุใน 06_Backup.gs) */
var WARM_TRIGGER_FN = 'keepWarm';
var WARM_ONCE_KEY_ = 'warm_trigger_v1';

/** จ-ศ 06:30–16:30 ตามเวลาไทย */
function inSchoolHours_(date) {
  var parts = Utilities.formatDate(date || new Date(), 'Asia/Bangkok', 'u H m').split(' ');
  var day = Number(parts[0]);                      // 1 = จันทร์ … 7 = อาทิตย์
  var min = Number(parts[1]) * 60 + Number(parts[2]);
  return day >= 1 && day <= 5 && min >= 6 * 60 + 30 && min <= 16 * 60 + 30;
}

/** ทริกเกอร์เรียกอันนี้ — ห้ามพังจนกระทบงานอื่นของสคริปต์ */
function keepWarm() {
  if (!inSchoolHours_()) return;
  try {
    getConfig_();
    listClasses_();
  } catch (err) {
    console.error('ปลุกระบบไม่สำเร็จ: ' + err);
  }
}

function warmTriggerOn_() {
  try {
    return ScriptApp.getProjectTriggers().some(function (t) {
      return t.getHandlerFunction() === WARM_TRIGGER_FN;
    });
  } catch (e) {
    return false;
  }
}

/** ติดตั้งทริกเกอร์ทุก 10 นาที — เรียกซ้ำได้ ไม่สร้างซ้ำ */
function ensureWarmTrigger_() {
  if (warmTriggerOn_()) return;
  ScriptApp.newTrigger(WARM_TRIGGER_FN).timeBased().everyMinutes(10).create();
}

/**
 * ติดตั้งให้ครั้งเดียวหลังอัปโค้ด โดยไม่ต้องรอครูกดซ่อมแซมโครงสร้าง
 *
 * ครูส่วนใหญ่วางโค้ดใหม่แล้ว Deploy เลย ไม่ได้กลับไปกดเมนูในชีต
 * ถ้ารอให้กดเอง ฟีเจอร์นี้จะไม่เคยเปิดเลยสำหรับคนส่วนใหญ่
 * ล้มก็ไม่เป็นไร (เช่นยังไม่ได้อนุญาตสิทธิ์) — จดว่าลองแล้ว ไม่ลองซ้ำทุกคำขอ
 */
function ensureWarmOnce_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(WARM_ONCE_KEY_)) return;
  props.setProperty(WARM_ONCE_KEY_, new Date().toISOString());
  try { ensureWarmTrigger_(); } catch (e) { console.error('ตั้งทริกเกอร์ปลุกระบบไม่สำเร็จ: ' + e); }
}


/* ══════ 09_NewTerm.gs ══════ */

/**
 * AssignCheck V2 — ขึ้นภาคเรียนใหม่
 *
 * ทำไมต้องมี: ห้อง 1 ห้อง = 1 แท็บ เก็บทั้งรายชื่อ เช็คชื่อ และคะแนนรวมกัน
 * ขึ้นเทอมใหม่ครูต้องไล่ลบห้องทีละห้อง (ข้อมูลหายถาวร) แล้วสร้างใหม่ วางรายชื่อใหม่
 * ทั้งที่เทอม 2 ส่วนใหญ่สอนเด็กกลุ่มเดิม และปีการศึกษา/ภาคเรียนในหน้าตั้งค่าเป็นแค่ป้าย
 *
 * คำสั่งเดียวทำให้ครบ เรียงตามนี้เสมอ
 *   1. สำรองทั้งไฟล์ไว้ในโฟลเดอร์ "AssignCheck — ภาคเรียนที่ผ่านมา" (ไม่ลบทิ้งอัตโนมัติ
 *      ต่างจากสำรองรายสัปดาห์ที่เก็บแค่ BACKUP_KEEP ก้อน) — สำรองไม่ผ่าน = ไม่แตะอะไรเลย
 *   2. เขียนค่าตั้งค่าของภาคเรียนใหม่ (ปี · ภาคเรียน · ล้างวันสอบกลางภาค ฯลฯ)
 *   3. จัดห้องตามที่ครูเลือกทีละห้อง
 *        reset = เก็บรายชื่อไว้ ล้างเช็คชื่อ/งาน/คะแนนทั้งหมด (รหัสห้องเดิม ตารางสอนยังชี้ถูก)
 *        drop  = ลบแท็บทิ้ง
 *        ห้องที่ไม่ได้ส่งมา = ไม่แตะ
 */

var TERM_FOLDER_NAME = 'AssignCheck — ภาคเรียนที่ผ่านมา';

/** ค่าตั้งค่าที่หน้าเว็บส่งมาได้ในคำสั่งนี้ — กันไม่ให้ใช้ช่องนี้แก้ค่าอื่นแบบไม่ตั้งใจ */
var NEW_TERM_KEYS_ = ['year', 'term', 'mid_date', 'student_summary', 'timetable'];

/**
 * @param p { year, term, reset: [classId], drop: [classId], config: { mid_date, ... } }
 * @return { archive: { name, url }, reset: n, dropped: n }
 *
 * ลำดับตั้งใจให้ "ทำซ้ำได้" ถ้าพังกลางทาง (หมดเวลา · Drive ขัดข้อง) แล้วครูกดใหม่
 *   · ปี/ภาคเรียนเขียนเป็นอย่างสุดท้าย — รอบที่กดซ้ำจึงยังตั้งชื่อไฟล์สำรองด้วยภาคเรียนเดิมถูก
 *   · ห้องที่ล้างไปแล้วล้างซ้ำได้ (ว่างอยู่แล้ว) · ห้องที่ลบไปแล้วข้ามไป ไม่ฟ้องว่าหาไม่เจอ
 */
function newTerm_(p) {
  var year = String(p.year == null ? '' : p.year).trim();
  var term = String(p.term == null ? '' : p.term).trim();
  if (!year || !term) throw new Error('กรอกปีการศึกษาและภาคเรียนใหม่ให้ครบ');

  var reset = uniqIds_(p.reset);
  var drop = uniqIds_(p.drop);
  if (reset.some(function (id) { return drop.indexOf(id) >= 0; })) {
    throw new Error('ห้องเดียวกันถูกเลือกทั้ง "ล้างคะแนน" และ "ลบ"');
  }

  // หาแท็บให้ครบก่อนลงมือ — ห้องที่จะล้างหาไม่เจอสักห้อง = ไม่ทำอะไรเลย (ไม่ใช่ทำไปครึ่ง ๆ กลาง ๆ)
  var resetSheets = reset.map(requireSheet_);
  var dropSheets = drop.map(sheetForClass_);          // null = ลบไปแล้ว (รอบก่อนพังกลางทาง)

  var old = getConfig_();
  var archive = archiveTerm_(old.term, old.year);

  resetSheets.forEach(function (sh) { resetClassSheet_(sh, year, term); });
  drop.forEach(function (id, i) {
    if (dropSheets[i]) ss_().deleteSheet(dropSheets[i]);
    delete SHEET_FOR_CLASS_MEMO_[id];
    removeClassRow_(id);
  });

  var entries = p.config || {};
  NEW_TERM_KEYS_.forEach(function (k) {
    if (k === 'year') return setConfigValue_(k, year);
    if (k === 'term') return setConfigValue_(k, term);
    if (entries[k] !== undefined) setConfigValue_(k, entries[k]);
  });

  return {
    archive: { name: archive.getName(), url: archive.getUrl() },
    reset: reset.length,
    dropped: drop.length
  };
}

/** รหัสห้องไม่ซ้ำ ไม่ว่าง — ล้างห้องเดียวกัน 2 รอบในคำสั่งเดียว รอบที่ 2 จะไปจับแท็บที่ลบไปแล้ว */
function uniqIds_(list) {
  var seen = {};
  return (list || []).map(String).filter(function (id) {
    if (!id || seen[id]) return false;
    seen[id] = true;
    return true;
  });
}

/** สำเนาทั้งไฟล์ของภาคเรียนที่กำลังจะปิด — ไว้เปิดดู/พิมพ์ย้อนหลัง */
function archiveTerm_(term, year) {
  var file = DriveApp.getFileById(ss_().getId());
  var parents = file.getParents();
  var parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  var it = parent.getFoldersByName(TERM_FOLDER_NAME);
  var folder = it.hasNext() ? it.next() : parent.createFolder(TERM_FOLDER_NAME);

  var label = (term || year) ? 'ภาคเรียนที่ ' + (term || '-') + '/' + (year || '-') : 'ภาคเรียนก่อน';
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Bangkok', 'yyyy-MM-dd');
  return file.makeCopy(label + ' (ปิด ' + stamp + ') — ' + file.getName(), folder);
}

/**
 * ล้างทุกอย่างในแท็บ เหลือรายชื่อนักเรียน — รหัสห้อง ชื่อแท็บ และตำแหน่งแท็บคงเดิม
 *
 * สร้างแท็บใหม่แทนการลบคอลัมน์ทีละคอลัมน์ เพราะได้รูปแบบสะอาดเหมือนห้องที่สร้างใหม่
 * (ไม่มีกฎตรวจข้อมูล/โน้ต/การผสานเซลล์ของคอลัมน์เก่าค้าง) และเร็วกว่ามากเมื่อมีหลายสิบคาบ
 * สร้างตัวใหม่ให้เสร็จก่อนค่อยลบตัวเก่า — พังกลางทาง แท็บเดิมยังอยู่ครบ
 */
function resetClassSheet_(sh, year, term) {
  var ss = ss_();
  var d = readClassBySheet_(sh);
  var meta = d.meta;
  meta.teacher = meta.teacher || getConfig_().teacher || '';
  meta.year = year;
  meta.term = term;
  meta.status = 'ใช้งาน';

  var name = sh.getName();
  var fresh = ss.insertSheet(safeSheetName_(name + ' ใหม่'), sh.getIndex() - 1);
  initClassLayout_(fresh, meta);
  if (d.students.length) setStudents_(fresh, d.students);

  ss.deleteSheet(sh);
  fresh.setName(name);
  meta.sheetName = name;
  SHEET_FOR_CLASS_MEMO_[meta.classId] = fresh;
  upsertClassRow_(meta, d.students.length);
}
