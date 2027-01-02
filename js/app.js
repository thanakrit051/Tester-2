/* AssignCheck V2 — จุดเริ่มต้นแอป: เปลือกหน้าจอ + เราเตอร์ */

import { h, mount, toast, closeTopModal, copyText } from './dom.js';
import * as api from './api.js';
import { state, subscribe, bootAll, sync, isSyncing, savedAt, go, pushView, routeNow, undoLastEdit, emit, emitBg } from './state.js';
import { auth, restoreSession } from './auth.js';
import { icon } from './icons.js';
import { applyTheme, watchSystemTheme } from './theme.js';
import { isWide as wide, classSelect } from './views/common.js';

import { viewSetup }      from './views/setup.js';
import { viewHome }       from './views/home.js';
import { viewAttendance } from './views/attendance.js';
import { viewWork }       from './views/work.js';
import { viewSummary }    from './views/summary.js';
import { viewReport }     from './views/report.js';
import { viewSettings }   from './views/settings.js';
import { viewHealth }     from './views/health.js';
import { APP_VERSION, NEEDS_SERVER, FEATURES, cmpVersion } from './version.js';

const NAV = [
  { id: 'home',    ic: 'home',  label: 'หน้าแรก',   view: viewHome },
  { id: 'att',     ic: 'clock', label: 'เช็คชื่อ',   view: viewAttendance, needClass: true },
  { id: 'work',    ic: 'tasks', label: 'งาน/คะแนน', view: viewWork,       needClass: true },
  { id: 'report',  ic: 'chart', label: 'รายงาน',    view: viewReport,     needClass: true },
  { id: 'summary', ic: 'table', label: 'สรุป SGS',  view: viewSummary,    needClass: true }
];

// หน้าที่ไม่ได้อยู่ในแถบเมนู เข้าจากที่อื่น
const EXTRA_VIEWS = { settings: viewSettings, health: viewHealth };

/**
 * เรื่องที่ต้องเตือนทันที ไม่ควรรอให้ผู้ใช้ไปหาเอง
 * (โค้ดในชีตเก่าคือสาเหตุอันดับ 1 ของอาการคะแนนเพี้ยน)
 */
function topAlert() {
  if (!api.conn.ready) return null;
  const sv = api.serverInfo.version;

  if (api.serverInfo.seen && cmpVersion(sv, NEEDS_SERVER) < 0) {
    /* บอกชื่อฟีเจอร์ที่พังจริงตามเวอร์ชันที่เจอ อย่าฝังชื่อฟีเจอร์เดียวไว้ตายตัว
     * ของเดิมเขียน "ส่งช้า" ไว้เสมอ พอเพิ่มฟีเจอร์ใหม่ที่ต้องใช้โค้ดชีตใหม่
     * ครูจะได้คำเตือนที่ไม่เกี่ยวกับสิ่งที่ตัวเองกำลังทำ แล้วกดปิดทิ้ง */
    const missing = FEATURES.filter(f => !f.guarded && cmpVersion(sv, f.since) < 0).map(f => f.name);
    return {
      level: 'err',
      text: `โค้ดในชีตเป็นเวอร์ชันเก่า${sv ? ` (v${sv})` : ''} — ` +
        (missing.length ? `${missing.join(' · ')} จะไม่ถูกบันทึกลงชีต` : 'บางอย่างจะไม่ถูกบันทึกลงชีต')
    };
  }
  const sum = ['w_work1','w_quiz1','w_att1','w_mid','w_work2','w_quiz2','w_att2','w_fin']
    .reduce((a, k) => a + (Number(state.config[k]) || 0), 0);
  if (state.config.w_work1 !== undefined && sum !== 100) {
    return { level: 'err', text: `น้ำหนักคะแนนรวม ${sum} ไม่เท่ากับ 100` };
  }
  if (state.classes.length && !String(state.config.mid_date || '').trim()) {
    return { level: 'warn', text: 'ยังไม่ได้ตั้งวันสอบกลางภาค · คะแนนอาจลงผิดช่วง' };
  }
  return null;
}

const app = document.getElementById('app');
const boot = document.getElementById('boot');

/**
 * เอาหน้าโหลดออกแล้วโชว์แอป
 *
 * เรียกทันทีที่วาดหน้าได้ครั้งแรก ไม่ใช่รอจนกว่าเน็ตจะตอบ
 * เดิมรอ bootAll() จบก่อนเสมอ ผลคือครูที่มีข้อมูลในเครื่องครบอยู่แล้ว
 * ยังต้องนั่งดูโลโก้หมุน 20 วินาทีตอนสัญญาณไม่ดี แล้วจบด้วยหน้า
 * "เปิดแอปไม่สำเร็จ" ทั้งที่กดใช้งานออฟไลน์ได้ตั้งนานแล้ว
 *
 * ผลพลอยได้: หน้าหมดเวลา 20 วินาทีด้านล่างจะขึ้นเฉพาะตอนที่ยังวาดอะไร
 * ไม่ได้จริง ๆ เท่านั้น ไม่ไปทับของที่ครูใช้งานอยู่
 */
function reveal() {
  const b = document.getElementById('boot');
  if (b) b.remove();
  if (app.hidden) app.hidden = false;
}

