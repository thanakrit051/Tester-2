/**
 * ทดสอบตัวอ่านแท็บห้องเรียน — apps-script/02_ClassSheet.gs → readClassBySheet_
 *
 * รัน:  node test/classsheet.mjs
 *
 * ทำไมต้องมี: คำสั่งนี้ถูกเรียกบ่อยที่สุดในระบบ (เปิดแอป · สลับห้อง ·
 * หลังบันทึกทุกครั้ง) และเป็นจุดเดียวที่แปลง "ตารางในชีต" เป็น "ข้อมูลที่ทุกหน้าใช้"
 * ถ้าอ่านเลื่อนไปแถวเดียว คะแนนจะไปโผล่ผิดคน โดยหน้าจอไม่มีอะไรเตือนเลย
 *
 * ตรวจ 2 อย่าง
 *   1. อ่านได้ถูกต้อง — รวมถึงกรณีมีแถวว่างคั่นกลางรายชื่อ
 *   2. คุยกับชีตไม่เกินที่ควร — Apps Script คิดเวลาตามจำนวนครั้งที่เรียก
 *      ไม่ใช่ตามปริมาณข้อมูล การเผลอกลับไปอ่านทีละแถวจึงช้าลงทันทีโดยไม่มีใครรู้
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const gs = path.join(root, 'apps-script');
const ctx = {
  console, SpreadsheetApp: { BorderStyle: { SOLID: 1, SOLID_MEDIUM: 2 } }, Utilities: {},
  getConfig_: () => ({ teacher: 'ครูตั้งค่า', year: '2569', term: '2' })   // อยู่ใน 01_Setup.gs ซึ่งไม่ได้โหลด
};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(path.join(gs, '00_Constants.gs'), 'utf8') + '\n' +
  fs.readFileSync(path.join(gs, '02_ClassSheet.gs'), 'utf8') + '\n' +
  fs.readFileSync(path.join(gs, '03_Score.gs'), 'utf8'), ctx);

const R_META = 2, R_KEY = 4, R_LABEL = 5, R_MAX = 6, R_PASS = 7;
const C_SID_ = 2;   // B เลขประจำตัว
const PASS_MARK = 'เกณฑ์ผ่าน →';   // ต้องตรงกับ PASS_MARK_ ใน 02_ClassSheet.gs

/* ── ชีตจำลอง ──────────────────────────────────────────────
 * ชีตจริงมีแถว/คอลัมน์ว่างเผื่อไว้เสมอ (initClassLayout_ จองไว้ 30 คอลัมน์)
 * จึงต้องจำลองให้ใหญ่กว่าข้อมูลจริง ไม่งั้นจะไปจับ bug ที่ไม่มีอยู่จริง */
