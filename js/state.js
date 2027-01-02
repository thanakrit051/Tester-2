/* AssignCheck V2 — สถานะแอป + การอ่าน/เขียนข้อมูล (optimistic + ออฟไลน์) */

import * as api from './api.js';
import { toast } from './dom.js';
import { settingsFrom } from './score.js';

export const state = {
  config: {},
  classes: [],
  classId: '',
  cls: null,
  view: 'home',
  stale: false,           // true = ข้อมูลมาจากแคช ยังไม่ได้ซิงค์
  loadingClass: '',       // classId ที่กำลังรอข้อมูลจากชีตอยู่ ('' = ไม่ได้รออะไร)
  user: null,             // บัญชีที่กำลังใช้งาน { email, name }
  /* รู้จริงไหมว่ามีห้องอะไรบ้าง (ได้คำตอบจากชีต หรือมีสำเนาในเครื่อง)
   * false + classes ว่าง = "ยังไม่รู้" ไม่ใช่ "ไม่มีห้อง" — หน้าแรกต้องไม่บอกว่ายังไม่มีห้องเรียน
   * ไม่งั้นครูเห็นห้องหายทั้งหมดทุกครั้งที่เน็ตสะดุดตอนเปิดแอป */
  classesKnown: false,
  classesError: '',       // เหตุที่โหลดรายชื่อห้องไม่ได้ล่าสุด ('' = ไม่มีปัญหา)
  installPrompt: null
};

const subs = new Set();
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }

/**
 * แจ้งให้หน้าจอวาดใหม่
 * ห่อ try ไว้เพราะคนเรียก emit() ส่วนใหญ่คือฟังก์ชันที่เพิ่งบันทึกข้อมูลเสร็จ
 * ถ้าการวาดหน้าพังแล้วดันขึ้นมาถึงตรงนี้ การบันทึกจะดูเหมือนล้มไปด้วย
 * ทั้งที่ค่าลงคิวเรียบร้อยแล้ว
 */
function emitNow() {
  bgPending = false;
  subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
}

/* ── กันไม่ให้การวาดหน้าใหม่ไปทำลายช่องที่ผู้ใช้กำลังกรอกอยู่ ──
 *
 * render() ล้าง DOM ทิ้งทั้งหน้าแล้วสร้างใหม่ ถ้ามันทำงานตอนที่ผู้ใช้
 * คาเคอร์เซอร์อยู่ในช่องไหน ช่องนั้นจะถูกแทนที่ด้วย element ตัวใหม่
 *   · ช่องข้อความ/ตัวเลข → เคอร์เซอร์เด้ง แป้นพิมพ์บนมือถือปิดเอง
 *   · <input type="date"> → ปฏิทินของเครื่องเกาะกับ element เดิมอยู่
 *     พอ element หาย ปฏิทินก็ปิดตัวเอง = ตั้งวันไม่ได้เลย
 *
 * iOS Safari ทำให้เห็นชัดที่สุด เพราะพอเปิดปฏิทินมันจะเซ็ตวันปัจจุบัน
 * แล้วยิง change ทันทีตั้งแต่ผู้ใช้ยังไม่ได้เลือกอะไร การวาดใหม่จึงเกิดขึ้น
 * ตอนปฏิทินเพิ่งกางออกมา — อาการคือ "ปฏิทินขึ้นแล้วปิดเอง"
 *
 * เดิมไล่แก้เป็นช่อง ๆ ซึ่งไม่จบ เพราะอะไรก็เรียก emit() ได้
 * จึงกันที่ต้นทางแทน: ระหว่างที่ปฏิทิน/นาฬิกาของเครื่องกางอยู่ ให้พัก
 * การวาดไว้ก่อน แล้วค่อยวาดตอนออกจากช่อง
 *
 * จงใจจำกัดไว้แค่ช่องที่มีหน้าต่างของระบบเกาะอยู่เท่านั้น
 * ถ้าพักการวาดให้ทุกช่องที่โฟกัส แล้วมีอะไรทำให้โฟกัสค้าง
 * ทั้งแอปจะหยุดอัปเดตไปเลย ซึ่งแย่กว่าอาการเดิมมาก
 * ช่องข้อความ/ตัวเลขแก้ที่ต้นทางไปแล้ว (บันทึกแบบ quiet + อัปเดต DOM เอง)
 */
const PICKER_TYPES = ['date', 'time', 'datetime-local', 'month', 'week'];
let pending = false;
let bgPending = false;      // มีการวาดเบื้องหลังที่รอครูพิมพ์เสร็จ (ดู emitBg)

/** ปฏิทิน/นาฬิกาของเครื่องกางอยู่ไหม */
const pickerOpen = () => {
  try {
    const el = document.activeElement;
    if (!el || el.tagName !== 'INPUT') return false;
    if (!PICKER_TYPES.includes(el.type)) return false;
    const app = document.getElementById('app');
    return !!(app && app.contains(el));
  } catch (e) { return false; }
};

let pendingSince = 0;

export function emit() {
  if (pickerOpen()) {
    if (!pending) pendingSince = Date.now();
    pending = true;
    return;
  }
  pending = false;
  commitTyping();
  emitNow();
}

/* ── ข้อมูลมาถึงตอนครูกำลังพิมพ์ ──────────────────────────────
 *
 * เปลี่ยนห้องแล้วรายชื่อขึ้นทันทีจากแคช ครูจึงเริ่มกรอกได้เลย แต่ชีตตอบกลับอีก 3–10 วินาที
 * ถัดมา เดิมพอคำตอบมาถึงก็วาดใหม่ทั้งหน้า ทับช่องที่พิมพ์ค้างอยู่
 *   · Chrome ยิง change ตอนช่องถูกถอด ค่าจึงลงชีต แต่บนจอกลับว่าง
 *   · เบราว์เซอร์ที่ไม่ยิงให้ = เลขหายจริง
 *
 * การวาดที่ครูไม่ได้สั่ง (ข้อมูลจากชีต · สถานะเน็ต) จึงใช้ emitBg() ซึ่งรอให้ออกจากช่องก่อน
 * ส่วนที่ครูกดเองยังใช้ emit() วาดทันทีเหมือนเดิม โฟกัสค้างแค่ไหนแอปก็ไม่หยุดตอบสนอง
 */
const NOT_TYPING = ['checkbox', 'radio', 'button', 'submit', 'range', 'file', 'color'];

/** ช่องที่กำลังพิมพ์อยู่ในหน้าแอป (ไม่นับกล่อง modal เพราะการวาดหน้าไม่แตะ) */
function typingEl() {
  try {
    const el = document.activeElement;
    if (!el || !(el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NOT_TYPING.includes(el.type)))) return null;
    const app = document.getElementById('app');
    return app && app.contains(el) ? el : null;
  } catch (e) { return null; }
}

/**
 * ให้ช่องที่พิมพ์ค้างอยู่บันทึกตัวเองก่อนหน้าจอถูกเปลี่ยน (blur ทำให้เบราว์เซอร์ยิง change)
 * ต้องเรียกก่อนเปลี่ยน state.classId ด้วย ไม่งั้นคะแนนของห้องเดิมจะไปลงห้องใหม่
 */
