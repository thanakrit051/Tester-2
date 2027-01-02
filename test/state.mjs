/**
 * ทดสอบการโหลดห้องเรียนใน js/state.js
 *
 * รัน:  node test/state.mjs
 *
 * ทำไมต้องมี
 * ──────────
 * ฝั่งชีตเลิกจับ lock ตอน "อ่าน" แล้ว (04_Api.gs) เพื่อไม่ให้การเปิดห้อง
 * ต้องยืนรอคำสั่งเขียนที่แอปส่งเบื้องหลังให้เสร็จก่อน แลกมาด้วยความเสี่ยงว่า
 * คำสั่งอ่านจะแซงคำสั่งเขียนที่ยังส่งไม่ถึง แล้วเอาค่าเก่ามาทับจอ
 * = ช่องที่ครูเพิ่งกดหายไปต่อหน้า ทั้งที่ยังอยู่ในคิวและกำลังจะถูกเขียนจริง
 *
 * เคสที่คุมไว้ตรงนี้
 *   1. มีแคช → ต้องวาดทันทีตั้งแต่ยังไม่ได้ยิงเน็ต
 *   2. ของจากชีตมาทับ → ค่าที่ยังค้างคิวต้องอยู่ครบ
 *   3. เปิดห้องที่ยังไม่มีแคช → ต้องล้างของห้องเดิมทิ้ง ไม่ใช่โชว์ค้างไว้
 */

// ── จำลองสิ่งที่เบราว์เซอร์มีให้ ต้องตั้งก่อน import ─────────
// จงใจไม่ประกาศ document — state.js จะข้ามการผูก event listener
// (รวมถึง setInterval ที่จะค้างจนเทสต์ไม่ยอมจบ) ไปเองอย่างปลอดภัย
class FakeStorage {
  getItem(k) { return Object.prototype.hasOwnProperty.call(this, k) ? this[k] : null; }
  setItem(k, v) { this[k] = String(v); }
  removeItem(k) { delete this[k]; }
}
globalThis.localStorage = new FakeStorage();
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true, writable: true });
globalThis.location = { origin: 'https://x.test', pathname: '/', hash: '', search: '' };
globalThis.window = {
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() { return true; },
  history: { state: null, pushState() {}, replaceState() {} }
};

let reply = null;                                   // ข้อมูลที่ "ชีต" จะตอบกลับมา
let waitForTest = null;                             // ค้างคำตอบไว้จนกว่าเทสต์จะสั่งปล่อย
globalThis.fetch = async () => {
  if (waitForTest) await waitForTest;
  return { text: async () => JSON.stringify({ ok: true, data: reply, version: '2.11.0' }) };
};

const api = await import('../js/api.js');
const { state, loadClass, refreshClass, fetchedAt, setCells, sync, addColumnToMany } = await import('../js/state.js');

api.conn.save('https://script.google.com/macros/s/x/exec', 'KEY');

// ── ตัวช่วย ─────────────────────────────────────────────────
const clsOf = (values) => ({
  meta: { classId: 'C1', subject: 'คณิตศาสตร์' },
  students: [{ no: 1, sid: '001', name: 'สมชาย' }, { no: 2, sid: '002', name: 'สมหญิง' }],
  columns: [{ key: 'ATT|1|A1', kind: 'ATT', half: 1, id: 'A1', label: 'คาบ 1', max: 0 }],
  values
});

let pass = 0;
const ok = (cond, name) => {
  if (cond) { pass++; return; }
  console.error('❌ ' + name);
  process.exit(1);
};

// ── 1. มีแคชแล้วต้องวาดทันที ไม่ต้องรอเน็ต ──────────────────
api.cache.set('class.C1', clsOf({ 'ATT|1|A1': { '001': 'ม' } }));
reply = clsOf({ 'ATT|1|A1': { '001': 'ม' } });

let release;
waitForTest = new Promise((r) => { release = r; });
const loading = loadClass('C1');
ok(state.cls !== null, 'มีแคชแต่จอยังว่างระหว่างรอเน็ต');
ok(state.cls.values['ATT|1|A1']['001'] === 'ม', 'ค่าจากแคชไม่ถูกวาด');
ok(state.stale === true, 'ไม่ได้ปักธงว่าข้อมูลมาจากแคช');
ok(state.loadingClass === 'C1', 'ไม่ได้บอกว่ากำลังโหลดห้องไหนอยู่');
release();
await loading;
ok(state.loadingClass === '', 'โหลดเสร็จแล้วแต่ยังค้างสถานะกำลังโหลด');
ok(state.stale === false, 'ได้ข้อมูลสดแล้วแต่ยังบอกว่าเป็นของเก่า');