let bootDone = false;   // true = ยิงขอข้อมูลรอบแรกจบแล้ว (สำเร็จหรือล้มก็ตาม)

/**
 * มีของให้ดูจริงหรือยัง
 *
 * เปิดหน้าโล่งทันทีตอนที่ยังไม่มีทั้งแคชและคำตอบจากชีต
 * ครูจะเห็น "ยังไม่มีห้องเรียน · สร้างห้องเรียนแรก" ค้างอยู่ 1-3 วินาที
 * (Apps Script ตอบช้าขนาดนั้น) แล้วอาจกดสร้างห้องซ้ำทั้งที่มีอยู่แล้ว
 * — หน้าโหลดหมุน ๆ ยังดีกว่าคำตอบผิดที่ดูเหมือนคำตอบจริง
 */
function readyToShow() {
  if (bootDone) return true;                        // โหลดจบแล้ว ไม่ว่าผลจะเป็นยังไง
  if (!api.conn.ready) return true;                 // หน้าติดตั้ง — ไม่ต้องรอเน็ต
  return state.classes.length > 0 || !!state.cls;   // มีของจากแคชให้ดูแล้ว
}

/* ── รายงานปัญหา ───────────────────────────────────────────
 *
 * เดิมหน้าจอบอกครูว่า "ส่งข้อความนี้ให้คนดูแลระบบ" ซึ่งในทางปฏิบัติไม่มีใครส่ง
 * เพราะต้องพิมพ์เอง คนดูแลจึงไม่รู้เลยว่ามีอะไรพัง จนกว่าจะมีคนโทรมาบ่น
 *
 * ตรงนี้จึงรวบบริบทที่ต้องใช้ไล่ปัญหาไว้ที่เดียว แล้ว
 *   · ส่งขึ้นชีตเงียบ ๆ (ถ้าโค้ดในชีตยังเก่าก็แค่เงียบไป ไม่มีอะไรเสีย)
 *   · มีปุ่มคัดลอกไว้ให้ เผื่อตอนนั้นต่อเน็ตไม่ได้เลย
 */
function problemReport(msg) {
  return [
    'AssignCheck v' + APP_VERSION,
    'หน้าที่ค้างอยู่: ' + state.view,
    'งานค้างในคิว: ' + api.queue.size,
    'ออนไลน์: ' + (navigator.onLine ? 'ใช่' : 'ไม่'),
    'โค้ดในชีต: v' + (api.serverInfo.version || 'ไม่ทราบ'),
    'เบราว์เซอร์: ' + navigator.userAgent,
    '',
    msg
  ].join('\n');
}

let reported = false;

/** ส่งขึ้นชีตครั้งเดียวต่อการเปิดแอปหนึ่งรอบ — ต่อให้พังวนลูปก็ไม่ยิงรัว */
function reportProblem(msg) {
  if (reported) return;
  reported = true;
  try {
    if (!api.conn.ready) return;
    api.call('logError', {
      message: String(msg).slice(0, 1500),
      version: APP_VERSION,
      view: state.view,
      queued: api.queue.size,
      ua: navigator.userAgent
    }).catch(() => {});
  } catch (e) {
    // รายงานปัญหาห้ามกลายเป็นปัญหาเสียเอง
  }
}

/** ปุ่มคัดลอกรายงาน — ครูส่งต่อให้คนดูแลได้ในคลิกเดียว */
function copyReportBtn(msg) {
  return h('button', {
    class: 'btn btn-ghost', style: { flex: '1' },
    onclick: async (e) => {
      const btn = e.currentTarget;
      btn.textContent = await copyText(problemReport(msg))
        ? 'คัดลอกแล้ว ✓'
        : 'คัดลอกไม่ได้ — ลากคลุมข้อความด้านบนแทน';
    }
  }, 'คัดลอกรายงาน');
}

/**
 * แสดงข้อผิดพลาดให้เห็นบนหน้าจอ แทนที่จะค้างอยู่ที่หน้าโหลดเงียบ ๆ
 * ครูจะได้อ่านข้อความส่งมาให้ช่วยดูได้ ไม่ต้องเปิด console เอง
 */
function showFatal(err) {
  const msg = String((err && (err.message || err.stack)) || err || 'ไม่ทราบสาเหตุ');
  try { if (boot) boot.remove(); } catch (e) {}
  try { app.hidden = false; } catch (e) {}
  mount(app, h('div', { class: 'page' },
    h('div', { class: 'card' },
      h('div', { style: { fontSize: 'var(--fs-lg)', fontWeight: '700', marginBottom: '8px' } }, 'เปิดแอปไม่สำเร็จ'),
      h('div', { style: { fontSize: 'var(--fs-md)', color: 'var(--ink-2)', marginBottom: '12px', lineHeight: '1.6' } },
        'ลองกดโหลดใหม่ก่อน ถ้ายังไม่หาย ให้กดคัดลอกรายงานแล้วส่งให้คนดูแลระบบ'),
      h('pre', {
        style: {
          background: 'var(--surface-3)', padding: '11px 13px', borderRadius: 'var(--r-sm)',
          fontSize: 'var(--fs-xs)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '0 0 12px'
        }
      }, msg),
      h('div', { class: 'btn-row' },
        copyReportBtn(msg),
        h('button', { class: 'btn', style: { flex: '1' }, onclick: () => location.reload() }, 'โหลดใหม่'))
    )));
  reportProblem(msg);
}