function commitTyping() {
  const el = typingEl();
  if (el) { try { el.blur(); } catch (e) {} }
}

/** วาดใหม่เพราะข้อมูลเบื้องหลังเปลี่ยน — ถ้าครูพิมพ์อยู่ รอจนออกจากช่อง */
export function emitBg() {
  if (typingEl()) { bgPending = true; return; }
  emit();
}

/* นิ้วยังแตะค้างอยู่ห้ามวาด — ปุ่มใต้นิ้วจะถูกแทนที่ก่อนเกิด click แล้วกดไม่ติด */
let pointerAt = 0;
const pointerHeld = () => pointerAt && Date.now() - pointerAt < 3000;
function flushBg() {
  if (bgPending && !pointerHeld() && !typingEl()) emit();
}

/** ปฏิทินปิดแล้ว — ถ้ามีการวาดที่พักไว้ ค่อยทำตอนนี้ */
function flushPending() {
  if (!pending) return;
  // รอให้โฟกัสไปนิ่งก่อน กันกรณีย้ายจากช่องหนึ่งไปอีกช่องหนึ่ง
  setTimeout(() => { if (pending && !pickerOpen()) { pending = false; emitNow(); } }, 0);
}
try {
  document.addEventListener('focusout', flushPending, true);
  // ตาข่ายรับ: ผู้ใช้แตะหรือพิมพ์ที่อื่นเมื่อไหร่ ต้องไม่มีอะไรค้างอยู่
  document.addEventListener('click', flushPending, true);
  document.addEventListener('keydown', flushPending, true);
  document.addEventListener('visibilitychange', flushPending);

  const soon = () => setTimeout(flushBg, 250);
  document.addEventListener('focusout', soon, true);
  document.addEventListener('pointerdown', () => { pointerAt = Date.now(); }, true);
  for (const ev of ['pointerup', 'pointercancel']) {
    document.addEventListener(ev, () => { pointerAt = 0; soon(); }, true);
  }

  // ตาข่ายชั้นสุดท้าย — เผื่อปฏิทินปิดไปโดยไม่ยิง event ที่เราดักไว้
  // (บางเบราว์เซอร์บนมือถือทำแบบนั้น) เช็คเบา ๆ วินาทีละครั้ง
  //
  // มีเพดานเวลาด้วย: ถ้าค้างเกิน 8 วินาทีให้วาดเลยไม่ว่าจะยังโฟกัสอยู่ไหม
  // เพราะถ้าโฟกัสค้างอยู่ในช่องด้วยเหตุอะไรก็ตาม แอปจะหยุดอัปเดตไปเรื่อย ๆ
  // ซึ่งแย่กว่าปฏิทินถูกปิดมาก — 8 วินาทีนานพอสำหรับการเลือกวันตามปกติ
  setInterval(() => {
    flushBg();
    if (!pending) return;
    if (!pickerOpen() || Date.now() - pendingSince > 8000) { pending = false; emitNow(); }
  }, 1000);
} catch (e) {}

export function settings() { return settingsFrom(state.config); }

/* ── เราเตอร์: ผูกหน้าเข้ากับประวัติของเบราว์เซอร์ ──────────
 *
 * เดิม go() เปลี่ยนแค่ตัวแปรในหน่วยความจำ ปุ่มย้อนกลับของเครื่องจึงไม่รู้จักแอปเลย
 * ครูที่อยู่หน้า "งาน/คะแนน" แล้วกดย้อนกลับ = ออกจากแอปทันที
 * (ถ้าติดตั้งเป็นแอปบนมือถือคือปิดไปเลย) แถมส่งลิงก์เจาะจงหน้าให้กันก็ไม่ได้
 *
 * ตัวตัดสินว่าหน้าไหนเปิดได้บ้างอยู่ที่ app.js เพราะรายชื่อหน้าอยู่ที่นั่น
 * ตรงนี้รับผิดชอบแค่การบันทึกลงประวัติอย่างเดียว
 */

/**
 * บันทึกหน้าปัจจุบันลงประวัติ (replace = เขียนทับรายการล่าสุดแทนการเพิ่มใหม่)
 *
 * ⚠️ ต้องเขียน window.history ให้เต็ม — ไฟล์นี้มีตัวแปรชื่อ editLog ที่เมื่อก่อน
 *    ชื่อ history อยู่ก่อนแล้ว เขียนสั้น ๆ ว่า history เมื่อไหร่จะไปโดนตัวนั้นแทน
 *    แล้วเงียบหายไปกับ catch ข้างล่างโดยไม่มีใครรู้
 */
export function pushView(view, replace, sub = '', deep = false) {
  try {
    const url = location.pathname + location.search + '#' + view + (sub ? '/' + encodeURIComponent(sub) : '');
    const h = window.history;
    const st = { acView: view, sub: sub || '', deep: !!deep };
    if (replace) h.replaceState(st, '', url);
    else h.pushState(st, '', url);
    routeNow.view = view; routeNow.sub = st.sub; routeNow.deep = st.deep;
  } catch (e) {
    // ประวัติเป็นของแถม ห้ามทำให้การเปลี่ยนหน้าพัง
  }
}

/**
 * รายการประวัติที่แอปเขียนไว้ล่าสุด — ใช้ตอนปุ่มย้อนกลับไปปิดกล่องแทน
 * (ตอนนั้นเบราว์เซอร์ถอยไปแล้วหนึ่งรายการ ต้องเขียนรายการเดิมคืนให้ตรงกับที่ยังเห็นอยู่)
 *
 * sub = หน้าย่อยในหน้าเดียวกัน (ชิ้นงานที่เปิดกรอก · แท็บรายคน · หน้าประวัติเช็คชื่อ)
 * deep = รายการนี้ซ้อนบนรายการหลักของหน้า → ออกจากหน้าย่อยในแอปต้องถอยประวัติคืนด้วย
 */
export const routeNow = { view: '', sub: '', deep: false };

/**
 * เปลี่ยนหน้า
 * @param opts.silent  true = มาจากปุ่มย้อนกลับ อย่าไปเพิ่มรายการประวัติซ้ำ
 */
export function go(view, opts = {}) {
  if (state.view === view) return;
  commitTyping();
  const prev = state.view;
  state.view = view;
  if (!opts.silent) {
    // ยังไม่เคยมีรายการของแอปในประวัติเลย (เช่นเพิ่งเชื่อมต่อเสร็จ)
    // ปักหมุดหน้าเดิมไว้ก่อน ไม่งั้นกดย้อนกลับครั้งแรกจะหลุดออกจากแอปทันที
    try { if (!window.history.state || !window.history.state.acView) pushView(prev, true); } catch (e) {}
    pushView(view);
  }
  window.scrollTo({ top: 0 });
  emit();
  // หน้าที่ "อ่านสรุป" ต้องเป็นของล่าสุด — ครูมักเช็คชื่อจากอีกเครื่องแล้วมาดูตรงนี้
  if (READ_VIEWS.includes(view)) refreshClass({ maxAge: REFRESH_AFTER });
}