// ── 2. ของที่ยังค้างคิวต้องไม่ถูกของจากชีตทับหาย ────────────
// จำลอง: ครูเพิ่งกดเช็คชื่อคนที่ 002 คำสั่งยังอยู่ในคิว
// แล้วคำสั่งอ่านแซงไปถึงชีตก่อน ชีตจึงตอบกลับมาโดยยังไม่มีค่านั้น
api.queue.push('setCells', { classId: 'C1', cells: [{ key: 'ATT|1|A1', sid: '002', value: 'ล' }] });
reply = clsOf({ 'ATT|1|A1': { '001': 'ม' } });
waitForTest = null;
await loadClass('C1', { force: true });
ok(state.cls.values['ATT|1|A1']['002'] === 'ล', 'ค่าที่ยังค้างคิวหายไปตอนข้อมูลจากชีตมาทับ');
ok(state.cls.values['ATT|1|A1']['001'] === 'ม', 'ค่าที่ชีตยืนยันแล้วหายไป');

// ค่าที่ค้างคิวต้องติดไปกับแคชด้วย ไม่งั้นเปิดใหม่ตอนออฟไลน์แล้วหาย
ok(api.cache.get('class.C1').values['ATT|1|A1']['002'] === 'ล', 'แคชที่เขียนทับไม่มีค่าที่ค้างคิว');

// ── 3. เปิดห้องที่ยังไม่มีแคช ต้องไม่โชว์ของห้องเดิมค้างไว้ ──
reply = { ...clsOf({}), meta: { classId: 'C2', subject: 'วิทย์' } };
waitForTest = new Promise((r) => { release = r; });
const loading2 = loadClass('C2');
ok(state.cls === null, 'เปิดห้องที่ไม่มีแคชแล้วยังโชว์รายชื่อห้องเดิมค้างอยู่');
ok(state.loadingClass === 'C2', 'ไม่ได้บอกว่ากำลังโหลดห้องใหม่');
release();
await loading2;
ok(state.cls.meta.classId === 'C2', 'โหลดห้องใหม่เสร็จแล้วแต่ข้อมูลไม่ใช่ห้องนั้น');

// ── 4. โครงสร้างที่ยังค้างคิวก็ต้องไม่ถูกทับหาย ──────────
//
// จำลอง: ครูเพิ่งตั้งเกณฑ์ผ่านข้อสอบกลางภาค และเพิ่งเพิ่มข้อสอบเก็บคะแนนอีกตัว
// ทั้งสองยังอยู่ในคิว แล้วคำสั่งอ่านแซงไปถึงชีตก่อน (ฝั่งชีตไม่จับ lock ตอนอ่าน)
// ถ้าเอาของที่อ่านมาทับตรง ๆ เกณฑ์ที่เพิ่งตั้งจะหายจากจอ ครูจะนึกว่า "ห้องนี้ตั้งเกณฑ์ไม่ได้"
api.queue.clear();
api.queue.push('updateColumn', {
  classId: 'C1', key: 'MID|1|mid', label: 'สอบกลางภาค', max: 20, desc: '', pass: 10
});
api.queue.push('addColumn', {
  classId: 'C1', kind: 'QUIZ', half: 1, id: 'q9', label: 'สอบเก็บ 9', max: 10, desc: '', pass: 6
});

reply = {
  ...clsOf({}),
  columns: [
    { key: 'ATT|1|A1', kind: 'ATT', half: 1, id: 'A1', label: 'คาบ 1', max: 0, pass: null },
    { key: 'MID|1|mid', kind: 'MID', half: 1, id: 'mid', label: 'สอบกลางภาค', max: 20, pass: null }
  ]
};
waitForTest = null;
await loadClass('C1', { force: true });