function makeSheet(grid, notes, name = '5/1 · คณิตศาสตร์') {
  const maxCols = Math.max(30, ...grid.map(r => r.length));
  let maxRows = Math.max(grid.length, 50);
  const at = (r, c) => (grid[r - 1] && grid[r - 1][c - 1] !== undefined) ? grid[r - 1][c - 1] : '';

  // คิดสด ๆ ทุกครั้ง เพราะ ensureLayout_ แทรกแถวได้ ค่าที่คิดไว้ล่วงหน้าจะเก่าทันที
  const edge = () => {
    let lr = 0, lc = 0;
    for (let r = 1; r <= maxRows; r++) {
      for (let c = 1; c <= maxCols; c++) {
        if (at(r, c) === '') continue;
        if (r > lr) lr = r;
        if (c > lc) lc = c;
      }
    }
    return { lr, lc };
  };

  let calls = 0;
  const noop = function () { return this; };
  return {
    calls: () => calls,
    grid: () => grid,
    getName: () => name,
    getLastRow: () => edge().lr,
    getLastColumn: () => edge().lc,
    getMaxRows: () => maxRows,
    getMaxColumns: () => maxCols,
    setFrozenRows: noop,
    setRowHeight: noop,
    insertRowBefore(row) {
      grid.splice(row - 1, 0, Array(maxCols).fill(''));
      maxRows++;
      return this;
    },
    // แทรก/ลบคอลัมน์เลื่อนทั้งคอลัมน์ทุกแถว (รวมแถวข้อมูลระบบ) — เหมือนชีตจริง
    insertColumnBefore(col) {
      grid.forEach(row => { while (row.length < col - 1) row.push(''); row.splice(col - 1, 0, ''); });
      return this;
    },
    insertColumnAfter(col) { return this.insertColumnBefore(col + 1); },
    deleteColumn(col) {
      grid.forEach(row => { if (row.length >= col) row.splice(col - 1, 1); });
      return this;
    },
    insertRowsAfter(_row, n) {
      for (let i = 0; i < n; i++) grid.push(Array(maxCols).fill(''));
      maxRows += n;
      return this;
    },
    setRowHeights: noop,
    setColumnWidth: noop,
    getRange(r, c, nr = 1, nc = 1) {
      if (r < 1 || c < 1 || r + nr - 1 > maxRows || c + nc - 1 > maxCols) {
        throw new Error('ขอช่วงเกินขอบชีต: r=' + r + ' c=' + c + ' nr=' + nr + ' nc=' + nc);
      }
      const grab = (pick) => {
        calls++;
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = [];
          for (let j = 0; j < nc; j++) row.push(pick(r + i, c + j));
          out.push(row);
        }
        return out;
      };
      const range = {
        getValues: () => grab(at),
        getValue: () => { calls++; return at(r, c); },
        getNotes: () => grab((rr, cc) => (rr === R_LABEL && notes) ? (notes[cc - 1] || '') : ''),
        setValues(v) {
          calls++;
          for (let i = 0; i < nr; i++) {
            while (grid.length < r + i) grid.push(Array(maxCols).fill(''));
            for (let j = 0; j < nc; j++) grid[r + i - 1][c + j - 1] = v[i][j];
          }
          return range;
        },
        setValue(v) { return range.setValues([[v]]); },
        clearContent() { return range.setValues(grab(() => '')); },
        merge: () => range,
        breakApart: () => range,
        clear: () => range,
        setDataValidation: () => range,
        setBorder: () => range
      };
      // รูปแบบ (สี ขนาด การจัดวาง) ไม่กระทบผลการอ่าน — รับแล้วส่งตัวเองกลับไปให้ต่อ .chain ได้
      ['setFontColor', 'setFontSize', 'setHorizontalAlignment', 'setVerticalAlignment',
       'setBackground', 'setFontWeight', 'setWrap', 'setNote', 'setNumberFormat']
        .forEach(m => { range[m] = () => range; });
      return range;
    }
  };
}

/**
 * ประกอบตารางในชีตจากรายชื่อ + คอลัมน์
 * @param holes    แทรกแถวว่างก่อนนักเรียนลำดับนั้น
 * @param passRow  true = ชีตรุ่นใหม่ (มีแถวเกณฑ์ผ่าน ข้อมูลเริ่มแถว 8)
 *                 false = ชีตรุ่นเก่า (ข้อมูลเริ่มแถว 7) — ต้องยังอ่านได้เหมือนเดิม
 */