// ── ลำดับบล็อกซ้าย→ขวา (ให้ตรงกับชีต) ──────────────────────
const BLOCK_ORDER = ['ATT|1', 'WORK|1', 'QUIZ|1', 'MID|1', 'ATT|2', 'WORK|2', 'QUIZ|2', 'FIN|2', 'SUM|0'];
const blockIdx = (c) => {
  const i = BLOCK_ORDER.indexOf(c.kind + '|' + (c.kind === 'SUM' ? 0 : c.half));
  return i < 0 ? 99 : i;
};

function sortColumns(cols) {
  return cols.slice().sort((a, b) => blockIdx(a) - blockIdx(b) || String(a.id).localeCompare(String(b.id)));
}

/**
 * รับประกันรูปร่างของข้อมูลห้องเรียนก่อนเอาไปใช้
 *
 * ทุกหน้าจออ่าน cls.students / cls.columns / cls.values ตรง ๆ โดยไม่กันค่าว่าง
 * ถ้าได้ก้อนที่ไม่ครบ (แคชจากแอปเวอร์ชันเก่า · เขียนค้างตอนพื้นที่เต็ม ·
 * ชีตตอบไม่ครบ) หน้าจอจะพังทุกครั้งที่เปิด และเพราะแคชอยู่ในเครื่องถาวร
 * มันจะพังซ้ำทุกครั้งจนกว่าจะล้างข้อมูลเว็บทิ้งเอง — ครูแก้เองไม่ได้
 *
 * กันไว้ที่จุดเดียวตรงนี้ ดีกว่าไปไล่ใส่ ?? [] ทุกบรรทัดใน 8 ไฟล์
 */
function normalizeClass(d) {
  if (!d || typeof d !== 'object') return null;
  return {
    ...d,
    meta: (d.meta && typeof d.meta === 'object') ? d.meta : {},
    students: Array.isArray(d.students) ? d.students : [],
    columns: sortColumns(Array.isArray(d.columns) ? d.columns : []),
    values: (d.values && typeof d.values === 'object') ? d.values : {}
  };
}

// ── โหลดข้อมูล ──────────────────────────────────────────────

/**
 * โหลดทุกอย่างที่ต้องใช้ตอนเปิดแอปด้วยการยิงครั้งเดียว
 *
 * เดิมยิง 2 รอบเรียงกัน (bootstrap แล้วค่อย getClass) ซึ่งช้าเป็นเท่าตัว
 * เพราะ Apps Script ตอบรอบละ 1–3 วินาที · ห้องที่จะเปิดรู้ล่วงหน้าจากเครื่องอยู่แล้ว
 * จึงขอพร้อมกันไปเลยผ่านคำสั่ง batch ที่ฝั่งชีตมีอยู่แล้ว
 */
export async function bootAll() {
  const want = api.lastClass.get();

  // วาดจากแคชก่อน ผู้ใช้จะได้เห็นของทันทีระหว่างรอเน็ต
  const cachedBoot = api.cache.get('bootstrap');
  if (cachedBoot) {
    state.config = cachedBoot.config || {};
    if (Array.isArray(cachedBoot.classes)) { state.classes = cachedBoot.classes; state.classesKnown = true; }
    state.stale = true;
  }
  const cachedCls = want ? api.cache.get('class.' + want) : null;
  if (cachedCls) { state.cls = normalizeClass(cachedCls); state.classId = want; state.stale = true; }
  if (cachedBoot || cachedCls) emit();

  if (!api.conn.ready) return;

  const ops = [{ action: 'bootstrap', payload: {} }];
  if (want) ops.push({ action: 'getClass', payload: { classId: want } });

  let res;
  const read = startRead();
  try {
    res = await api.call('batch', { ops });
  } catch (e) {
    state.classesError = e instanceof api.OfflineError ? 'ต่อเน็ตไม่ได้' : e.message;
    emitBg();
    if (!(e instanceof api.OfflineError)) toast(e.message, 'err');
    if (e instanceof api.ApiError && e.code === 'AUTH') throw e;
    return;
  }

  const list = res.results || [];
  const boot = list[0];
  if (boot && boot.ok) {
    /* ระหว่างรอ ครูบันทึกอะไรไปแล้ว → ของที่อ่านมาเก่ากว่าที่เพิ่งบันทึก
     * ค่าตั้งค่า (รวมตารางสอน) และรายชื่อห้องไม่มีคิวให้ทับกลับ จึงเก็บของบนจอไว้ */
    const d = { ...boot.data };
    if (read.config !== configSaves) d.config = state.config;
    if (read.direct !== directWrites) d.classes = state.classes;
    applyBootstrap(d);
  } else {
    // เดิมเงียบไปเฉย ๆ — ครูเห็นแค่ว่าห้องหาย โดยไม่รู้ว่าชีตตอบว่าอะไร
    state.classesError = (boot && boot.error) || 'ชีตไม่ส่งรายชื่อห้องมา';
    toast('โหลดรายชื่อห้องไม่สำเร็จ: ' + state.classesError, 'err', 5000);
  }

  const got = list[1];
  // ครูสลับไปห้องอื่นระหว่างรอ — ห้ามดึงกลับมาห้องที่จำไว้
  if (got && got.ok && got.data && (!state.classId || state.classId === want)) {
    const next = fromSheet(got.data, want, read);
    if (next) {
      state.cls = next;
      state.classId = want;
      api.cache.set('class.' + want, state.cls);
    }
  }
  emitBg();

  // รายชื่อห้องโหลดไม่ขึ้น → ห้ามสรุปว่าห้องที่จำไว้ "ถูกลบไปแล้ว" แล้วสลับห้องให้เอง
  if (!(boot && boot.ok)) return;

  // ห้องที่จำไว้ถูกลบไปแล้ว หรือยังไม่เคยเลือกห้อง → เปิดห้องแรกให้
  const okClass = state.classes.some(c => c.classId === state.classId);
  if (!okClass) {
    const first = state.classes[0];
    if (first) await loadClass(first.classId);
    else { state.cls = null; state.classId = ''; emit(); }
  }

  prefetchClasses();   // โหลดห้องที่เหลือเผื่อไว้เบื้องหลัง — ไม่ต้องรอ
}

/* โหลดเผื่อครบทุกห้อง ขอรอบละกี่ห้อง และยอมให้แคชกินพื้นที่เพิ่มได้เท่าไร
 *
 * localStorage มีราว 5 MB ต่อโดเมน และ "คิวงานที่รอส่งขึ้นชีต" ต้องมีที่อยู่เสมอ
 * ถ้าแคชกินจนเต็ม storage.js จะถอยไปเก็บในหน่วยความจำแทน ซึ่งแปลว่า
 * คะแนนที่ยังส่งไม่สำเร็จจะหายตอนปิดหน้า — แลกไม่คุ้มกับความเร็วที่ได้
 */
const PREFETCH_CLASSES = 4;
const PREFETCH_BYTES = 800_000;

/**
 * ดึงห้องที่ยังไม่มีในแคชมาเก็บไว้เงียบ ๆ หลังเปิดแอปเสร็จ
 *
 * ครูส่วนใหญ่สอนหลายห้องและสลับไปมาทั้งวัน ห้องที่ยังไม่เคยเปิดในเครื่องนี้
 * จะไม่มีอะไรให้วาดเลย ต้องนั่งรอเน็ตเต็ม ๆ ทุกครั้ง
 * ขอทีเดียวหลายห้องผ่าน batch (เสีย 1 รอบเน็ต) แล้วเก็บใส่แคชไว้เฉย ๆ
 * ไม่แตะหน้าจอและไม่ขึ้นแถบ "กำลังโหลด" เพราะครูไม่ได้สั่งงานนี้
 */