const colAt = (k) => state.cls.columns.find((c) => c.key === k);
ok(colAt('MID|1|mid').pass === 10, 'เกณฑ์ผ่านที่ยังค้างคิวหายไปตอนข้อมูลจากชีตมาทับ');
ok(!!colAt('QUIZ|1|q9'), 'รายการที่เพิ่งเพิ่มแล้วยังค้างคิวหายไปตอนข้อมูลจากชีตมาทับ');
ok(colAt('QUIZ|1|q9').pass === 6, 'รายการใหม่กลับมาแต่เกณฑ์ผ่านหาย');
ok(api.cache.get('class.C1').columns.some((c) => c.key === 'QUIZ|1|q9'),
  'แคชที่เขียนทับไม่มีรายการที่ยังค้างคิว');

// ลบรายการตอนค้างคิว ก็ต้องไม่โผล่กลับมาตอนชีตตอบ
api.queue.clear();
api.queue.push('deleteColumn', { classId: 'C1', key: 'MID|1|mid' });
await loadClass('C1', { force: true });
ok(!colAt('MID|1|mid'), 'รายการที่ลบไปแล้วโผล่กลับมาตอนข้อมูลจากชีตมาทับ');
api.queue.clear();

// ── 5. ดึงห้องที่เปิดอยู่ใหม่เบื้องหลัง (แก้ "รายงานไม่ตรงกับที่เช็ค") ──
//
// ชีตตอบคำสั่งเขียนทันที แต่คำสั่งอ่านค้างไว้จนกว่าเทสต์จะปล่อย
// = จำลองคำสั่งอ่านที่ออกไปก่อน แล้วคำสั่งเขียนแซงไปถึงชีตก่อนตอนมันยังไม่กลับ
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(init.body);
  const ops = (body.payload && body.payload.ops) || [];
  if (body.action === 'batch' && ops.some(o => o.action === 'setCells')) {
    const results = ops.map(o => ({ ok: true, data: { written: (o.payload.cells || []).length } }));
    return { text: async () => JSON.stringify({ ok: true, data: { results }, version: '2.15.0' }) };
  }
  if (waitForTest) await waitForTest;
  return { text: async () => JSON.stringify({ ok: true, data: reply, version: '2.15.0' }) };
};

reply = clsOf({ 'ATT|1|A1': { '001': 'ม' } });
waitForTest = null;
await loadClass('C1', { force: true });

// 5.1 อีกเครื่องแก้ค่าไป → ดึงใหม่แล้วต้องเห็น
reply = clsOf({ 'ATT|1|A1': { '001': 'ข' } });
const before = fetchedAt('C1');
await new Promise(r => setTimeout(r, 5));
await refreshClass({ force: true });
ok(state.cls.values['ATT|1|A1']['001'] === 'ข', 'ดึงใหม่แล้วไม่เห็นค่าที่อีกเครื่องแก้');
ok(fetchedAt('C1') > before, 'ดึงใหม่แล้วไม่ได้จำเวลา');

// 5.2 ของยังใหม่อยู่ → ไม่ต้องยิงซ้ำ
let hits = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (...a) => { hits++; return realFetch(...a); };
await refreshClass({ maxAge: 60_000 });
ok(hits === 0, 'ของเพิ่งดึงมาแต่ยังยิงไปถามชีตซ้ำ');
globalThis.fetch = realFetch;

// 5.3 คิวเขียนสำเร็จระหว่างรออ่าน → ต้องทิ้งของที่อ่านมา ไม่งั้นช่องที่เพิ่งกดหาย
reply = clsOf({ 'ATT|1|A1': { '001': 'ข' } });                       // ชีตตอนที่ "อ่าน" ยังไม่มีค่าของ 002
waitForTest = new Promise((r) => { release = r; });
const reading = refreshClass({ force: true });
setCells([{ key: 'ATT|1|A1', sid: '002', value: 'ส' }], { quiet: true });
await sync();                                                       // เขียนถึงชีตก่อน คิวว่างแล้ว
ok(api.queue.size === 0, 'เทสต์ตั้งไม่ถูก: คิวควรว่างหลังเขียนสำเร็จ');
release();
await reading;
ok(state.cls.values['ATT|1|A1']['002'] === 'ส', 'ของที่อ่านค้างมาเก่ากว่าที่เพิ่งเขียน ทับช่องที่ครูเพิ่งกดหาย');
ok(fetchedAt('C1') === 0, 'ทิ้งของเก่าแล้วต้องให้รอบหน้าดึงใหม่');
waitForTest = null;