function build({ students, cols, holes = [], passRow = true }) {
  const width = Math.max(3 + cols.length, 8);   // แถวข้อมูลระบบกินถึงคอลัมน์ H เสมอ
  const first = passRow ? R_PASS : R_MAX;       // แถวสุดท้ายของหัวตาราง
  const g = Array.from({ length: first + students.length + holes.length }, () => Array(width).fill(''));
  g[0][0] = '📘 คณิตศาสตร์ · ม.5/1';
  ['C1234abcd', 'คณิตศาสตร์', 'ค21101', 'ม.5', '1', 'ครูเอ', '2568', '1']
    .forEach((v, i) => { g[R_META - 1][i] = v; });
  ['NO', 'SID', 'NAME'].forEach((k, i) => { g[R_KEY - 1][i] = k; });
  ['เลขที่', 'เลขประจำตัว', 'ชื่อ-นามสกุล'].forEach((k, i) => { g[R_LABEL - 1][i] = k; });
  if (passRow) g[R_PASS - 1][2] = PASS_MARK;
  cols.forEach((c, i) => {
    g[R_KEY - 1][3 + i] = c.key;
    g[R_LABEL - 1][3 + i] = c.label;
    g[R_MAX - 1][3 + i] = c.max;
    if (passRow) g[R_PASS - 1][3 + i] = c.pass === undefined ? '' : c.pass;
  });
  let r = first;
  students.forEach((s, si) => {
    if (holes.includes(si)) r++;
    g[r][0] = s.no; g[r][1] = s.sid; g[r][2] = s.name;
    cols.forEach((c, i) => { g[r][3 + i] = s.vals[i] === undefined ? '' : s.vals[i]; });
    r++;
  });
  return { grid: g, notes: ['', '', '', ...cols.map(c => c.desc || '')] };
}

let fail = 0, pass = 0;
// เงียบตอนผ่าน — preflight รันหลายชุดต่อกัน ถ้าทุกชุดพ่นทีละบรรทัดจะกลบชุดที่ไม่ผ่าน
function eq(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; return; }
  fail++;
  console.log('  ✗ ' + name + '\n      ได้: ' + a + '\n      ควรได้: ' + b);
}

// ── 1. อ่านห้องปกติ (ทำซ้ำทั้งชีตรุ่นเก่าและรุ่นใหม่) ──────
//
// ชีตรุ่นเก่าไม่มีแถวเกณฑ์ผ่าน ข้อมูลนักเรียนจึงเริ่มเร็วกว่า 1 แถว
// คำสั่งอ่านไม่จับ lock จะไปแทรกแถวเองไม่ได้ ต้องอ่านได้ถูกทั้ง 2 โครง
// ถ้าพลาด = ครูที่ยังไม่ได้อัปโครงจะเห็นรายชื่อเลื่อนไปทั้งห้อง
for (const passRow of [true, false]) {
  const tag = passRow ? 'รุ่นใหม่' : 'รุ่นเก่า';
  const { grid, notes } = build({
    passRow,
    students: [
      { no: '1', sid: '10001', name: 'สมชาย ใจดี',      vals: ['ม', 8, 'L7', 18] },
      { no: '2', sid: '10002', name: 'สมหญิง รักเรียน', vals: ['ส', 'x', 10, ''] },
      { no: '3', sid: '10003', name: 'มานี มีนา',       vals: ['', '', '', 0] }
    ],
    cols: [
      { key: 'ATT|1|20260807-1', label: '07/08',   max: '' },
      { key: 'WORK|1|w1',        label: 'ใบงาน 1', max: 10, desc: 'ส่งในคาบ', pass: 5 },
      { key: 'WORK|1|w2',        label: 'ใบงาน 2', max: 10 },
      { key: 'MID|1|mid',        label: 'กลางภาค', max: 20, pass: 10 }
    ]
  });
  const sh = makeSheet(grid, notes);
  const d = ctx.readClassBySheet_(sh);

  eq(`[${tag}] รายชื่อไม่เลื่อนแถว`, d.students.map(s => s.sid), ['10001', '10002', '10003']);
  eq(`[${tag}] คะแนนตรงคน`, d.values['MID|1|mid'], { 10001: 18, 10003: 0 });
  eq(`[${tag}] เกณฑ์ผ่าน`, d.columns.map(c => c.pass),
    passRow ? [null, 5, null, 10] : [null, null, null, null]);
}