// กันไว้อีกชั้น — พังตรงไหนก็ตาม อย่างน้อยต้องไม่ค้างที่หน้าโหลด
window.addEventListener('error', (e) => {
  if (document.getElementById('boot')) showFatal(e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  if (document.getElementById('boot')) showFatal(e.reason);
});

// ── เปลือกหน้าจอ ────────────────────────────────────────────

/* จอกว้าง = เมนูไปอยู่ในแถบหัวสีเข้ม (ตามดีไซน์ PC) · จอแคบ = เมนูล่างจอ — wide() มาจาก common.js */

/**
 * ป้ายบอกสถานะซิงค์ — แยกออกมาเพราะเปลี่ยนบ่อยกว่าส่วนอื่นของแถบหัวมาก
 * อัปเดตเฉพาะช่องนี้ ไม่ต้องวาดทั้งหน้าใหม่ (กันเคอร์เซอร์เด้งตอนพิมพ์คะแนน)
 */
function syncBits() {
  const online = navigator.onLine;
  // จำนวนที่ค้างส่งย้ายไปอยู่ในป้ายสถานะการบันทึก (refreshSaveState) ซึ่งเห็นได้ทุกหน้า
  return [
    !online && h('span', { class: 'sync-pill off' }, 'ออฟไลน์')
,
    // ตัวเลขที่เห็นมาจากสำเนาในเครื่อง ยังไม่ได้คุยกับชีตรอบนี้
    // เดิมมี state.stale แต่ไม่เคยเอามาแสดง ครูจึงแยกไม่ออกว่ากำลังดูของสดหรือของเก่า
    online && state.stale && h('span', {
      class: 'sync-pill off',
      title: 'ยังต่อชีตไม่ได้รอบนี้ — ตัวเลขที่เห็นเป็นสำเนาล่าสุดในเครื่อง'
    }, 'ข้อมูลในเครื่อง')
  ].filter(Boolean);
}

function refreshSyncSlot() {
  const slot = document.querySelector('.appbar .sync-slot');
  if (slot) slot.replaceChildren(...syncBits());
  refreshSaveState();
}

/**
 * ป้ายสถานะการบันทึก ลอยมุมล่างจอ — "กำลังบันทึก…" → "✓ บันทึกแล้ว" แล้วหายไปเอง
 *
 * ของเดิมมีแค่ป้าย "ค้าง N" ในแถบหัว ซึ่งโผล่แล้วหายไปเงียบ ๆ ครูแยกไม่ออกว่าข้อมูลขึ้นชีตแล้ว
 * หรือหายไป และบนมือถือหน้าเช็คชื่อ/กรอกคะแนนใช้แถบหัวของตัวเอง จึงไม่เห็นป้ายนั้นเลย
 * ป้ายนี้อยู่นอก render() จึงเห็นได้ทุกหน้า และไม่ทำให้ช่องที่ครูกำลังพิมพ์ถูกวาดใหม่
 */
let savedTimer = null;
function refreshSaveState() {
  let el = document.getElementById('savestate');
  if (!el) {
    el = h('div', { id: 'savestate', class: 'savestate', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(el);
  }
  const pending = api.queue.size;
  const justSaved = !pending && Date.now() - savedAt() < 1800;
  let mode = '', text = '', retry = false;
  if (pending && !navigator.onLine) { mode = 'off'; text = `ออฟไลน์ · เก็บไว้ในเครื่อง ${pending} รายการ`; }
  else if (pending && api.queue.maxTries() > 0 && !isSyncing()) { mode = 'off'; text = `ยังส่งไม่ได้ · ค้าง ${pending} รายการ`; retry = true; }
  else if (pending) { mode = 'busy'; text = 'กำลังบันทึก…'; }
  else if (justSaved) { mode = 'ok'; text = 'บันทึกแล้ว'; }

  el.dataset.mode = mode;
  el.toggleAttribute('data-retry', retry);
  if (mode) {
    // replaceChildren ของเบราว์เซอร์ไม่กรอง false แบบ h() — ต้อง filter เอง ไม่งั้นขึ้นคำว่า "false"
    el.replaceChildren(...[
      mode === 'ok' ? icon('check', 'ico ico-sm') : h('i', { class: 'savestate-dot' }),
      h('span', null, text),
      // มีเน็ตแต่ส่งไม่ผ่าน — ระบบลองใหม่เองแบบเว้นช่วงยาวขึ้นเรื่อย ๆ (สูงสุด 1 นาที)
      // ครูที่กำลังจะปิดแอปไม่ควรต้องนั่งรอ ให้กดส่งเดี๋ยวนี้ได้
      retry && h('button', { class: 'savestate-retry', onclick: () => sync({ loud: true }) }, 'ลองอีกครั้ง')
    ].filter(Boolean));
  }
  clearTimeout(savedTimer);
  if (justSaved) savedTimer = setTimeout(refreshSaveState, 1900);
}

/**
 * แถบบาง ๆ ด้านบนจอ บอกว่ากำลังคุยกับชีตอยู่
 *
 * Apps Script ตอบ 1-3 วินาที ถ้าไม่มีอะไรขยับเลยระหว่างนั้น
 * ผู้ใช้จะรู้สึกว่าแอปค้าง มากกว่ารู้สึกว่ากำลังโหลด
 * แตะ DOM ตรง ๆ ไม่ผ่าน render() เพราะสถานะนี้เปลี่ยนถี่มาก
 * และห้ามทำให้ช่องกรอกคะแนนที่ครูพิมพ์อยู่ถูกวาดใหม่
 */
function refreshNetBar() {
  let bar = document.getElementById('netbar');
  if (!bar) {
    bar = h('div', { id: 'netbar', class: 'netbar', 'aria-hidden': 'true' });
    document.body.appendChild(bar);
  }
  bar.dataset.on = api.isBusy() ? '1' : '0';
}

function appbar() {
  return h('header', { class: 'appbar' },
    h('div', { class: 'brand' }, 'A'),
    h('div', { style: wide() ? { minWidth: '0' } : { flex: '1', minWidth: '0' } },
      h('div', { class: 'appbar-title' }, 'AssignCheck'),
      h('div', { class: 'appbar-sub' },
        state.config.year ? `${state.config.year} · เทอม ${state.config.term || '-'}` : 'เช็คชื่อ · เช็คงาน · สรุป SGS')
    ),
    wide() && nav(),
    wide() && classChip(),
    h('span', { class: 'sync-slot' }, ...syncBits()),
    h('button', {
      class: 'icon-btn', title: 'ซิงค์ข้อมูล', 'aria-label': 'ซิงค์ข้อมูล',
      onclick: async (e) => {
        const s = e.currentTarget.firstElementChild;
        if (s) s.classList.add('spin-on');
        await sync({ loud: true });
        await bootAll();          // อ่านใหม่ทั้งตั้งค่าและห้องปัจจุบันในรอบเดียว
      }
    }, icon('refresh')),
    h('button', {
      class: 'icon-btn', title: 'ตั้งค่า', 'aria-label': 'ตั้งค่า',
      'data-on': state.view === 'settings' ? '1' : '0',
      'aria-current': state.view === 'settings' ? 'page' : null,   // ไปหน้าตั้งค่า ไม่ใช่สวิตช์
      onclick: () => go(state.view === 'settings' ? 'home' : 'settings')
    }, icon('gear'))
  );
}

function nav() {
  return h('nav', { class: 'nav' },
    NAV.map(n => h('button', {
      'data-on': state.view === n.id ? '1' : '0',
      'aria-current': state.view === n.id ? 'page' : null,
      onclick: () => {
        if (n.needClass && !state.classId) { toast('เลือกห้องเรียนก่อน'); go('home'); return; }
        go(n.id);
      }
    }, h('span', { class: 'ic' }, icon(n.ic)), h('span', null, n.label)))
  );
}

/** PC: ห้องที่เลือกอยู่เป็นชิปในแถบหัวสีเข้ม (ดีไซน์หน้า 02–05) */
function classChip() {
  if (!state.classes.length) return null;
  if (!['att', 'work', 'report', 'summary'].includes(state.view)) return null;
  return h('div', { class: 'class-chip' }, classSelect());
}

function classPicker() {
  if (!state.classes.length) return null;
  if (!['att', 'work', 'report', 'summary'].includes(state.view)) return null;
  return h('div', { class: 'class-pick' }, icon('book'), classSelect());
}

/**
 * หน้าที่วาดไปล่าสุด — เปลี่ยนหน้าเมื่อไหร่ เนื้อหาหน้าใหม่ค่อย ๆ จางเข้า (.page-enter ใน styles.css)
 *
 * 3.16.0 เคยใช้ View Transitions ซึ่งถ่ายภาพหน้าเดิมค้างไว้ระหว่างเล่นภาพเคลื่อนไหว
 * กดเปลี่ยนหน้าไว ๆ แล้วภาพหน้าที่เพิ่งโหลดเสร็จโผล่กลับมาอีกรอบก่อนไปหน้าใหม่ (ดูเหมือนแอปแลค)
 * และระหว่างนั้นกดอะไรไม่ได้ — ตอนนี้ภาพเคลื่อนไหวอยู่ที่เนื้อหาใหม่อย่างเดียว ไม่ขวางการกด
 * วาดใหม่ในหน้าเดิม (กดเช็คชื่อ · พิมพ์คะแนน) ไม่มีภาพเคลื่อนไหว
 */
let shownView = '';

function render() {
  if (!api.conn.ready) { mount(app, viewSetup()); return; }

  const view = EXTRA_VIEWS[state.view]
    || (NAV.find(n => n.id === state.view) || NAV[0]).view;

  /* แถบเตือนระดับ "ควรแก้" (warn) ไม่ต้องตามไปทุกหน้า
   * ของเดิมขึ้นทุกหน้ารวมทั้งตอนกำลังเช็คชื่อ กินจอมือถือไปแถบหนึ่งตลอดทั้งเทอม
   * จนครูชินแล้วไม่อ่าน — หน้าแรกมีเรื่องนี้ในรายการ "ค้างอยู่" อยู่แล้ว
   * เหลือไว้เฉพาะหน้าสรุป SGS ซึ่งเป็นที่ที่ผลกระทบโผล่จริง
   * ส่วนระดับ "ผิด" (err) ยังขึ้นทุกหน้าเหมือนเดิม เพราะข้อมูลอาจไม่ถูกบันทึก */
  const raw = topAlert();
  const alert = raw && (raw.level !== 'warn' || state.view === 'summary') ? raw : null;

  // ดีไซน์ให้ "บริบทของหน้า" อยู่ในแถบเข้มบนมือถือ — แถบนั้นจึงมาแทน
  // แถบ AssignCheck ทั่วไป ไม่ใช่ซ้อนกันสองชั้น (บน PC แถบทั่วไปอยู่คงที่)
  const head = (!wide() && typeof view.head === 'function') ? view.head() : null;
  const moved = !!shownView && state.view !== shownView;   // เปลี่ยนหน้าจริง (ไม่ใช่วาดซ้ำในหน้าเดิม)

  mount(app,
    h('div', { class: 'shell' },
      head || appbar(),
      alert && state.view !== 'health' && h('button', {
        class: 'alert-bar' + (alert.level === 'warn' ? ' warn' : ''),
        onclick: () => go('health')
      }, icon('alert'), h('span', null, alert.text), h('b', null, 'แก้ ›')),
      !wide() && nav(),
      !head && classPicker(),
      // ชื่อหน้าสำหรับโปรแกรมอ่านหน้าจอ — เดิมทุกหน้าไม่มีหัวข้อเลย กระโดดตามหัวข้อไม่ได้
      h('h1', { class: 'sr-only', tabindex: '-1' }, pageName()),
      enter(view())
    )
  );

  syncRoute(view);
  // เปลี่ยนหน้าแล้วย้ายโฟกัสไปที่ชื่อหน้า — โปรแกรมอ่านหน้าจออ่านชื่อหน้าใหม่ให้
  // เดิมโฟกัสหายไปกับปุ่มเมนูที่ถูกวาดใหม่ คนที่มองไม่เห็นไม่รู้ว่าหน้าเปลี่ยนแล้ว
  if (moved) { try { app.querySelector('h1.sr-only').focus({ preventScroll: true }); } catch (e) {} }

  if (readyToShow()) reveal();
}

/* ── หน้าย่อยในประวัติของเบราว์เซอร์ ──────────────────────────
 *
 * เดิมประวัติรู้จักแค่ 5 แท็บ หน้าย่อย (ชิ้นงานที่เปิดกรอก · ประวัติเช็คชื่อ · แท็บรายคน
 * · โหมดกรอกทีละคน) ไม่อยู่ในประวัติ กดย้อนกลับของมือถือตอนกรอกคะแนน
 * จึงเด้งข้ามไปแท็บก่อนหน้า แทนที่จะกลับไปรายการงาน
 *
 * แต่ละหน้าบอกหน้าย่อยของตัวเองผ่าน view.route = { get(), set(sub) }
 * ตรงนี้เทียบกับรายการประวัติหลังวาดทุกครั้ง: เข้าหน้าย่อย = เพิ่มรายการ ·
 * ออกด้วยปุ่มในแอป = ถอยประวัติคืน (ไม่งั้นต้องกดย้อนกลับเปล่า ๆ หนึ่งครั้ง)
 */
let routeView = '';      // หน้าที่ผูกหน้าย่อยไว้ล่าสุด
let popGuard = false;    // ถอยประวัติเองอยู่ — popstate รอบนั้นไม่ต้องทำอะไร

const viewOf = (id) => EXTRA_VIEWS[id] || (NAV.find(n => n.id === id) || {}).view;

function syncRoute(view) {
  if (popGuard) return;
  let want = '';
  try { want = (view && view.route && view.route.get()) || ''; } catch (e) {}
  const hs = window.history.state || {};
  if (hs.acView && hs.acView !== state.view) return;
  const fresh = routeView !== state.view;
  routeView = state.view;
  const have = hs.sub || '';
  if (want === have && hs.acView) return;
  // เพิ่งเข้าหน้านี้ = เขียนทับรายการของหน้า (ย้อนกลับครั้งเดียวออกจากหน้าได้เลย)
  if (fresh || !hs.acView) return pushView(state.view, true, want, false);
  if (!have) return pushView(state.view, false, want, true);
  if (want) return pushView(state.view, true, want, !!hs.deep);
  if (hs.deep) { popGuard = true; window.history.back(); return; }
  pushView(state.view, true, '', false);
}

function setSub(id, sub) {
  const v = viewOf(id);
  try { if (v && v.route) v.route.set(sub || ''); } catch (e) {}
}

function pageName() {
  const n = NAV.find(x => x.id === state.view);
  if (n) return `${n.label}${state.cls?.meta?.subject ? ' · ' + state.cls.meta.subject : ''}`;
  return { settings: 'ตั้งค่า', health: 'ตรวจสภาพระบบ' }[state.view] || 'AssignCheck';
}

function enter(el) {
  // เนื้อหาหลักของหน้า — ให้กระโดดข้ามแถบหัว/แถบเมนูไปที่เนื้อหาได้ทันที
  if (el && el.setAttribute) el.setAttribute('role', 'main');
  if (state.view !== shownView) {
    shownView = state.view;
    if (el && el.classList) el.classList.add('page-enter');
  }
  return el;
}

/**
 * วาดหน้าจอแบบมีตาข่ายรับ
 *
 * ถ้า view ไหน throw ขึ้นมา (ข้อมูลรูปแบบแปลก · ค่าที่ไม่ได้เผื่อไว้)
 * ของเดิมจะดันขึ้นไปถึงคนที่เรียก emit() ทำให้ปุ่มที่เพิ่งกดพังตามไปด้วย
 * แล้วทุกการกดหลังจากนั้นก็พังซ้ำ — หน้าจอค้างอยู่กับที่ กดอะไรก็ไม่ขยับ
 * และไม่มีข้อความบอกสักคำ ครูจะนึกว่าแอปแฮงก์
 *
 * ตรงนี้จึงกันไว้ให้เหลือหน้าที่มีทางออกเสมอ
 */
function safeRender() {
  try { render(); }
  catch (err) {
    console.error(err);
    try { showBroken(err); } catch (e) { showFatal(err); }
  }
}

/** หน้าจอสำรองตอน view พัง — ยังกลับหน้าแรกหรือไปตั้งค่าได้ */
function showBroken(err) {
  const msg = String((err && (err.message || err.stack)) || err || 'ไม่ทราบสาเหตุ');
  reveal();
  mount(app, h('div', { class: 'page' },
    h('div', { class: 'card' },
      h('div', { style: { fontSize: 'var(--fs-lg)', fontWeight: '700', marginBottom: '8px' } }, 'หน้านี้เปิดไม่ขึ้น'),
      h('div', { style: { fontSize: 'var(--fs-md)', color: 'var(--ink-2)', marginBottom: '12px', lineHeight: '1.6' } },
        'ข้อมูลที่กรอกไว้ยังอยู่ครบและยังส่งขึ้นชีตตามปกติ — กลับไปหน้าอื่นแล้วใช้งานต่อได้เลย'),
      h('pre', {
        style: {
          background: 'var(--surface-3)', padding: '11px 13px', borderRadius: 'var(--r-sm)',
          fontSize: 'var(--fs-xs)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '0 0 12px'
        }
      }, msg),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', style: { flex: '1' }, onclick: () => go('home') }, 'กลับหน้าแรก'),
        copyReportBtn(msg))
    )));
  reportProblem(msg);
}

// ── เราเตอร์ ────────────────────────────────────────────────

/**
 * ชื่อหน้าที่อ่านจาก URL → หน้าที่เปิดได้จริง (คืน '' ถ้าเปิดไม่ได้)
 *
 * ลิงก์ที่ส่งต่อกันมาอาจชี้หน้าที่ต้องเลือกห้องเรียนก่อน ถ้าปล่อยให้เปิดตรง ๆ
 * view จะ throw แล้วไปโผล่หน้า "หน้านี้เปิดไม่ขึ้น" ทั้งที่แค่ควรเด้งกลับหน้าแรก
 */
function resolveView(id) {
  if (!id) return '';
  if (EXTRA_VIEWS[id]) return id;
  const n = NAV.find(x => x.id === id);
  if (!n) return '';
  if (n.needClass && !state.classId) return '';
  return id;
}

/** #work/i%2FWORK|1|w3 → { view: 'work', sub: 'i/WORK|1|w3' } */
const routeFromHash = () => {
  let s = '';
  try { s = decodeURIComponent(String(location.hash || '').replace(/^#/, '')); } catch (e) {}
  const i = s.indexOf('/');
  return i < 0 ? { view: s, sub: '' } : { view: s.slice(0, i), sub: s.slice(i + 1) };
};

window.addEventListener('popstate', (e) => {
  if (popGuard) { popGuard = false; return; }

  // มีกล่องเปิดค้างอยู่ → ปุ่มย้อนกลับปิดกล่องก่อน (พฤติกรรมที่คนใช้มือถือคาดหวัง)
  // แล้วคืนตำแหน่งในประวัติกลับที่เดิม เพื่อไม่ให้หน้าเปลี่ยนตามไปด้วย
  if (closeTopModal()) { pushView(routeNow.view || state.view, false, routeNow.sub, routeNow.deep); return; }

  const st = e.state || {};
  const fromHash = routeFromHash();
  const want = st.acView || fromHash.view || 'home';
  const ok = resolveView(want) || 'home';
  routeNow.view = ok; routeNow.sub = st.acView ? (st.sub || '') : fromHash.sub; routeNow.deep = !!st.deep;
  setSub(ok, ok === want ? routeNow.sub : '');
  routeView = ok;
  go(ok, { silent: true });
  emit();                                // หน้าเดิม go() ไม่วาดใหม่ แต่หน้าย่อยเปลี่ยนแล้ว
  if (ok !== want) pushView(ok, true);   // เปิดหน้าที่ขอไม่ได้ → แก้ URL ให้ตรงกับที่เห็นจริง
});

/* Ctrl+Z = เลิกทำการแก้ล่าสุด (ทั้งแตะทีละช่องและแก้ทีเดียวหลายช่อง)
 * เดิมเลิกทำได้ทางเดียวคือปุ่มใน toast ที่หายไปใน 5 วินาที คนใช้แป้นพิมพ์กดไม่ทัน
 * ในช่องพิมพ์ปล่อยให้เป็น Ctrl+Z ของช่องนั้นเอง (ย้อนตัวอักษร) */
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyZ') return;
  const t = e.target;
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  if (document.querySelector('.modal-back') || !state.cls) return;
  e.preventDefault();
  const n = undoLastEdit();
  toast(n ? `เลิกทำแล้ว · ${n} ช่อง` : 'ไม่มีอะไรให้เลิกทำ', n ? 'ok' : '');
});

/* / = ไปช่องค้นหาของหน้า (เช็คชื่อ · กรอกคะแนน) — บน PC หน้ากรอกมีปุ่มราว 15 ปุ่มก่อนถึงรายชื่อ
 * กด / พิมพ์เลขที่ แล้ว Enter = ลงช่องคะแนนของคนนั้นเลย ไม่ต้องไล่ Tab */
window.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  if (document.querySelector('.modal-back')) return;
  const box = [...document.querySelectorAll('#app input[type="search"]')].find(el => el.getClientRects().length);
  if (!box) return;
  e.preventDefault();
  box.focus(); box.select();
});

// ── เริ่มทำงาน ──────────────────────────────────────────────

// งานเสริมพวกนี้ห้ามทำให้แอปเปิดไม่ขึ้น ถ้าพังก็แค่ข้ามไป
try { applyTheme(); } catch (e) {}
try { watchSystemTheme(() => safeRender()); } catch (e) {}

subscribe(safeRender);

// สลับ mobile ↔ desktop แล้วต้องวาดใหม่ เพราะเมนูอยู่คนละที่
// ใช้ event ของ media query โดยตรง — เชื่อถือได้กว่าดัก resize
try {
  matchMedia('(min-width: 900px)').addEventListener('change', () => safeRender());
} catch (e) {
  window.addEventListener('resize', () => safeRender());
}

window.addEventListener('ac:rerender', safeRender);
window.addEventListener('ac:sync', refreshSyncSlot);
window.addEventListener('online', refreshSaveState);
window.addEventListener('offline', refreshSaveState);
try { refreshSaveState(); } catch (e) {}   // ค้างส่งจากรอบก่อน (ปิดแอปตอนออฟไลน์) ต้องเห็นตั้งแต่เปิด
window.addEventListener('ac:busy', refreshNetBar);
// บัตรผ่านต่ออายุเองเบื้องหลัง ต้องไม่วาดทับช่องที่พิมพ์อยู่ · เข้า/ออกจากระบบจริงต้องเปลี่ยนหน้าทันที
let wasReady = api.conn.ready;
auth.onChange(() => {
  const now = api.conn.ready;
  if (now !== wasReady) { wasReady = now; emit(); } else emitBg();
});

// รับลิงก์ย้ายเครื่อง (#c=...) ก่อนอย่างอื่น
try { api.conn.applyTransferFromHash(); } catch (e) {}

// เผื่อเซิร์ฟเวอร์ไม่ตอบเลย — อย่าปล่อยให้หมุนค้างไม่มีที่สิ้นสุด
setTimeout(() => {
  if (document.getElementById('boot')) {
    showFatal(new Error('เชื่อมต่อกับ Google Sheet ไม่สำเร็จภายใน 20 วินาที\n\n' +
      'มักเกิดจาก: โค้ดในชีตยังไม่ได้ Deploy เวอร์ชันใหม่ · ลิงก์ที่เปิดเป็น Deployment เก่า · หรืออินเทอร์เน็ตหลุด'));
  }
}, 20000);

// ── PWA ─────────────────────────────────────────────────────
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(watchUpdate).catch(() => {});
  });
}