// ── 6. เพิ่มชิ้นงานเดียวกันลงหลายห้อง ────────────────────────
// ทุกห้องต้องได้รหัสเดียวกัน · ห้องที่มีสำเนาในเครื่องเห็นทันที · ห้องที่เปิดอยู่ไม่ถูกส่งซ้ำ
api.queue.clear();
api.cache.set('class.C2', { ...clsOf({}), meta: { classId: 'C2', subject: 'คณิตศาสตร์' } });
const key = addColumnToMany({ kind: 'WORK', half: 1, label: 'ใบงานที่ 5', max: 10 }, ['C2', 'C3', 'C1']);
const adds = api.queue.all().filter(j => j.action === 'addColumn');
ok(adds.length === 3, 'ควรเข้าคิว 3 ห้อง (ห้องนี้ + C2 + C3) ไม่ใช่ ' + adds.length);
ok(new Set(adds.map(j => j.payload.id)).size === 1, 'แต่ละห้องได้รหัสชิ้นงานไม่ตรงกัน');
ok(adds.filter(j => j.payload.classId === 'C1').length === 1, 'ห้องที่เปิดอยู่ถูกส่งซ้ำ');
ok(state.cls.columns.some(c => c.key === key), 'ห้องที่เปิดอยู่ไม่เห็นชิ้นงานใหม่');
ok(api.cache.get('class.C2').columns.some(c => c.key === key), 'ห้องที่มีสำเนาในเครื่องไม่เห็นชิ้นงานใหม่ทันที');
ok(api.cache.get('class.C3') === null, 'ห้องที่ไม่เคยเปิดไม่ควรถูกสร้างสำเนาขึ้นมาเอง');
api.queue.clear();

// ── 7. บันทึกไวแล้วของที่โหลดค้างกลับมาทีหลัง ต้องไม่ทับของที่เพิ่งลง ──
//
// อาการที่ครูเจอ: กดเปิดห้อง/เปิดแอป แล้วลงข้อมูลทันทีระหว่างที่ยังโหลดอยู่
// คำสั่งเขียนถึงชีตก่อน (คิวว่างแล้ว) คำสั่งอ่านที่ออกไปก่อนหน้าเพิ่งกลับมา
// พร้อมของเก่า → ค่าที่เพิ่งลงหายไปเหมือนไม่เคยลง ทั้งที่ในชีตมีอยู่แล้ว
const { bootAll, saveConfig, setStudents, savedAt } = await import('../js/state.js');

let bootReply = null;
let cfgDelay = {};                                   // ค้างคำตอบ saveConfig ตามคีย์ที่ส่ง
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(init.body);
  const ops = (body.payload && body.payload.ops) || [];
  const say = (data) => ({ text: async () => JSON.stringify({ ok: true, data, version: '2.21.0' }) });
  if (body.action === 'batch' && ops.some(o => o.action === 'setCells')) {
    return say({ results: ops.map(o => ({ ok: true, data: { written: (o.payload.cells || []).length } })) });
  }
  if (body.action === 'batch' && ops.some(o => o.action === 'setStudents')) {
    return say({ results: ops.map(o => ({ ok: true, data: o.action === 'setStudents' ? reply : { config: {}, classes: [] } })) });
  }
  if (body.action === 'saveConfig') {
    const k = Object.keys(body.payload.entries)[0];
    if (cfgDelay[k]) await cfgDelay[k];
    return say(body.payload.entries);
  }
  if (waitForTest) await waitForTest;
  if (body.action === 'batch') {
    return say({ results: ops.map(o => ({ ok: true, data: o.action === 'bootstrap' ? bootReply : reply })) });
  }
  return say(reply);
};

// 7.1 เปิดห้องแล้วกดทันที
api.queue.clear();
api.cache.set('class.C1', clsOf({ 'ATT|1|A1': { '001': 'ม' } }));
reply = clsOf({ 'ATT|1|A1': { '001': 'ม' } });
waitForTest = new Promise((r) => { release = r; });
const opening = loadClass('C1', { force: true });
setCells([{ key: 'ATT|1|A1', sid: '002', value: 'ส' }], { quiet: true });
await sync();
ok(api.queue.size === 0, 'เทสต์ตั้งไม่ถูก: คิวควรว่างหลังเขียนสำเร็จ');
ok(savedAt() > 0, 'ส่งสำเร็จแล้วแต่ sync พังกลางทาง ป้าย "บันทึกแล้ว" ไม่ขึ้น');
release();
await opening;
waitForTest = null;
ok(state.cls.values['ATT|1|A1']['002'] === 'ส', 'เปิดห้องแล้วกดทันที: ของที่โหลดค้างทับค่าที่เพิ่งลง');
ok(state.cls.values['ATT|1|A1']['001'] === 'ม', 'เปิดห้องแล้วกดทันที: ค่าเดิมจากชีตหาย');
ok(api.cache.get('class.C1').values['ATT|1|A1']['002'] === 'ส', 'เปิดห้องแล้วกดทันที: แคชถูกของเก่าทับ');
ok(fetchedAt('C1') === 0, 'ของที่อ่านเก่ากว่าที่เขียน ต้องให้รอบหน้าดึงใหม่');