{
  const { grid, notes } = build({
    students: [
      { no: '1', sid: '10001', name: 'สมชาย ใจดี',      vals: ['ม', 8, 'L7', 18] },
      { no: '2', sid: '10002', name: 'สมหญิง รักเรียน', vals: ['ส', 'x', 10, ''] },
      { no: '3', sid: '10003', name: 'มานี มีนา',       vals: ['', '', '', 0] }
    ],
    cols: [
      { key: 'ATT|1|20260807-1', label: '07/08',   max: '' },
      { key: 'WORK|1|w1',        label: 'ใบงาน 1', max: 10, desc: 'ส่งในคาบ' },
      { key: 'WORK|1|w2',        label: 'ใบงาน 2', max: 10 },
      { key: 'MID|1|mid',        label: 'กลางภาค', max: 20 }
    ]
  });
  const sh = makeSheet(grid, notes);
  const d = ctx.readClassBySheet_(sh);

  eq('ข้อมูลระบบ', d.meta, {
    classId: 'C1234abcd', subject: 'คณิตศาสตร์', subjectCode: 'ค21101', grade: 'ม.5',
    room: '1', teacher: 'ครูเอ', year: '2568', term: '1', sheetName: '5/1 · คณิตศาสตร์'
  });
  eq('รายชื่อ', d.students.map(s => s.sid), ['10001', '10002', '10003']);
  eq('คะแนนเต็ม (ว่าง = null)', d.columns.map(c => c.max), [null, 10, 10, 20]);
  eq('รายละเอียดงานจากโน้ต', d.columns[1].desc, 'ส่งในคาบ');
  eq('คาบเรียนถอดวันที่ออกมาได้', [d.columns[0].date, d.columns[0].period], ['2026-08-07', 1]);
  eq('ค่าเช็คชื่อ', d.values['ATT|1|20260807-1'], { 10001: 'ม', 10002: 'ส' });
  eq('ค่างาน (ส่งช้า/ไม่ส่ง เก็บดิบไว้)', d.values['WORK|1|w1'], { 10001: 8, 10002: 'x' });
  eq('ศูนย์ต้องไม่ถูกทิ้งเหมือนช่องว่าง', d.values['MID|1|mid'], { 10001: 18, 10003: 0 });
  eq('เรียกชีตไม่เกิน 4 ครั้ง', sh.calls() <= 4, true);
}

// ── 2. มีแถวว่างคั่นกลางรายชื่อ ────────────────────────────
// เคยพลาดมาแล้ว: ของเดิมนับแถวข้อมูลแบบต่อเนื่องจาก R_DATA ทั้งที่รายชื่อ
// อาจไม่ติดกัน คะแนนของคนหลังแถวว่างจึงเลื่อนไปสวมของคนอื่นเงียบ ๆ
{
  const { grid, notes } = build({
    students: [
      { no: '1', sid: '20001', name: 'ก', vals: ['ม', 5] },
      { no: '2', sid: '20002', name: 'ข', vals: ['ข', 6] },
      { no: '3', sid: '20003', name: 'ค', vals: ['ล', 7] }
    ],
    cols: [
      { key: 'ATT|2|20261201-2', label: '01/12', max: '' },
      { key: 'WORK|2|w9',        label: 'งาน',   max: 10 }
    ],
    holes: [1, 2]
  });
  const d = ctx.readClassBySheet_(makeSheet(grid, notes));
  eq('รายชื่อข้ามแถวว่าง', d.students.map(s => s.sid), ['20001', '20002', '20003']);
  eq('คะแนนยังตรงคนเดิม', d.values['WORK|2|w9'], { 20001: 5, 20002: 6, 20003: 7 });
  eq('เช็คชื่อยังตรงคนเดิม', d.values['ATT|2|20261201-2'], { 20001: 'ม', 20002: 'ข', 20003: 'ล' });
}