/**
 * มีเวอร์ชันใหม่รออยู่ → บอกครูแล้วให้เลือกจังหวะรีเฟรชเอง
 *
 * คู่กับการที่ sw.js เลิกเรียก skipWaiting() ตอนติดตั้ง
 * ถ้าไม่มีอะไรบอกเลย ครูจะติดอยู่กับโค้ดเก่าจนกว่าจะปิดแท็บแอปให้หมดทุกแท็บ
 */
function watchUpdate(reg) {
  if (!reg) return;

  // รีเฟรชเฉพาะตอนที่ครูกดเองเท่านั้น
  // controllerchange ยิงตอนติดตั้งครั้งแรกด้วย ถ้ารีโหลดทุกครั้งที่ยิง
  // ครูจะโดนหน้าเด้งใหม่ตั้งแต่เปิดแอปครั้งแรกโดยไม่มีเหตุผล
  let wantReload = false;
  try {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!wantReload) return;
      wantReload = false;
      location.reload();
    });
  } catch (e) {}

  let offeredAt = 0;
  const offer = (worker) => {
    offeredAt = Date.now();
    toast('มีเวอร์ชันใหม่พร้อมใช้', '', 12000, {
      label: 'รีเฟรช',
      onclick: () => { wantReload = true; try { worker.postMessage('skipWaiting'); } catch (e) {} }
    });
  };

  // เข้าหน้ามาแล้วเจอของใหม่ค้างรออยู่ตั้งแต่รอบก่อน
  if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);

  /* สลับกลับมาเปิดแอป = เช็คของใหม่อีกรอบ
   * เบราว์เซอร์เช็ค sw.js เองแค่ตอนโหลดหน้าใหม่ แต่บนมือถือแอปค้างอยู่เบื้องหลังเป็นวัน ๆ
   * สลับกลับมาก็ไม่ได้โหลดหน้า ครูจึงติดอยู่กับโค้ดเก่าทั้งที่ออกเวอร์ชันใหม่ไปแล้ว (เจอจริง 3.23.0)
   * · มีของใหม่รออยู่แล้วแต่แถบแจ้งหายไปก่อนจะเห็น = บอกซ้ำ (ไม่ถี่กว่านาทีละครั้ง)
   * · เช็คกับเซิร์ฟเวอร์ไม่ถี่กว่า 5 นาทีละครั้ง ไม่เปลืองเน็ตตอนสลับแอปไปมา */
  let checkedAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !navigator.serviceWorker.controller) return;
    const now = Date.now();
    if (reg.waiting) { if (now - offeredAt > 60000) offer(reg.waiting); return; }
    if (now - checkedAt < 5 * 60000) return;
    checkedAt = now;
    reg.update().catch(() => {});
  });

  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (!w) return;
    w.addEventListener('statechange', () => {
      // มี controller อยู่ = ไม่ใช่การติดตั้งครั้งแรก แปลว่าเป็นของใหม่มาแทนของเก่าจริง
      if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
    });
  });
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.installPrompt = e;
  safeRender();
});
window.addEventListener('appinstalled', () => { state.installPrompt = null; safeRender(); });