// 7.2 ค่าที่อีกเครื่องแก้ในรอบอ่านเดียวกันยังต้องเห็น ไม่ใช่ทิ้งของที่อ่านมาทั้งก้อน
reply = clsOf({ 'ATT|1|A1': { '001': 'ข' } });
waitForTest = new Promise((r) => { release = r; });
const opening2 = loadClass('C1', { force: true });
setCells([{ key: 'ATT|1|A1', sid: '002', value: 'ล' }], { quiet: true });
await sync();
release();
await opening2;
waitForTest = null;
ok(state.cls.values['ATT|1|A1']['001'] === 'ข', 'ค่าที่อีกเครื่องแก้หายไป');
ok(state.cls.values['ATT|1|A1']['002'] === 'ล', 'ค่าที่เพิ่งลงหายไป');

// 7.3 เปิดแอปแล้วกดทันที (bootAll)
api.lastClass.set('C1');
bootReply = { config: { teacher: 'เดิม' }, classes: [{ classId: 'C1' }, { classId: 'C2' }] };
reply = clsOf({ 'ATT|1|A1': { '001': 'ม' } });
waitForTest = new Promise((r) => { release = r; });
const booting = bootAll();
setCells([{ key: 'ATT|1|A1', sid: '001', value: 'ข' }], { quiet: true });
await sync();
release();
await booting;
waitForTest = null;
ok(state.cls.values['ATT|1|A1']['001'] === 'ข', 'เปิดแอปแล้วกดทันที: ของที่โหลดค้างทับค่าที่เพิ่งลง');

// 7.4 สลับห้องระหว่างเปิดแอป → ต้องไม่ถูกดึงกลับไปห้องเดิม
waitForTest = new Promise((r) => { release = r; });
const booting2 = bootAll();
const other = { ...clsOf({}), meta: { classId: 'C2', subject: 'วิทย์' } };
state.classId = 'C2'; state.cls = other;
release();
await booting2;
waitForTest = null;
ok(state.classId === 'C2' && state.cls.meta.classId === 'C2', 'สลับห้องระหว่างเปิดแอปแล้วถูกดึงกลับห้องเดิม');

// 7.5 บันทึกตั้งค่า/ตารางสอนระหว่างเปิดแอป → ของที่โหลดค้างต้องไม่ทับ
api.lastClass.set('C1');
state.classId = 'C1'; state.cls = clsOf({});
bootReply = { config: { timetable: 'เก่า' }, classes: [{ classId: 'C1' }, { classId: 'C2' }] };
waitForTest = new Promise((r) => { release = r; });
const booting3 = bootAll();
await saveConfig({ timetable: 'ใหม่' });
ok(state.config.timetable === 'ใหม่', 'เทสต์ตั้งไม่ถูก: บันทึกแล้วค่าต้องเปลี่ยน');
release();
await booting3;
waitForTest = null;
ok(state.config.timetable === 'ใหม่', 'บันทึกตารางสอนระหว่างเปิดแอป: ของที่โหลดค้างทับค่าที่เพิ่งบันทึก');
ok(api.cache.get('bootstrap').config.timetable === 'ใหม่', 'บันทึกตารางสอนระหว่างเปิดแอป: แคชถูกของเก่าทับ');

// 7.6 บันทึกตั้งค่าหลายช่องรัว ๆ → ส่งทีละคำสั่งตามลำดับ คำตอบของช่องแรกต้องไม่ทับช่องหลัง
let letFirstGo;
cfgDelay = { a: new Promise((r) => { letFirstGo = r; }) };
const saved = [];
const s1 = saveConfig({ a: 1 }).then(() => saved.push('a'));
const s2 = saveConfig({ b: 2 }).then(() => saved.push('b'));
await new Promise(r => setTimeout(r, 5));
ok(saved.length === 0, 'คำสั่งบันทึกตั้งค่าแซงกันได้ ต้องส่งทีละคำสั่ง');
letFirstGo();
await Promise.all([s1, s2]);
ok(saved.join() === 'a,b', 'บันทึกตั้งค่าไม่เรียงตามลำดับที่กด');
ok(state.config.b === 2, 'คำตอบของคำสั่งแรกทับค่าของคำสั่งหลัง');
cfgDelay = {};