async function prefetchClasses() {
  if (!api.conn.ready || !api.net.online || !api.storagePersistent()) return;

  const ids = state.classes
    .map(c => c.classId)
    .filter(id => id && id !== state.classId && !api.cache.get('class.' + id));

  // ทีละรอบ ไม่ขอทุกห้องรวดเดียว — คำตอบก้อนใหญ่เกินจะช้าและล้มทั้งก้อน
  let used = 0;
  for (let i = 0; i < ids.length; i += PREFETCH_CLASSES) {
    const part = ids.slice(i, i + PREFETCH_CLASSES);
    let res;
    const read = startRead();
    try {
      res = await api.call('batch', {
        ops: part.map(id => ({ action: 'getClass', payload: { classId: id } }))
      }, { quiet: true });
    } catch (e) {
      return;   // เป็นแค่การโหลดเผื่อ ล้มก็เงียบไป ครูไม่ต้องรับรู้
    }

    const list = res.results || [];
    for (let k = 0; k < part.length; k++) {
      const r = list[k], id = part[k];
      if (!api.storagePersistent()) return;
      if (!r || !r.ok || !r.data) continue;
      // ระหว่างรอ ครูเปิดห้องนี้ไปแล้ว — ในแคชคือของที่ใหม่กว่า อาจมีค่าที่เพิ่งลงอยู่ด้วย
      if (id === state.classId || api.cache.get('class.' + id)) continue;
      // ห้องอื่นก็มีงานค้างคิวได้ (ครูกรอกห้องนี้แล้วสลับไปห้องอื่นก่อนคิวส่งเสร็จ)
      // ถ้าเก็บของดิบลงแคช พอสลับกลับมาจะเห็นของเก่าจนกว่าคิวจะส่งสำเร็จ
      const cls = withPending(normalizeClass(r.data), id, read.acked);
      used += JSON.stringify(cls).length;
      if (used > PREFETCH_BYTES) return;
      api.cache.set('class.' + id, cls);
    }
  }
}

export async function loadClass(classId, { force = false } = {}) {
  commitTyping();   // ก่อนเปลี่ยนห้อง — ค่าที่พิมพ์ค้างต้องลงห้องเดิม
  if (!classId) { state.cls = null; state.classId = ''; emit(); return; }
  state.classId = classId;
  api.lastClass.set(classId);

  /* วางของที่มีอยู่ลงจอทันที แล้วค่อยไปถามชีตเบื้องหลัง
   *
   * ต้องล้าง state.cls ทิ้งด้วยเมื่อห้องใหม่ยังไม่มีในแคช ไม่งั้นหน้าที่เปิดต่อ
   * จะโชว์รายชื่อของห้องเดิมค้างอยู่ 2-3 วินาทีเหมือนกดผิดห้อง
   * (Apps Script ตอบรอบละ 2-3 วินาที บางครั้งถึง 10)
   */
  const cached = api.cache.get('class.' + classId);
  state.cls = cached ? normalizeClass(cached) : null;
  state.stale = !!cached;
  state.loadingClass = classId;
  emit();

  if (!force && cached && !api.net.online) { state.loadingClass = ''; emit(); return; }

  try {
    const read = startRead();
    const data = await api.call('getClass', { classId });
    if (state.classId !== classId) return;          // ครูสลับไปห้องอื่นระหว่างรอ — ของที่ได้มาไม่ใช่ของหน้านี้แล้ว
    const next = fromSheet(data, classId, read);
    if (next) {
      state.cls = next;
      state.stale = false;
      api.cache.set('class.' + classId, state.cls);
    }
  } catch (e) {
    if (!(e instanceof api.OfflineError)) toast(e.message, 'err');
  } finally {
    if (state.classId === classId) state.loadingClass = '';
    emitBg();
  }
}

/* ── ดึงห้องที่เปิดอยู่ใหม่เบื้องหลัง ─────────────────────────
 *
 * อาการที่ครูเจอ: "หน้ารายงานผลกับข้อมูลที่เช็คไม่ตรงกันในบางครั้ง"
 * แอปโหลดห้องจากชีตแค่ตอนเปิดแอปกับตอนสลับห้อง หลังจากนั้นไม่เคยถามชีตอีกเลย
 *   · เช็คชื่อจากมือถือ แล้วมาดูรายงานบนคอมที่เปิดแอปค้างไว้ → เห็นของเมื่อเช้า
 *   · แอปบนมือถือที่พับไว้ทั้งวัน (PWA ไม่โหลดหน้าใหม่เอง) → ไม่รู้ว่าอีกเครื่องแก้อะไรไป
 *   · แก้ในชีตตรง ๆ → แอปไม่เห็นจนกว่าจะกดรีเฟรช ซึ่งครูไม่รู้ว่าต้องกด
 * จึงดึงใหม่ให้เองเมื่อเปิดหน้าที่ใช้อ่านสรุป และเมื่อกลับมาที่แอปหลังพับไว้สักพัก
 */
const REFRESH_AFTER = 60_000;                          // ของที่อายุเกินนี้ถือว่าอาจเก่าแล้ว
const READ_VIEWS = ['home', 'report', 'summary'];      // หน้าที่ครูมาดูตัวเลข ไม่ได้มากรอก
const fetched = {};                                    // classId → เวลาที่เริ่มขอข้อมูลชุดที่แสดงอยู่
let directWrites = 0;                                  // นับคำสั่งแก้โครงสร้างที่ไม่ผ่านคิว (รายชื่อ · ข้อมูลห้อง · ลบห้อง)
let configSaves = 0;                                   // นับรอบที่บันทึกตั้งค่าสำเร็จ
let refreshing = '';

/** ข้อมูลห้องนี้บนจอเป็นของที่ขอจากชีตเมื่อไหร่ (0 = ยังไม่เคยในรอบเปิดแอปนี้ · มาจากแคช) */
export const fetchedAt = (classId) => fetched[classId] || 0;

/**
 * @param force  ดึงเลยไม่ว่าของเดิมจะใหม่แค่ไหน
 * @param maxAge ดึงเฉพาะเมื่อของเดิมเก่ากว่านี้ (มิลลิวินาที)
 * @param loud   ครูกดเอง → ขึ้นแถบโหลดและบอกผล · ไม่งั้นทำเงียบ ๆ
 */