// ── 3. ห้องว่าง / รหัสคอลัมน์เสีย ───────────────────────────
{
  const empty = build({ students: [], cols: [{ key: 'WORK|1|w1', label: 'งาน', max: 10 }] });
  const d1 = ctx.readClassBySheet_(makeSheet(empty.grid, empty.notes));
  eq('ห้องที่ยังไม่มีนักเรียน', [d1.students.length, d1.columns.length], [0, 1]);

  const junk = build({
    students: [{ no: '1', sid: '4001', name: 'จ', vals: [1, 2, 3] }],
    cols: [
      { key: 'WORK|1|ok',   label: 'ดี',  max: 10 },
      { key: 'ขยะ',         label: 'พัง', max: 5 },
      { key: 'SUM|0|total', label: 'รวม', max: 100 }
    ]
  });
  const d2 = ctx.readClassBySheet_(makeSheet(junk.grid, junk.notes));
  eq('ข้ามคอลัมน์ที่รหัสอ่านไม่ออก', d2.columns.map(c => c.key), ['WORK|1|ok', 'SUM|0|total']);
  eq('ค่าไม่เลื่อนตามคอลัมน์ที่ข้าม', d2.values['SUM|0|total'], { 4001: 3 });
}

// ── 4. อัปโครงชีตรุ่นเก่า → ต้องไม่ทำข้อมูลเลื่อน ──────────
//
// ensureLayout_ แทรกแถวกลางตาราง = ฟังก์ชันที่อันตรายที่สุดในชุดนี้
// ถ้าพลาด คะแนนทั้งห้องจะเลื่อนไปสวมคนอื่นแบบที่ไม่มีอะไรเตือนเลย
{
  const cols = [
    { key: 'WORK|1|w1', label: 'ใบงาน 1', max: 10 },
    { key: 'MID|1|mid', label: 'กลางภาค', max: 20 }
  ];
  const students = [
    { no: '1', sid: '50001', name: 'ก', vals: [8, 15] },
    { no: '2', sid: '50002', name: 'ข', vals: ['x', 20] },
    { no: '3', sid: '50003', name: 'ค', vals: ['', 0] }
  ];
  const { grid, notes } = build({ students, cols, passRow: false });
  const sh = makeSheet(grid, notes);

  const before = ctx.readClassBySheet_(sh);
  eq('ก่อนอัป: อ่านชีตรุ่นเก่าได้', before.students.map(s => s.sid), ['50001', '50002', '50003']);

  eq('อัปโครงแล้วรายงานว่าทำจริง', ctx.ensureLayout_(sh), true);
  eq('เรียกซ้ำต้องไม่แทรกแถวอีก', ctx.ensureLayout_(sh), false);

  const after = ctx.readClassBySheet_(sh);
  eq('หลังอัป: รายชื่อครบเท่าเดิม', after.students.map(s => s.sid), before.students.map(s => s.sid));
  eq('หลังอัป: ชื่อไม่สลับคน', after.students.map(s => s.name), ['ก', 'ข', 'ค']);
  eq('หลังอัป: คะแนนยังตรงคนเดิม', after.values['MID|1|mid'], before.values['MID|1|mid']);
  eq('หลังอัป: งานยังตรงคนเดิม', after.values['WORK|1|w1'], before.values['WORK|1|w1']);
  eq('หลังอัป: หัวคอลัมน์ไม่หาย', after.columns.map(c => c.key), before.columns.map(c => c.key));
  eq('หลังอัป: มีแถวเกณฑ์ผ่าน (ยังว่างทุกช่อง)', after.columns.map(c => c.pass), [null, null]);
  eq('หลังอัป: ข้อมูลนักเรียนเริ่มแถว 8', sh.grid()[7][1], '50001');
}

