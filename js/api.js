/* AssignCheck V2 — ตัวเชื่อม Apps Script + คิวงานออฟไลน์ */

import { auth } from './auth.js';
import { store } from './storage.js';

const LS = {
  url:   'ac.url',
  key:   'ac.key',
  queue: 'ac.queue',
  cache: 'ac.cache.',
  lastClass: 'ac.lastClass'
};

/* เก็บผ่าน store — ถ้าเบราว์เซอร์บล็อก localStorage มันจะสลับไปใช้หน่วยความจำให้เอง
 * สำคัญมากกับคิวงาน เพราะถ้าเขียนไม่ลงแล้วเงียบ คะแนนที่ครูกรอกจะไม่ถูกส่งขึ้นชีตเลย */
const lsGet = (k) => store.get(k);
const lsSet = (k, v) => store.set(k, v);
const lsDel = (k) => store.del(k);
const lsKeys = () => store.keys();

/** true = ข้อมูลถูกเก็บลงเครื่องจริง · false = อยู่แค่ในแท็บนี้ ปิดแล้วหาย */
export const storagePersistent = () => store.persistent;

/**
 * ลิงก์ตั้งต้นจาก config.js (ถ้ามี) — ใช้เมื่อเครื่องนี้ยังไม่เคยตั้งค่าเอง
 *
 * เครื่องใหม่จะได้ไม่ต้องไปคัดลอกลิงก์ Apps Script มาวางก่อนทุกครั้ง
 * เหลือแค่กดเข้าสู่ระบบด้วย Google อย่างเดียว
 *
 * ลิงก์นี้ไม่ใช่ความลับ ใครยิงก็ได้แต่จะถูกปฏิเสธถ้าไม่มีสิทธิ์ (ดูหัวไฟล์ js/auth.js)
 * ตัวที่กันคือ ID token กับรหัสลับ ซึ่งไม่ได้อยู่ในไฟล์นี้
 */
const defaultUrl = () => {
  try { return String(window.AC_API || '').trim(); } catch (e) { return ''; }
};

export const conn = {
  get url() { return lsGet(LS.url) || defaultUrl(); },
  get key() { return lsGet(LS.key) || ''; },
  /** พร้อมใช้เมื่อมี URL และมีวิธียืนยันตัวตนอย่างน้อย 1 อย่าง */
  get ready() { return !!(this.url && (this.key || auth.signedIn)); },
  get method() { return auth.signedIn ? 'google' : (this.key ? 'key' : 'none'); },
  save(url, key) {
    lsSet(LS.url, String(url || '').trim());
    if (key !== undefined) lsSet(LS.key, String(key || '').trim());
  },
  clear() {
    lsDel(LS.url);
    lsDel(LS.key);
    auth.signOut();
  },

  /** ถามข้อมูลสาธารณะจากปลายทาง (ไม่ต้องยืนยันตัวตน) เพื่อรู้ Client ID */
  async probe(url) {
    const u = String(url).trim();
    const res = await fetch(u + (u.includes('?') ? '&' : '?') + 'api=1', { method: 'GET', redirect: 'follow' });
    const text = await res.text();
    try { return JSON.parse(text); }
    catch { throw new ApiError('URL ไม่ถูกต้อง หรือ Deploy ยังไม่ได้ตั้ง "Who has access: Anyone"'); }
  },

  /** ลิงก์ย้ายเครื่อง — เปิดบนเครื่องใหม่แล้วเชื่อมต่อให้อัตโนมัติ */
  transferLink() {
    const payload = btoa(unescape(encodeURIComponent(JSON.stringify({
      u: this.url, k: this.key, c: auth.clientId
    }))));
    return location.origin + location.pathname + '#c=' + payload;
  },

  /** อ่านลิงก์ย้ายเครื่องจาก URL (เรียกตอนเปิดแอป) */
  applyTransferFromHash() {
    const m = location.hash.match(/#c=([A-Za-z0-9+/=]+)/);
    if (!m) return false;
    try {
      const d = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
      if (!d.u) return false;
      this.save(d.u, d.k || '');
      if (d.c) auth.clientId = d.c;
      history.replaceState(null, '', location.pathname);
      return true;
    } catch { return false; }
  }
};

// ── แคช (เก็บสำเนาไว้ใช้ตอนออฟไลน์) ────────────────────────
export const cache = {
  get(name) {
    try { return JSON.parse(lsGet(LS.cache + name)); }
    catch { return null; }
  },
  set(name, value) {
    if (!lsSet(LS.cache + name, JSON.stringify(value))) console.warn('เก็บแคชไม่ได้');
  },
  del(name) { lsDel(LS.cache + name); },
  clearAll() {
    lsKeys().filter(k => k.startsWith(LS.cache)).forEach(lsDel);
  }
};

export const lastClass = {
  get() { return lsGet(LS.lastClass) || ''; },
  set(id) { lsSet(LS.lastClass, id || ''); }
};

// ── เรียก API ───────────────────────────────────────────────
export class ApiError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}
export class OfflineError extends Error {}