export async function refreshClass({ force = false, maxAge = 0, loud = false } = {}) {
  const classId = state.classId;
  if (!classId || !state.cls || !api.conn.ready || !api.net.online) return;
  if (refreshing === classId) return;
  if (!force && maxAge && Date.now() - fetchedAt(classId) < maxAge) return;

  refreshing = classId;
  if (loud) { state.loadingClass = classId; emit(); }
  const read = startRead();
  try {
    const data = await api.call('getClass', { classId }, { quiet: !loud });
    if (state.classId !== classId) return;

    const next = fromSheet(data, classId, read);
    if (!next) return;
    const changed = JSON.stringify(next) !== JSON.stringify(state.cls);
    state.cls = next;
    state.stale = false;
    api.cache.set('class.' + classId, state.cls);
    // ไม่เปลี่ยนก็ไม่ต้องวาดใหม่ (กันเคอร์เซอร์เด้งหน้ากรอก) — ยกเว้นหน้าอ่านสรุปที่โชว์เวลาอัปเดต
    if (changed || loud || READ_VIEWS.includes(state.view)) emitBg();
    if (loud) toast(changed ? 'อัปเดตเป็นข้อมูลล่าสุดจากชีตแล้ว' : 'ข้อมูลตรงกับชีตแล้ว', 'ok');
  } catch (e) {
    if (loud && !(e instanceof api.OfflineError)) toast(e.message, 'err');
  } finally {
    if (refreshing === classId) refreshing = '';
    if (loud && state.loadingClass === classId) { state.loadingClass = ''; emitBg(); }
  }
}

/** จดสถานะการเขียนไว้ก่อนยิงคำสั่งอ่าน — ตอนคำตอบกลับมาจะได้รู้ว่ามีอะไรแซงไปบ้าง */
function startRead() {
  return { acked: api.queue.ackMark, direct: directWrites, config: configSaves, t0: Date.now() };
}

/**
 * แปลงคำตอบของคำสั่งอ่านเป็นข้อมูลห้องที่พร้อมวางลงจอ · ทุกทางที่อ่านจากชีตต้องผ่านตรงนี้
 *
 * คืน null = ของที่อ่านมาใช้ไม่ได้แล้ว ให้เก็บของบนจอไว้
 * (ครูแก้รายชื่อ/ข้อมูลห้องระหว่างรอ — ของบนจอคือคำตอบจากชีตที่ใหม่กว่า)
 * ถ้าบนจอยังไม่มีอะไรเลยก็ใช้ของที่อ่านมา ดีกว่าปล่อยจอว่าง
 */
function fromSheet(data, classId, read) {
  if (read.direct !== directWrites && state.cls && state.classId === classId) {
    fetched[classId] = 0;
    return null;
  }
  const cls = withPending(normalizeClass(data), classId, read.acked);
  // มีงานแซงไประหว่างรออ่าน = ของที่ได้มาเก่ากว่าชีต ให้รอบหน้าดึงใหม่
  const raced = api.queue.ackedSince(read.acked).some(j => j.payload && j.payload.classId === classId);
  fetched[classId] = raced ? 0 : read.t0;
  return cls;
}

/**
 * ทับค่าที่ยังค้างคิวลงบนข้อมูลที่เพิ่งดึงมาจากชีต
 *
 * ฝั่งชีตไม่จับ lock ตอนอ่านแล้ว (ดู 04_Api.gs) คำสั่งอ่านจึงแซงคำสั่งเขียน
 * ที่ยังส่งไม่ถึงได้ ถ้าเอาของที่อ่านมาทับตรง ๆ ช่องที่ครูเพิ่งกดจะหายไปจากจอ
 * ทั้งที่ยังอยู่ในคิวและกำลังจะถูกเขียนจริง — ครูจะกดซ้ำเพราะนึกว่าไม่ติด
 *
 * ใช้กับโครงสร้างด้วย (เพิ่ม/แก้รายการ) ไม่ใช่แค่ค่าในช่อง
 * ไม่งั้นรายการที่เพิ่งเพิ่ม หรือเกณฑ์ผ่าน/คะแนนเต็มที่เพิ่งแก้ จะหายจากจอกลางคัน
 * แล้วโผล่กลับมาเองตอนคิวส่งสำเร็จ — ครูจะนึกว่าตั้งเกณฑ์ผ่านไม่ได้
 *
 * ackedSince = เลขรอบตอนคำสั่งอ่านออกไป — งานที่ชีตยืนยันหลังจากนั้นออกจากคิวแล้ว
 * แต่คำสั่งอ่านอาจเห็นของก่อนงานนั้นถึงชีต ต้องทับด้วย ไม่งั้นครูลงข้อมูลไว ๆ
 * ระหว่างโหลด พอโหลดเสร็จค่าที่ลงจะหาย ทั้งที่ในชีตมีอยู่แล้ว
 * ทับซ้ำได้ไม่มีผลเสีย เพราะงานแต่ละแบบให้ผลเดิมเมื่อทำซ้ำ
 */
function withPending(cls, classId, ackedSince = api.queue.ackMark) {
  if (!cls) return cls;

  let touchedColumns = false;
  for (const job of [...api.queue.ackedSince(ackedSince), ...api.queue.all()]) {
    const p = job.payload || {};
    if (p.classId !== classId) continue;

    if (job.action === 'setCells') {
      for (const c of p.cells || []) {
        if (!cls.values[c.key]) cls.values[c.key] = {};
        if (c.value === '' || c.value === null || c.value === undefined) delete cls.values[c.key][c.sid];
        else cls.values[c.key][c.sid] = c.value;
      }
      continue;
    }

    if (job.action === 'addColumn' || job.action === 'updateColumn') {
      /* งานเก่าในคิวอาจมาจากแอปคนละเวอร์ชันแล้วรูปร่างไม่ครบ
       * ตรงนี้ทำงานทุกครั้งที่เปิดห้อง ถ้าปล่อยให้โยน ห้องนั้นจะเปิดไม่ขึ้นถาวร
       * (คิวอยู่ใน localStorage — ล้มแล้วล้มเลยจนกว่าครูจะล้างข้อมูลเว็บเอง) */
      let spec = null;
      try { if (job.action === 'addColumn') spec = makeColumnSpec(p); }
      catch { continue; }
      const key = spec ? spec.key : p.key;
      if (!key) continue;
      const hit = cls.columns.find(c => c.key === key);
      if (hit) Object.assign(hit, columnPatchOf(p));
      else if (spec) { const { payload, ...col } = spec; cls.columns.push(col); }
      cls.values[key] = cls.values[key] || {};
      touchedColumns = true;
      continue;
    }

    if (job.action === 'deleteColumn') {
      cls.columns = cls.columns.filter(c => c.key !== p.key);
      delete cls.values[p.key];
      touchedColumns = true;
    }
  }

  if (touchedColumns) cls.columns = sortColumns(cls.columns.filter(c => c && c.key));
  return cls;
}

/**
 * ส่วนที่คำสั่งค้างคิวสั่งเปลี่ยนจริง — เอาเฉพาะคีย์ที่ส่งมา
 * ฝั่งชีตเก็บ pass เป็น '' เมื่อไม่ตั้งเกณฑ์ แต่ในเครื่องเก็บ null ให้เหมือนตอนอ่านกลับมา
 */
function columnPatchOf(p) {
  const patch = {};
  for (const k of ['label', 'max', 'desc']) if (p[k] !== undefined) patch[k] = p[k];
  if (p.pass !== undefined) patch.pass = (p.pass === '' || p.pass === null) ? null : Number(p.pass);
  return patch;
}

function persistClass() {
  if (state.cls) api.cache.set('class.' + state.classId, state.cls);
}

// ── สร้าง/แก้ไขโครงสร้าง (ต้องออนไลน์) ─────────────────────

/**
 * เอาผลของคำสั่ง bootstrap ไปใส่ state (ใช้ร่วมกันหลายที่)
 */