// ── 5. รายชื่อมีแถวว่างคั่นกลาง → ต้องไม่มีอะไรไปสวมคนอื่น ──
//
// ครูลบชื่อคนที่ย้ายออกกลางเทอมแต่ไม่ได้ลบแถวทิ้ง — เจอบ่อยมากของจริง
// ทั้ง studentsOf_ และ readClassBySheet_ ข้ามแถวเหล่านี้ เลขแถวจึงไม่ต่อเนื่องกัน
// โค้ดที่ไล่เขียนติดกันลงไปจากแถวแรกจึงเหลื่อม — เงียบมาก ไม่มี error อะไรเลย
{
  const cols = [
    { key: 'MID|1|mid',    label: 'กลางภาค', max: 20, pass: 10 },
    { key: 'SUM|0|total',  label: 'รวม',      max: 100 }
  ];
  const students = [
    { no: '1', sid: '60001', name: 'ก', vals: [18, ''] },
    { no: '2', sid: '60002', name: 'ข', vals: [4, ''] }
  ];
  // holes: [1] = แทรกแถวว่างก่อนนักเรียนคนที่ 2
  const { grid, notes } = build({ students, cols, holes: [1] });
  const sh = makeSheet(grid, notes);

  const rows = ctx.studentsOf_(sh);
  eq('แถวจริงของแต่ละคน', rows.map(s => s.sid + '@' + s.row), ['60001@8', '60002@10']);

  const block = ctx.summaryBlock_(ctx.computeClassScores_(ctx.readClassBySheet_(sh), ctx.scoreSettings_({})).rows, rows);
  eq('บล็อกสรุปเริ่มที่แถวคนแรก', block.start, 8);
  eq('บล็อกสรุปครอบถึงแถวคนสุดท้าย', block.height, 3);
  eq('แถวว่างต้องเป็น null (ล้างทิ้ง ไม่ใช่ของคนถัดไป)',
    block.rows.map(r => r === null ? null : r.sid), ['60001', null, '60002']);
  eq('ธง "ไม่ผ่านเกณฑ์" ติดอยู่กับคนที่สอบตก',
    block.rows.map(r => r === null ? null : r.failN), [0, null, 1]);
}

// ── 6. แก้รายชื่อในห้องที่มีแถวว่างคั่น → คะแนนต้องตามคนเดิม ──
//
// setStudents_ เก็บคะแนนเก่าไว้ตามเลขประจำตัวก่อนเขียนทับรายชื่อใหม่
// ถ้าหยิบค่าตามลำดับแทนแถวจริง คะแนนทุกคนใต้แถวว่างจะเลื่อนไปสวมของคนข้างบนทั้งห้อง
{
  const cols = [
    { key: 'WORK|1|w1', label: 'ใบงาน 1', max: 10 },
    { key: 'MID|1|mid', label: 'กลางภาค', max: 20, pass: 10 }
  ];
  const students = [
    { no: '1', sid: '70001', name: 'ก', vals: [8, 18] },
    { no: '2', sid: '70002', name: 'ข', vals: ['x', 4] }
  ];
  const { grid, notes } = build({ students, cols, holes: [1] });
  const sh = makeSheet(grid, notes);

  ctx.setStudents_(sh, [
    { no: '1', sid: '70001', name: 'ก' },
    { no: '2', sid: '70002', name: 'ข' },
    { no: '3', sid: '70003', name: 'ค' }
  ]);
  const after = ctx.readClassBySheet_(sh);

  eq('แก้รายชื่อแล้วรายชื่อครบ', after.students.map(s => s.sid), ['70001', '70002', '70003']);
  eq('คะแนนสอบไม่สลับคน', after.values['MID|1|mid'], { 70001: 18, 70002: 4 });
  eq('คะแนนงานไม่สลับคน', after.values['WORK|1|w1'], { 70001: 8, 70002: 'x' });
  eq('รายชื่อถูกเขียนใหม่ติดกัน ไม่เหลือแถวว่างคั่น',
    [8, 9, 10].map(r => String(sh.grid()[r - 1][C_SID_ - 1])), ['70001', '70002', '70003']);
  eq('เกณฑ์ผ่านยังอยู่ครบ', after.columns.map(c => c.pass), [null, 10]);
}