/**
 * ยิงคำสั่งไปที่ Apps Script
 * ใช้ Content-Type: text/plain เพื่อเลี่ยง CORS preflight
 */
/** ส่งคำขอออกไป คืนค่าเป็นข้อความดิบ */
function post(body) {
  return fetch(conn.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    redirect: 'follow'
  }).then(r => r.text(), () => { throw new OfflineError('เชื่อมต่อไม่ได้'); });
}

/**
 * มีคำขอค้างอยู่กี่รายการ — ใช้โชว์แถบกำลังโหลด
 *
 * Apps Script ตอบ 1-3 วินาที ถ้าไม่มีอะไรขยับบนจอเลยระหว่างนั้น
 * ผู้ใช้จะรู้สึกว่าแอปค้าง ไม่ใช่แค่ช้า (ของเดิมมี state.busy แต่ไม่มีใครอ่าน)
 */
let inflight = 0;
export const isBusy = () => inflight > 0;
function setBusy(delta) {
  inflight = Math.max(0, inflight + delta);
  try { window.dispatchEvent(new CustomEvent('ac:busy')); } catch (e) {}
}

/**
 * @param opts.quiet true = งานเบื้องหลังที่ครูไม่ได้สั่ง (เช่นโหลดห้องอื่นเผื่อไว้)
 *                   อย่าให้ขึ้นแถบ "กำลังโหลด" ไม่งั้นแอปจะดูเหมือนทำงานค้าง
 *                   อยู่หลายวินาทีทั้งที่หน้าจอพร้อมใช้แล้ว
 */
export async function call(action, payload = {}, { quiet = false } = {}) {
  if (!conn.ready) throw new ApiError('ยังไม่ได้เชื่อมต่อกับ Google Sheet', 'NOCONN');

  // ส่งข้อมูลยืนยันตัวตนไปทุกแบบที่มี ฝั่งเซิร์ฟเวอร์รับอันไหนก็ได้ที่ผ่าน
  // (บัตรผ่านจากชีต → ID token ของ Google → รหัสลับ)
  if (!quiet) setBusy(1);
  let text;
  try { text = await post({ key: conn.key, session: auth.session, idToken: auth.token, action, payload }); }
  finally { if (!quiet) setBusy(-1); }

  let body;
  try { body = JSON.parse(text); }
  catch {
    throw new ApiError(
      text.includes('<!DOCTYPE') || text.includes('Google Drive')
        ? 'URL ไม่ถูกต้อง หรือ Deploy ยังไม่ได้ตั้ง "Who has access: Anyone"'
        : 'ตอบกลับผิดรูปแบบ'
    );
  }
  // จำเวอร์ชันของโค้ดฝั่งชีตไว้ เพื่อเตือนเมื่อยังไม่ได้ Deploy ตัวใหม่
  serverInfo.version = body.version || '';
  serverInfo.seen = true;
  if (body.user) serverInfo.user = body.user;
  if (body.session) auth.saveSession(body.session);   // ชีตออกบัตรผ่าน/ต่ออายุให้ (ชีตรุ่นก่อน 2.14.0 ไม่ส่งมา)

  if (!body.ok) {
    /* ชีตไม่รับบัตรผ่าน/token ที่ส่งไป → ทิ้งเลย ไม่งั้น conn.ready ยังเป็น true ตลอด
     * แอปจะยิงของที่ใช้ไม่ได้ซ้ำไปเรื่อย ๆ และไม่มีวันพาครูไปหน้าเข้าสู่ระบบ
     * (บัตรที่ถูกยกเลิกเพราะครูสร้างรหัสลับใหม่ ในเครื่องยังดูไม่หมดอายุไปอีกเป็นเดือน) */
    if (body.code === 'AUTH') auth.expire();
    throw new ApiError(body.error || 'เกิดข้อผิดพลาด', body.code);
  }
  return body.data;
}