function applyBootstrap(d) {
  if (!d) return;
  state.config = d.config || {};
  // ได้ของไม่ครบรูป → เก็บรายชื่อห้องเดิมไว้ ดีกว่าล้างทิ้งจนหน้าแรกว่างเปล่า
  if (Array.isArray(d.classes)) { state.classes = d.classes; state.classesKnown = true; state.classesError = ''; }
  state.user = api.serverInfo.user || null;
  state.stale = false;
  api.cache.set('bootstrap', d);
}

/**
 * ยิงหลายคำสั่งในรอบเดียว แล้วคืนผลเป็นอาเรย์
 *
 * Apps Script ตอบรอบละ 1-3 วินาที การยิงเรียงกันจึงคูณเวลารอตรง ๆ
 * ของเดิม "แก้ไขข้อมูลห้อง" ยิง 3 รอบต่อกัน (updateClassMeta → bootstrap
 * → getClass) ครูต้องรอ 3-9 วินาทีกว่าจะได้หน้าจอกลับมา
 * ฝั่งชีตรันคำสั่งใน batch เรียงตามลำดับให้อยู่แล้ว รวมได้เลย
 *
 * @param ops [{ action, payload }]
 * @param failMsg ข้อความเมื่อคำสั่งแรก (คำสั่งหลัก) ไม่ผ่าน
 */
async function batchCall(ops, failMsg) {
  const res = await api.call('batch', { ops });
  const list = res.results || [];
  const main = list[0];
  if (!main || !main.ok) throw new api.ApiError((main && main.error) || failMsg);
  directWrites++;
  return list;
}

export async function createClass(meta, students) {
  const [made, boot] = await batchCall([
    { action: 'createClass', payload: { meta, students } },
    { action: 'bootstrap',   payload: {} }
  ], 'สร้างห้องเรียนไม่สำเร็จ');

  if (boot && boot.ok) applyBootstrap(boot.data);
  state.cls = normalizeClass(made.data);
  state.classId = state.cls.meta.classId;
  api.lastClass.set(state.classId);
  persistClass(); emit();
  return made.data;
}

export async function updateClassMeta(meta) {
  const mark = api.queue.ackMark;
  const [, boot, got] = await batchCall([
    { action: 'updateClassMeta', payload: { classId: state.classId, meta } },
    { action: 'bootstrap',       payload: {} },
    { action: 'getClass',        payload: { classId: state.classId } }
  ], 'บันทึกข้อมูลห้องไม่สำเร็จ');

  if (boot && boot.ok) applyBootstrap(boot.data);
  if (got && got.ok && got.data) {
    state.cls = withPending(normalizeClass(got.data), state.classId, mark);
    state.stale = false;
    persistClass();
  }
  emit();
}

export async function deleteClass(classId) {
  const [, boot] = await batchCall([
    { action: 'deleteClass', payload: { classId } },
    { action: 'bootstrap',   payload: {} }
  ], 'ลบห้องเรียนไม่สำเร็จ');

  api.cache.del('class.' + classId);
  if (state.classId === classId) { state.classId = ''; state.cls = null; }
  if (boot && boot.ok) applyBootstrap(boot.data);
  emit();
}

/**
 * ขึ้นภาคเรียนใหม่ (ดู apps-script/09_NewTerm.gs)
 *
 * ต้องส่งของค้างคิวขึ้นชีตให้หมดก่อน — ไม่งั้นคะแนนที่ยังไม่ถึงชีตจะไม่อยู่ในไฟล์สำรอง
 * แล้วพอส่งตามไปทีหลังก็ไปลงห้องที่ล้างแล้ว (หรือหายไปกับห้องที่ลบ)
 *
 * @param plan { year, term, reset: [classId], drop: [classId], config: {...} }
 */
export async function startNewTerm(plan) {
  await sync();
  if (api.queue.size) {
    throw new api.ApiError(`ยังมีข้อมูล ${api.queue.size} รายการที่ยังไม่ถึงชีต — ต่อเน็ตแล้วรอให้ส่งครบก่อน`);
  }

  // ห้องที่ล้าง/ลบแล้ว สำเนาในเครื่องคือของเทอมเก่า — ทิ้งให้หมด เปิดครั้งหน้าจะดึงของใหม่
  // ทำทั้งตอนสำเร็จและตอนพัง: พังกลางทางแปลว่าบางห้องในชีตเปลี่ยนไปแล้ว
  const dropCache = () => {
    for (const id of [...plan.reset, ...plan.drop]) { api.cache.del('class.' + id); fetched[id] = 0; }
  };

  let done, boot;
  try {
    [done, boot] = await batchCall([
      { action: 'newTerm',   payload: plan },
      { action: 'bootstrap', payload: {} }
    ], 'ขึ้นภาคเรียนใหม่ไม่สำเร็จ');
  } catch (e) {
    // ดึงรายชื่อห้อง/ค่าตั้งค่าล่าสุดมาแสดง ครูจะได้เห็นว่าตอนนี้ชีตเป็นยังไงก่อนกดใหม่
    dropCache();
    await bootAll().catch(() => {});
    throw e;
  }

  dropCache();
  if (boot && boot.ok) applyBootstrap(boot.data);

  const cur = state.classId;
  const next = state.classes.some(c => c.classId === cur) ? cur : state.classes[0]?.classId;
  await loadClass(next || '', { force: true });
  return done.data;
}

export async function setStudents(students) {
  const mark = api.queue.ackMark;
  const [set, boot] = await batchCall([
    { action: 'setStudents', payload: { classId: state.classId, students } },
    { action: 'bootstrap',   payload: {} }
  ], 'บันทึกรายชื่อนักเรียนไม่สำเร็จ');

  state.cls = withPending(normalizeClass(set.data), state.classId, mark); persistClass();
  if (boot && boot.ok) applyBootstrap(boot.data);
  emit();
}

// ── คอลัมน์ (คาบเรียน / ชิ้นงาน / ข้อสอบ) ───────────────────

const uid = (p) => p + Math.random().toString(36).slice(2, 10);

/**
 * สร้างรหัสคอลัมน์ฝั่งเบราว์เซอร์ให้ตรงกับที่ Apps Script จะสร้าง
 * ทำให้เพิ่มคอลัมน์ตอนออฟไลน์แล้วซิงค์ทีหลังได้โดยไม่ซ้ำ
 */
function makeColumnSpec(p) {
  const kind = String(p.kind).toUpperCase();
  let half = Number(p.half) || 1;
  if (kind === 'MID') half = 1;
  if (kind === 'FIN') half = 2;

  if (kind === 'ATT') {
    const d = String(p.date).replace(/-/g, '');
    const period = Number(p.period) || 1;
    const id = `${d}-${period}`;
    const [, mm, dd] = String(p.date).split('-');
    return {
      key: `ATT|${half}|${id}`, kind, half, id, max: null, pass: null,
      label: `${dd}/${mm}\nคาบ ${period}`, date: p.date, period,
      payload: { kind, half, date: p.date, period }
    };
  }

  const id = p.id || uid(kind[0].toLowerCase());
  const max = Number(p.max) || 0;
  const desc = String(p.desc || '');
  // '' = ไม่ตั้งเกณฑ์ผ่าน — เก็บในเครื่องเป็น null ให้ตรงกับรูปที่ชีตคืนกลับมา
  const pass = (p.pass === undefined || p.pass === null || p.pass === '') ? null : Number(p.pass);
  return {
    key: `${kind}|${half}|${id}`, kind, half, id, max, label: p.label, desc, pass,
    payload: { kind, half, id, label: p.label, max, desc, pass: pass === null ? '' : pass }
  };
}