// ── 6.1 เขียนคะแนนในห้องที่มีแถวว่างคั่น → ลงครบถึงคนสุดท้าย และลงถูกคน ──
{
  const students = [1, 2, 3].map(i => ({ no: String(i), sid: '7100' + i, name: 'น' + i, vals: [''] }));
  const { grid, notes } = build({ students, cols: [{ key: 'WORK|1|w1', label: 'ใบงาน 1', max: 10 }], holes: [1, 2] });
  const sh = makeSheet(grid, notes);
  let n;
  try { n = ctx.writeCells_(sh, students.map((s, i) => ({ key: 'WORK|1|w1', sid: s.sid, value: 7 + i }))); } catch (e) { n = String(e); }
  eq('แถวว่างคั่น: เขียนครบทุกคน', n, 3);
  eq('แถวว่างคั่น: คะแนนลงถูกคน', ctx.readClassBySheet_(sh).values['WORK|1|w1'], { 71001: 7, 71002: 8, 71003: 9 });
}

// ── 7. แทรก/ลบคอลัมน์ → ระดับชั้น/ห้องต้องไม่หาย ─────────────
//
// เคยพลาดมาแล้ว: แถว 2 เก็บข้อมูลห้องไว้ที่ A–H แต่คอลัมน์คะแนนก็เริ่มที่ D
// ห้องใหม่แทรกคอลัมน์ชุดแรกที่ D–H เสมอ ระดับชั้น/ห้องเลยเลื่อนหนีไปทั้งแถว
// หน้าแรกของแอปขึ้น "—" แทนเลขห้อง (ชื่อวิชากับรหัสวิชายังอยู่ เพราะอยู่ B–C)
{
  const students = [
    { no: '1', sid: '80001', name: 'ก', vals: [''] },
    { no: '2', sid: '80002', name: 'ข', vals: [''] }
  ];
  // ห้องใหม่: มีแต่บล็อกสรุป เริ่มที่ D
  const { grid, notes } = build({ students, cols: [{ key: 'SUM|0|total', label: 'รวม', max: 100 }] });
  grid[0][0] = '📘 คณิตศาสตร์  ·  ม.5/1';              // รูปแบบจริง — ห้องปกติต้องไม่ถูกมองว่าเลื่อน
  const sh = makeSheet(grid, notes);
  const meta0 = sh.grid()[R_META - 1].slice(0, 8);

  ctx.ensureColumn_(sh, 'WORK|1|w1', 'ใบงาน 1', 10);   // แทรกที่ D
  ctx.ensureColumn_(sh, 'WORK|1|w2', 'ใบงาน 2', 10);   // แทรกที่ E
  ctx.ensureColumn_(sh, 'MID|1|mid', 'กลางภาค', 20);   // แทรกที่ F
  sh.grid()[7][4] = 9;                                 // คะแนนใบงาน 2 ของคนแรก (คอลัมน์ E แถว 8)

  eq('แทรก 3 คอลัมน์แล้ว แถว 2 (A–H) ยังเหมือนเดิม', sh.grid()[R_META - 1].slice(0, 8), meta0);
  eq('ไม่มีค่าค้างเลย H', sh.grid()[R_META - 1].slice(8).filter(v => v !== ''), []);
  const d1 = ctx.readClassBySheet_(sh);
  eq('อ่านได้ระดับชั้น/ห้องเดิม', [d1.meta.grade, d1.meta.room], ['ม.5', '1']);
  eq('คอลัมน์เรียงถูก', d1.columns.map(c => c.key), ['WORK|1|w1', 'WORK|1|w2', 'MID|1|mid', 'SUM|0|total']);

  ctx.deleteColumn_(sh, 'WORK|1|w1');                   // ลบที่ D
  eq('ลบคอลัมน์ที่ D แล้ว แถว 2 ยังเหมือนเดิม', sh.grid()[R_META - 1].slice(0, 8), meta0);
  const d2 = ctx.readClassBySheet_(sh);
  eq('ลบแล้วคะแนนยังตามคอลัมน์ตัวเอง', d2.values['WORK|1|w2'], { 80001: 9 });
}