/** ข้อมูลของปลายทางที่รู้จากคำตอบล่าสุด */
export const serverInfo = { version: '', seen: false, user: null };

// ── คิวงานออฟไลน์ ──────────────────────────────────────────
export const queue = {
  all() {
    try { return JSON.parse(lsGet(LS.queue)) || []; }
    catch { return []; }
  },
  set(list) { lsSet(LS.queue, JSON.stringify(list)); },
  get size() { return this.all().length; },

  /**
   * ต่อคิว — รวมคำสั่ง setCells ของห้องเดียวกันเข้าด้วยกันเพื่อลดจำนวน request
   *
   * ห้ามรวมเข้ากับก้อนที่กำลังส่งอยู่ (sending)
   * ก้อนนั้นถูกถ่ายสำเนาไปทำ request แล้ว แก้ทีหลังไม่มีผลกับสิ่งที่ส่งออกไป
   * แต่ตอนส่งเสร็จมันจะถูกลบทั้งก้อน — สิ่งที่เพิ่งกดจะหายเงียบ ๆ
   * (Apps Script ตอบ 1–3 วินาที ช่วงนี้ครูกดต่อได้อีกหลายครั้ง)
   */
  push(action, payload) {
    const list = this.all();
    if (action === 'setCells') {
      const last = list[list.length - 1];
      if (last && !last.sending && last.action === 'setCells' && last.payload.classId === payload.classId) {
        const map = new Map(last.payload.cells.map(c => [c.key + '\0' + c.sid, c]));
        for (const c of payload.cells) map.set(c.key + '\0' + c.sid, c);
        last.payload.cells = [...map.values()];
        this.set(list);
        return;
      }
    }
    list.push({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), action, payload });
    this.set(list);
  },

  /** ปักธงว่ากำลังส่งอยู่ / ปลดธงเมื่อส่งไม่สำเร็จ */
  mark(ids, sending) {
    const set = new Set(ids);
    const list = this.all();
    for (const o of list) if (set.has(o.id)) { if (sending) o.sending = true; else delete o.sending; }
    this.set(list);
  },

  /** จำนวนครั้งที่งานในคิวถูกส่งแล้วไม่ผ่านมากที่สุด — ใช้ถ่างจังหวะลองใหม่ */
  maxTries() { return this.all().reduce((a, o) => Math.max(a, o.tries || 0), 0); },

  /** งานที่ลองส่งซ้ำหลายรอบแล้วยังไม่ผ่าน — เอาไปแสดงในหน้าตรวจสภาพ */
  stuck(min = 3) { return this.all().filter(o => (o.tries || 0) >= min); },

  clear() { this.set([]); },

  /** เลขรอบล่าสุดของงานที่ชีตยืนยันแล้ว — คำสั่งอ่านจำเลขนี้ไว้ตอนออกไป (ดู withPending ใน state.js) */
  get ackMark() { return ackSeq; },

  /** งานที่ชีตยืนยันหลังเลขนี้ เรียงตามลำดับที่เขียน */
  ackedSince(mark) { return acked.filter(a => a.seq > mark).map(a => a.job); }
};

/* งานที่เพิ่งออกจากคิว — ใช้กับคำสั่งอ่านที่ออกไปก่อนงานนั้นถึงชีต แล้วกลับมาทีหลัง
 * เก็บแค่พอครอบคำสั่งอ่านที่ยังค้างได้ (Apps Script ทำงานต่อคำสั่งได้ไม่เกิน 6 นาที) */
const ACK_KEEP = 6 * 60_000;
let acked = [];
let ackSeq = 0;

function remember(jobs) {
  const now = Date.now();
  acked = acked.filter(a => now - a.at < ACK_KEEP);
  for (const job of jobs) acked.push({ seq: ++ackSeq, at: now, job });
}

/** รหัสคอลัมน์ที่คำสั่ง addColumn จะสร้าง — ต้องตรงกับ makeColumnSpec ใน state.js */
function addedKey(p) {
  const kind = String(p.kind || '').toUpperCase();
  const half = kind === 'MID' ? 1 : kind === 'FIN' ? 2 : (Number(p.half) || 1);
  const id = kind === 'ATT' ? `${String(p.date).replace(/-/g, '')}-${Number(p.period) || 1}` : p.id;
  return `${kind}|${half}|${id}`;
}

let flushing = false;