(async function start() {
  try {
    /* ต่อเซสชัน Google ให้เองก่อนตัดสินว่าต้องไปหน้าเข้าสู่ระบบไหม
     * (ดูเหตุผลเต็มที่ restoreSession ใน js/auth.js — สรุปคือ token อายุ 1 ชั่วโมง
     * ปิดแท็บแล้วกลับมาใหม่วันหลังจึงต้องกดล็อกอินซ้ำทุกครั้งโดยไม่จำเป็น) */
    if (!api.conn.ready) await restoreSession();

    if (api.conn.ready) {
      try {
        await bootAll();          // ยิงครั้งเดียวได้ทั้งตั้งค่า รายชื่อห้อง และห้องที่เปิดค้างไว้
      } catch (e) {
        if (e instanceof api.ApiError && e.code === 'AUTH') {
          /* ชีตไม่รับบัตรผ่าน/token ที่ถืออยู่ (api.call ทิ้งให้แล้ว) — ขอใหม่เงียบ ๆ ก่อน
           *
           * ห้ามเรียก auth.signOut() ตรงนี้ ของเดิมเรียก ซึ่งลบ profile และปิด auto-select
           * ของ Google — การต่อเซสชันเงียบ ๆ จึงใช้ไม่ได้อีกเลยหลังจากนั้น
           * และถ้าไม่ทิ้งของที่ใช้ไม่ได้ก่อน restoreSession จะเห็นว่า "ยังล็อกอินอยู่"
           * แล้วตอบ true ทันทีโดยไม่ได้ขออะไรใหม่ ยิงซ้ำก็โดนปฏิเสธซ้ำ */
          if (await restoreSession({ timeout: 8000 })) {
            try { await bootAll(); }
            catch (e2) { if (!(e2 instanceof api.OfflineError)) toast(e2.message, 'err', 6000); }
          } else {
            toast(e.message, 'err', 6000);
          }
        } else if (e instanceof api.ApiError && e.code === 'FORBIDDEN') {
          toast(e.message + ' — กรุณาเชื่อมต่อใหม่', 'err', 6000);
          api.conn.clear();
        }
      }
      sync();

      // เปิดหน้าตามที่อยู่ใน URL — ต้องหลัง bootAll เพราะก่อนหน้านั้น
      // ยังไม่รู้ว่ามีห้องเรียนค้างไว้ไหม หน้าที่ต้องใช้ห้องจึงตัดสินไม่ได้
      const asked = routeFromHash();
      const first = resolveView(asked.view) || 'home';
      state.view = first;
      if (first === asked.view) setSub(first, asked.sub);   // เปิดลิงก์/รีเฟรชค้างที่หน้าย่อย
      pushView(first, true);
    }
    safeRender();
  } catch (e) {
    showFatal(e);
  } finally {
    // ต้องเอาหน้าโหลดออกเสมอ ไม่ว่าจะเกิดอะไรขึ้น — ค้างที่โลโก้แล้วผู้ใช้ทำอะไรไม่ได้เลย
    bootDone = true;
    reveal();
  }
})();