// 7.7 แก้รายชื่อระหว่างที่ยังโหลดค้าง → ของที่อ่านก่อนแก้ต้องไม่ทับรายชื่อใหม่
state.classId = 'C1'; state.cls = clsOf({});
reply = clsOf({});
waitForTest = new Promise((r) => { release = r; });
const opening3 = loadClass('C1', { force: true });
const oldReply = reply;
reply = { ...clsOf({}), students: [{ no: 1, sid: '009', name: 'ใหม่' }] };
waitForTest = null;
await setStudents(reply.students);
ok(state.cls.students[0].sid === '009', 'เทสต์ตั้งไม่ถูก: รายชื่อควรเปลี่ยนแล้ว');
reply = oldReply;
release();
await opening3;
ok(state.cls.students[0].sid === '009', 'แก้รายชื่อระหว่างโหลดค้าง: ของเก่าทับรายชื่อใหม่');

// ── 8. ข้อมูลมาถึงตอนครูกำลังพิมพ์ ต้องไม่วาดทับช่องนั้น ──
const S = await import('../js/state.js');
let draws = 0;
S.subscribe(() => { draws++; });
let committedTo = null;
const box = { tagName: 'INPUT', type: 'text', blur() { committedTo = state.classId; globalThis.document.activeElement = null; } };
globalThis.document = { activeElement: null, getElementById: () => ({ contains: () => true }) };

state.classId = 'C1'; state.cls = clsOf({});
reply = clsOf({ 'ATT|1|A1': { '001': 'ม' } });
waitForTest = new Promise((r) => { release = r; });
const opening8 = loadClass('C1');
globalThis.document.activeElement = box;          // รายชื่อขึ้นแล้ว ครูเริ่มพิมพ์
draws = 0;
release();
await opening8;
ok(draws === 0, 'ข้อมูลจากชีตมาถึงแล้ววาดทับช่องที่กำลังพิมพ์');
ok(globalThis.document.activeElement === box, 'ข้อมูลจากชีตมาถึงแล้วโฟกัสหลุดจากช่องที่กำลังพิมพ์');
ok(state.cls.values['ATT|1|A1']['001'] === 'ม', 'พักการวาดแล้วข้อมูลใหม่ต้องเข้า state ตามปกติ');

// ครูกดเปลี่ยนห้องเองทั้งที่ยังพิมพ์ค้าง → บันทึกลงห้องเดิมก่อน แล้ววาดทันที
waitForTest = null;
const opening9 = loadClass('C2');
ok(committedTo === 'C1', 'ค่าที่พิมพ์ค้างต้องถูกบันทึกก่อนเปลี่ยนห้อง');
ok(draws > 0, 'ครูกดเปลี่ยนห้องเองแล้วหน้าจอไม่ขยับ');
await opening9;
delete globalThis.document;

// ── 9. โหลดเผื่อครบทุกห้อง ไม่ใช่แค่ 4 ห้องแรก ─────────────
api.cache.clearAll(); api.queue.clear();
const ids9 = Array.from({ length: 10 }, (_, i) => 'P' + i);
api.lastClass.set('P0'); state.classId = '';
const plainFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  const q = JSON.parse(opt.body);
  const one = (o) => ({ ok: true, data: o.action === 'bootstrap'
    ? { config: {}, classes: ids9.map(classId => ({ classId })) }
    : { ...clsOf({}), meta: { classId: o.payload.classId } } });
  return { text: async () => JSON.stringify({ ok: true, data: { results: q.payload.ops.map(one) } }) };
};
await S.bootAll();
await new Promise(r => setTimeout(r, 50));
for (const id of ids9) ok(api.cache.get('class.' + id)?.meta.classId === id, 'ไม่ได้โหลดเผื่อห้อง ' + id);
globalThis.fetch = plainFetch;

console.log(`✅ การโหลดห้องเรียนผ่านครบ (${pass} ข้อ)`);