/** ส่งงานค้างทั้งหมดเป็น batch เดียว */
export async function flush() {
  if (flushing) return { skipped: true };
  const ops = queue.all();
  if (!ops.length) return { sent: 0 };
  if (!conn.ready) return { sent: 0 };

  flushing = true;
  // ปักธงก่อนยิง เพื่อไม่ให้สิ่งที่กดระหว่างรอคำตอบถูกรวมเข้าก้อนนี้แล้วหายไปพร้อมกัน
  queue.mark(ops.map(o => o.id), true);
  try {
    const res = await call('batch', { ops: ops.map(o => ({ action: o.action, payload: o.payload })) });
    const results = res.results || [];

    // ลบออกจากคิวเฉพาะงานที่เซิร์ฟเวอร์ยืนยันว่าสำเร็จ
    // ของเดิมลบทั้งก้อนรวมงานที่ล้มเหลวด้วย — คะแนนช่องนั้นหายถาวรทั้งที่ยังไม่ได้ลงชีต
    // (พลาดรอบเดียวเพราะชีตติดล็อกชั่วคราว ก็เสียข้อมูลแล้ว)
    const okIds = new Set();
    const failed = [];
    const dropped = [];   // [{ classId, n }] ช่องที่ชีตรับคำสั่งแต่หาที่เขียนไม่เจอ
    const retry = [];     // ของที่ต้องส่งใหม่ เรียงตามลำดับเดิม
    /* คอลัมน์ที่สร้างไม่สำเร็จในก้อนนี้ — คะแนนที่ตามมาชีตตอบ ok แต่เขียน 0 ช่อง
     * เดิมถือว่าส่งแล้วจึงทิ้งจากคิว พอสร้างคอลัมน์ได้ในรอบถัดไปก็เหลือแต่งานเปล่า ๆ */
    const noColumn = new Set();
    ops.forEach((o, i) => {
      const r = results[i];
      if (r && r.ok) {
        okIds.add(o.id);
        // setCells ตอบจำนวนช่องที่เขียนลงจริง — น้อยกว่าที่ส่งไป = มีช่องตกหล่นเงียบ ๆ
        // (ช่องที่ซ้ำกันถูกรวมไว้ตั้งแต่ตอนต่อคิวแล้ว จำนวนจึงเทียบกันตรง ๆ ได้)
        const w = r.data && r.data.written;
        const cells = (o.payload && o.payload.cells) || [];
        if (o.action === 'setCells' && typeof w === 'number' && w < cells.length) {
          const wait = cells.filter(c => noColumn.has(o.payload.classId + '\0' + c.key));
          if (wait.length) {
            const { sending, ...rest } = o;
            retry.push({ ...rest, payload: { ...o.payload, cells: wait } });
          }
          const n = cells.length - w - wait.length;
          if (n > 0) dropped.push({ classId: o.payload.classId, n });
        }
        return;
      }
      const error = (r && r.error) || 'เซิร์ฟเวอร์ตอบกลับไม่ครบ';
      failed.push({ ...o, error });
      if (o.action === 'addColumn') noColumn.add(o.payload.classId + '\0' + addedKey(o.payload));
      // เก็บสาเหตุที่ชีตตอบมาติดไปด้วย — หน้าตรวจสภาพจะได้บอกได้ว่าติดตรงไหน
      const { sending, ...rest } = o;
      retry.push({ ...rest, tries: (o.tries || 0) + 1, lastError: error });
    });

    // งานที่ยังไม่ผ่าน (retry) ต้องกลับไปอยู่หน้าคิว เพื่อรักษาลำดับก่อน-หลังของการแก้ค่า
    const sentIds = new Set(ops.map(o => o.id));
    const fresh = queue.all().filter(o => !sentIds.has(o.id));   // ของที่เพิ่งกดระหว่างรอคำตอบ
    // ทำพร้อมกันในจังหวะเดียว ไม่มีช่วงที่งานหายจากคิวแล้วแต่ยังไม่ถูกจำ
    queue.set([...retry, ...fresh]);
    remember(ops.filter(o => okIds.has(o.id)));

    return { sent: okIds.size, failed, dropped };
  } catch (e) {
    queue.mark(ops.map(o => o.id), false);   // ส่งไม่สำเร็จ ให้กลับไปรวมกับของใหม่ได้ตามเดิม
    throw e;
  } finally {
    flushing = false;
  }
}

// ── สถานะออนไลน์ ───────────────────────────────────────────
const listeners = new Set();
export const net = {
  get online() { return navigator.onLine; },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit() { listeners.forEach(fn => fn()); }
};
window.addEventListener('online',  () => net.emit());
window.addEventListener('offline', () => net.emit());