/**
 * เพิ่มคอลัมน์ (ใช้ได้ทั้งออนไลน์และออฟไลน์)
 * @returns { key, created }
 */
export function ensureColumn(p, { quiet = false } = {}) {
  const spec = makeColumnSpec(p);
  if (!state.cls) throw new Error('ยังไม่ได้เลือกห้องเรียน');

  if (state.cls.columns.some(c => c.key === spec.key)) return { key: spec.key, created: false };

  const { payload, ...col } = spec;
  state.cls.columns = sortColumns([...state.cls.columns, col]);
  state.cls.values[spec.key] = state.cls.values[spec.key] || {};
  persistClass();
  api.queue.push('addColumn', { classId: state.classId, ...payload });
  scheduleSync();
  if (!quiet) emit();
  return { key: spec.key, created: true };
}

/**
 * เพิ่มชิ้นงานเดียวกันลงห้องที่เลือกอยู่ + ห้องอื่นอีกหลายห้องในครั้งเดียว
 *
 * ครูที่สอนวิชาเดียวกันหลายห้อง (คณิต ม.1/1–1/5) เดิมต้องสร้าง "ใบงานที่ 3"
 * ซ้ำทีละห้อง เปิดห้อง → กดเพิ่ม → พิมพ์ชื่อ/คะแนนเต็ม วนไปทุกห้อง
 *
 * ทุกห้องได้รหัสชิ้นงานเดียวกัน · งานเข้าคิวเดียวกับการเพิ่มปกติ (ออฟไลน์ได้)
 * และถูกส่งขึ้นชีตพร้อมกันในรอบซิงค์เดียว
 * ห้องที่มีสำเนาในเครื่องอยู่แล้วเห็นชิ้นงานใหม่ทันทีตอนสลับไป
 * ห้องที่ยังไม่เคยเปิดได้จาก withPending ตอนโหลด
 *
 * @returns key ของชิ้นงานในห้องที่เปิดอยู่
 */
export function addColumnToMany(p, otherClassIds = []) {
  const spec = makeColumnSpec({ ...p, id: p.id || uid(String(p.kind)[0].toLowerCase()) });
  const { key } = ensureColumn({ ...p, id: spec.id }, { quiet: true });
  const { payload, ...col } = spec;

  for (const id of otherClassIds) {
    if (!id || id === state.classId) continue;
    api.queue.push('addColumn', { classId: id, ...payload });
    const cached = api.cache.get('class.' + id);
    if (cached && Array.isArray(cached.columns) && !cached.columns.some(c => c.key === key)) {
      cached.columns = sortColumns([...cached.columns, { ...col }]);
      cached.values = cached.values || {};
      cached.values[key] = cached.values[key] || {};
      api.cache.set('class.' + id, cached);
    }
  }
  scheduleSync();
  return key;
}

export async function updateColumn(key, patch) {
  const col = state.cls.columns.find(c => c.key === key);
  // ฝั่งชีตรับ '' = ล้างเกณฑ์ทิ้ง แต่ในเครื่องเก็บเป็น null ให้เหมือนตอนอ่านกลับมา
  const local = ('pass' in patch) ? { ...patch, pass: patch.pass === '' ? null : Number(patch.pass) } : patch;
  if (col) { Object.assign(col, local); persistClass(); emit(); }
  api.queue.push('updateColumn', { classId: state.classId, key, ...patch });
  await sync();
}

export async function deleteColumn(key) {
  state.cls.columns = state.cls.columns.filter(c => c.key !== key);
  delete state.cls.values[key];
  persistClass(); emit();
  api.queue.push('deleteColumn', { classId: state.classId, key });
  await sync();
}

// ── เขียนค่า (optimistic เสมอ) ──────────────────────────────

/**
 * ประวัติแก้ไข (เลิกทำ) — เก็บเฉพาะรอบเปิดแอปนี้ ปิดหน้าแล้วหาย
 *
 * จุดเสี่ยงพลาดสุดคือปุ่ม "แก้ทีเดียวทั้งคอลัมน์/ทั้งวัน" (✓ ทุกคนมา,
 * ตั้งเต็มทั้งห้อง, ล้างคะแนน, วางจาก Excel) เพราะย้อนกลับด้วยมือไม่ไหว
 * ช่องเดียวก็บันทึก — ใช้กับ Ctrl+Z และปุ่มเลิกทำตอนแตะซ้ำแล้วล้างค่า (ดู app.js/attendance.js)
 */
const HISTORY_MAX = 20;
const editLog = [];   // [{ classId, cells: [{ key, sid, prev }] }] — ประวัติการแก้ สำหรับปุ่ม "เลิกทำ"

/**
 * cells: [{ key, sid, value }]
 * quiet = true → ไม่วาดหน้าใหม่ (ให้ view อัปเดต DOM เองเพื่อความลื่น)
 */
export function setCells(cells, { quiet = false, record = true } = {}) {
  if (!cells.length || !state.cls) return;

  if (record) editLog.push({
    classId: state.classId,
    cells: cells.map(c => ({ key: c.key, sid: c.sid, prev: (state.cls.values[c.key] || {})[c.sid] ?? '' }))
  });
  if (editLog.length > HISTORY_MAX) editLog.shift();

  for (const c of cells) {
    if (!state.cls.values[c.key]) state.cls.values[c.key] = {};
    if (c.value === '' || c.value === null || c.value === undefined) delete state.cls.values[c.key][c.sid];
    else state.cls.values[c.key][c.sid] = c.value;
  }
  persistClass();
  api.queue.push('setCells', { classId: state.classId, cells });
  scheduleSync();
  if (!quiet) emit();
}

/**
 * ย้อนการแก้ไขครั้งล่าสุดของห้องที่เปิดอยู่ (ค้นจากท้ายสุดของประวัติ
 * เผื่อสลับห้องไปมาระหว่างที่ยังไม่ปิดแอป) — เรียกจากปุ่ม "เลิกทำ" ใน toast
 * @returns จำนวนช่องที่ย้อนกลับ · 0 = ไม่มีอะไรให้ย้อน
 */
export function undoLastEdit() {
  const i = editLog.map(e => e.classId).lastIndexOf(state.classId);
  if (i < 0) return 0;
  const h = editLog.splice(i, 1)[0];
  // record: false — ไม่งั้นการเลิกทำกลายเป็นการแก้ครั้งล่าสุด กด Ctrl+Z ซ้ำจะสลับไปมาแทนที่จะถอยต่อ
  setCells(h.cells.map(c => ({ key: c.key, sid: c.sid, value: c.prev })), { record: false });
  return h.cells.length;
}

export function getCell(key, sid) {
  return (state.cls?.values?.[key] || {})[sid] ?? '';
}

// ── ซิงค์ ───────────────────────────────────────────────────