// ── 8. ซ่อมชีตที่แถว 2 เลื่อนไปแล้ว (ของจริงที่ครูเจอก่อนแก้) ──
{
  const { grid, notes } = build({
    students: [{ no: '1', sid: '90001', name: 'ก', vals: [5] }],
    cols: [{ key: 'WORK|1|w1', label: 'งาน', max: 10 }]
  });
  grid[0][0] = '📘 คณิตศาสตร์  ·  ม.1/3';              // รูปแบบจริงจาก initClassLayout_
  // แทรกไป 2 ครั้งที่ D: D/E ว่าง ทุกอย่างเลื่อนไป 2 ช่อง
  const row2 = grid[R_META - 1];
  while (row2.length < 12) row2.push('');
  ['C1', 'คณิตศาสตร์', 'ค21101', '', '', 'ม.1', 3, 'ครูเอ', '2568', '1'].forEach((v, i) => { row2[i] = v; });
  const sh = makeSheet(grid, notes);

  const d = ctx.readClassBySheet_(sh);
  eq('อ่าน: เห็นระดับชั้น/ห้องที่ถูกทันที (ยังไม่ได้เขียน)', [d.meta.grade, d.meta.room], ['ม.1', '3']);
  eq('อ่าน: ไม่เขียนชีต', sh.grid()[R_META - 1][3], '');

  eq('ซ่อมแล้วรายงานว่าทำจริง', ctx.repairClassMeta_(sh), true);
  eq('ซ่อม: D–H กลับที่เดิม', sh.grid()[R_META - 1].slice(0, 8),
    ['C1', 'คณิตศาสตร์', 'ค21101', 'ม.1', '3', 'ครูตั้งค่า', '2569', '2']);
  eq('ซ่อม: ล้างค่าที่ค้างเลย H', sh.grid()[R_META - 1].slice(8).filter(v => v !== ''), []);
  eq('ซ่อม: หัวคอลัมน์/คะแนนไม่โดนแตะ', ctx.readClassBySheet_(sh).values['WORK|1|w1'], { 90001: 5 });
  eq('ซ่อมซ้ำ = ไม่ทำอะไร', ctx.repairClassMeta_(sh), false);

  // ห้องปกติ (ชีตแปลง "3" เป็นตัวเลข 3) ต้องไม่ถูกมองว่าเลื่อน
  eq('ห้องปกติไม่ต้องซ่อม', ctx.repairClassMeta_(sh), false);
}

// ── 9. อ่านระดับชั้น/ห้องจากหัวเรื่อง ─────────────────────────
eq('หัวเรื่อง: ระดับชั้น/ห้อง', ctx.gradeRoomFromTitle_('📘 คณิต  ·  ม.1/1'), { grade: 'ม.1', room: '1' });
eq('หัวเรื่อง: มีแต่ระดับชั้น', ctx.gradeRoomFromTitle_('📘 คณิต  ·  ม.2'), { grade: 'ม.2', room: '' });
eq('หัวเรื่อง: มีแต่ห้อง', ctx.gradeRoomFromTitle_('📘 คณิต  ·  4'), { grade: '', room: '4' });
eq('หัวเรื่อง: ไม่มีตัวคั่น = ไม่เดา', ctx.gradeRoomFromTitle_('📘 คณิต · ม.5/1'), null);
eq('หัวเรื่อง: ครูแก้เอง = ไม่เดา', ctx.gradeRoomFromTitle_('คณิต ม.5/1'), null);

if (fail) {
  console.error('\n❌ ตัวอ่านแท็บห้องเรียนไม่ผ่าน ' + fail + ' ข้อ');
  process.exit(1);
}
console.log('✅ ตัวอ่านแท็บห้องเรียนผ่านครบ (' + pass + ' ข้อ)');