let syncTimer = null;
/** ส่งขึ้นชีตเร็วขึ้น — คำสั่งของห้องเดียวกันถูกรวมเป็นก้อนเดียวอยู่แล้ว จึงไม่เปลืองรอบ */
function scheduleSync(ms = 600) {
  syncChanged();   // ป้าย "กำลังบันทึก…" ขึ้นทันทีที่กด ไม่ต้องรอรอบส่ง 600ms
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), ms);
}

/**
 * สถานะซิงค์เปลี่ยนบ่อยมาก ถ้าสั่ง emit() จะวาดทั้งหน้าใหม่
 * ครูที่กำลังพิมพ์คะแนนอยู่จะโดนเคอร์เซอร์เด้ง — จึงบอกเฉพาะแถบหัวให้ไปอัปเดตเอง
 */
function syncChanged() {
  try { window.dispatchEvent(new CustomEvent('ac:sync')); } catch (e) {}
}

let syncing = false;
let syncFails = 0;      // ส่งไม่ผ่านติดกันกี่รอบ (รวมกรณีออฟไลน์ที่ยังไม่ทันนับ tries)

export async function sync({ loud = false } = {}) {
  if (syncing || !api.conn.ready) return;
  if (!api.queue.size) { if (loud) toast('ข้อมูลตรงกันแล้ว', 'ok'); syncFails = 0; return; }
  syncing = true; syncChanged();
  try {
    const res = await api.flush();
    reportDropped(res.dropped);
    if (res.failed?.length) {
      syncFails++;
      // ของที่ส่งไม่ผ่านยังอยู่ในคิว จะลองใหม่ให้เอง — บอกให้ครูรู้ว่ายังไม่หาย
      toast(`ยังส่งไม่ได้ ${res.failed.length} รายการ (เก็บไว้ให้แล้ว จะลองใหม่): ${res.failed[0].error}`, 'err', 5000);
    } else {
      syncFails = 0;
      if (res.sent) lastSaved = Date.now();
      if (loud) toast(`ซิงค์แล้ว ${res.sent} รายการ`, 'ok');
    }
  } catch (e) {
    syncFails++;
    if (loud) toast(e instanceof api.OfflineError ? 'ยังออฟไลน์ — เก็บไว้ก่อน' : e.message, 'err');
  } finally {
    syncing = false; syncChanged();
    // ของที่เพิ่งกดระหว่างกำลังส่งอยู่ ต้องไม่ค้างคิวรอจนกว่าจะกดครั้งถัดไป
    if (api.queue.size) scheduleSync(retryDelay());
  }
}

/**
 * รอนานขึ้นเรื่อย ๆ เมื่อส่งไม่ผ่านซ้ำ ๆ
 * ถ้าลองใหม่ทุก 400 มิลลิวินาทีตลอด ตอนออฟไลน์หรือชีตมีปัญหา
 * แอปจะวนยิงไม่หยุด กินแบตและโดน Apps Script ปฏิเสธเพราะเรียกถี่เกิน
 */
function retryDelay() {
  const n = Math.max(api.queue.maxTries(), syncFails);
  if (!n) return 400;                              // ยังไม่เคยพลาด — ส่งของใหม่ให้ไว
  return Math.min(60_000, 2000 * 2 ** (n - 1));    // 2s → 4s → 8s … สูงสุด 1 นาที
}

export const isSyncing = () => syncing;

/** ส่งขึ้นชีตสำเร็จครบล่าสุดเมื่อไหร่ (ms) · 0 = ยังไม่เคยในรอบนี้ — ใช้โชว์ป้าย "บันทึกแล้ว" */
let lastSaved = 0;
export const savedAt = () => lastSaved;

/**
 * ชีตรับคำสั่งแต่เขียนไม่ครบทุกช่อง — รายการ/นักเรียนที่ช่องนั้นอ้างถึงไม่มีในแท็บแล้ว
 * (ลบคอลัมน์หรือแก้รายชื่อจากอีกเครื่อง · เพิ่มรายการไม่สำเร็จแต่คะแนนตามไปก่อน)
 *
 * เดิมเงียบ: บนจอยังเห็นค่าครบ แต่ในชีตไม่มี พอเปิดอีกเครื่อง/ดูบล็อกสรุปก็ไม่ตรงกัน
 * ตอนนี้บอกครู แล้วดึงของจริงจากชีตมาแทนที่ให้จอตรงกับชีต
 */
function reportDropped(dropped) {
  if (!dropped || !dropped.length) return;
  const n = dropped.reduce((a, d) => a + d.n, 0);
  toast(`มี ${n} ช่องที่บันทึกลงชีตไม่ได้ (รายการหรือนักเรียนนั้นไม่มีในชีตแล้ว) — ดึงข้อมูลจริงจากชีตมาแสดงแทน`, 'err', 6000);
  for (const d of dropped) {
    fetched[d.classId] = 0;
    if (d.classId !== state.classId) api.cache.del('class.' + d.classId);   // เปิดครั้งหน้าจะได้ของใหม่
  }
  if (dropped.some(d => d.classId === state.classId)) setTimeout(() => refreshClass({ force: true }), 0);
}

/** คำนวณคะแนนสรุปแล้วเขียนลงชีต */
export async function recalcOnServer() {
  await sync();
  const res = await api.call('recalc', { classId: state.classId });
  return res.rows;
}

let configChain = Promise.resolve();

/**
 * @param quiet true = บันทึกแล้วไม่วาดหน้าใหม่
 *   ใช้ตอนที่ครูยังอยู่ในช่องกรอก การวาดใหม่จะทำลาย element ที่โฟกัสอยู่
 *   ซึ่งกับ <input type="date"> แปลว่าปฏิทินที่เปิดค้างอยู่ถูกปิดทิ้งกลางคัน
 */
export function saveConfig(entries, { quiet = false } = {}) {
  /* ส่งทีละคำสั่ง — ชีตตอบค่าตั้งค่าทั้งก้อนกลับมา ถ้าแก้หลายช่องรัว ๆ แล้วคำตอบสลับลำดับกัน
   * ก้อนที่อ่านก่อนจะทับช่องที่เพิ่งบันทึก */
  const run = configChain.then(async () => {
    const cfg = await api.call('saveConfig', { entries });
    configSaves++;
    state.config = cfg;
    const boot = api.cache.get('bootstrap') || {};
    api.cache.set('bootstrap', { ...boot, config: cfg });
    if (!quiet) emitBg();
  });
  configChain = run.catch(() => {});
  return run;
}

// ซิงค์อัตโนมัติเมื่อกลับมาออนไลน์
api.net.onChange(() => { if (navigator.onLine) sync(); emitBg(); });

/* กลับมาที่แอปหลังพับไว้ → ส่งของค้างก่อน แล้วค่อยดึงห้องที่เปิดอยู่ใหม่ถ้าของบนจอเก่าแล้ว
 * ข้ามการดึงถ้าครูคาเคอร์เซอร์อยู่ในช่องกรอก — วาดใหม่ตอนนั้นแป้นพิมพ์จะหุบใส่ */
let hiddenAt = 0;
window.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  await sync();
  if (!hiddenAt || Date.now() - hiddenAt < REFRESH_AFTER) return;
  const el = document.activeElement;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
  refreshClass({ maxAge: REFRESH_AFTER });
});
