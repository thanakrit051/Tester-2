/* หน้าเช็คชื่อ — 2 จังหวะ
 *   จังหวะ 1  เลือกวัน (ปกติกดปุ่มเดียวจบ เพราะเป็นวันนี้)
 *   จังหวะ 2  เช็คชื่อ — เต็มจอ ไม่มีตัวเลือกอะไรมากวน
 *
 * "ช่วง ก่อน/หลังกลางภาค" ระบบคำนวณจากวันสอบกลางภาคให้เอง
 * ไม่ถามครูตอนเช็ค (แก้ได้ในเมนู ⋯ ถ้าจำเป็น)
 */

import { h, toast, todayISO, fmtDate, fmtDayFull, isToday, confirmBox, modal, matchStudent, printPage } from '../dom.js';
import { icon, withIcon } from '../icons.js';
import { state, emit, ensureColumn, setCells, getCell, deleteColumn, go } from '../state.js';
import { ATT_CODES, ATT_NAMES, attStats } from '../score.js';
import { undoAction, loadingPage } from './common.js';
import { queue } from '../api.js';
import { blockOf, periodText } from '../timetable.js';
import { readTimetable } from './timetable.js';

const ui = {
  // ดีไซน์ให้แตะ "เช็คชื่อ" แล้วเข้าหน้าเช็คของวันนี้เลย ไม่ต้องผ่านหน้าเลือกวัน
  // (หน้าเลือกวัน/ประวัติ ยังเข้าได้จากปุ่ม ‹ มุมซ้ายบน)
  mode: 'check',             // 'list' = เลือกวัน · 'check' = กำลังเช็ค
  date: todayISO(),
  period: 1,
  halfOverride: null,        // ตั้งเองเฉพาะกรณีที่ระบบเดาผิด
  pending: null,             // คาบที่เพิ่งกดเพิ่ม ยังไม่มีข้อมูลในชีต
  onlyBlank: false,          // กรองเฉพาะคนที่ยังไม่เช็ค
  findOpen: false,           // มือถือ: เปิดช่องค้นหาจากไอคอนบนแถบหัว
  q: ''                      // คำค้นชื่อ/เลขที่
};

// ── ตัวช่วย ─────────────────────────────────────────────────

function guessHalf(dateISO) {
  const mid = String(state.config.mid_date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(mid)) return 1;
  return dateISO > mid ? 2 : 1;
}
const halfOf = (dateISO) => ui.halfOverride ?? guessHalf(dateISO);

const keyFor = (dateISO, period) =>
  `ATT|${halfOf(dateISO)}|${dateISO.replace(/-/g, '')}-${period}`;

function periodsOn(dateISO) {
  return (state.cls?.columns || [])
    .filter(c => c.kind === 'ATT' && c.date === dateISO)
    .sort((a, b) => a.period - b.period);
}

const attVal = (key, sid) => {
  const v = String(getCell(key, sid) ?? '').trim();
  return ATT_CODES.includes(v) ? v : '';
};

/**
 * คาบที่เช็คชื่อรวมกับคาบนี้ (คาบคู่ที่ติ๊กไว้ในตารางสอน) เรียงน้อย → มาก · ไม่ได้รวม = [period]
 *
 * ดูจากตารางสอนของวันในสัปดาห์นั้น และคาบนั้นต้องเป็นห้องที่เปิดอยู่
 * คาบหลังที่เช็คไว้แล้วแต่ไม่ตรงกับคาบแรก (เช็คแยกกันไว้ก่อนติ๊กรวม) = แยกกันเหมือนเดิม
 * ไม่งั้นแตะครั้งเดียวจะไปทับค่าคาบหลังที่ครูตั้งใจเช็คไว้ต่างกัน
 */
function linkedPeriods(dateISO, period) {
  const dow = new Date(dateISO + 'T00:00:00').getDay();
  const tt = readTimetable();
  if (((tt.days || {})[dow] || {})[period] !== state.classId) return [period];
  const ps = blockOf(tt, dow, period);
  if (ps.length < 2) return ps;
  const [main, ...rest] = ps.map(p => keyFor(dateISO, p));
  const sids = state.cls.students.map(s => s.sid);
  for (const k of rest) {
    if (!sids.some(sid => attVal(k, sid))) continue;               // คาบหลังยังว่าง = ตามคาบแรกได้
    if (sids.some(sid => attVal(k, sid) !== attVal(main, sid))) return [period];
  }
  return ps;
}

/** คีย์คอลัมน์ทุกคาบในชุดเดียวกับ key (คาบแรกก่อน) */
function linkedKeys(key) {
  const { date, period } = colSpecFromKey(key);
  return linkedPeriods(date, period).map(p => key.replace(/-\d+$/, '-' + p));
}

/**
 * เขียนค่าเช็คชื่อลงคาบ key — คาบคู่เขียนลงทุกคาบในชุดใน setCells ครั้งเดียว (เลิกทำทีเดียวกลับครบ)
 * คาบหลังถูกทำให้เหมือนคาบแรกทั้งคอลัมน์ ไม่ใช่แค่ช่องที่แตะ — เผื่อเช็คคาบแรกไปบางคน
 * ก่อนติ๊กรวมคาบ คาบหลังต้องได้ครบเหมือนกัน
 */
function writeAtt(key, cells, opts) {
  const keys = linkedKeys(key);
  const main = keys[0];
  for (const k of keys) ensureColumn(colSpecFromKey(k), { quiet: true });
  const out = cells.map(c => ({ key: main, sid: c.sid, value: c.value }));
  if (keys.length > 1) {
    const after = Object.fromEntries(state.cls.students.map(s => [s.sid, attVal(main, s.sid)]));
    for (const c of cells) after[c.sid] = c.value;
    for (const k of keys.slice(1)) {
      for (const [sid, v] of Object.entries(after)) {
        if (attVal(k, sid) !== v) out.push({ key: k, sid, value: v });
      }
    }
  }
  setCells(out, opts);
}

/** สรุปทั้งวัน (รวมทุกคาบ) ใช้โชว์ในรายการวัน */
function daySummary(dateISO) {
  const cols = periodsOn(dateISO);
  const acc = { 'ม': 0, 'ส': 0, 'ล': 0, 'ข': 0, blank: 0, periods: cols.length };
  for (const c of cols) {
    const s = attStats(state.cls, c.key);
    for (const k of [...ATT_CODES, 'blank']) acc[k] += s[k];
  }
  return acc;
}

function enterCheck(dateISO, period, { markAllPresent = false } = {}) {
  ui.mode = 'check';
  ui.date = dateISO;
  ui.period = period;
  ui.halfOverride = null;
  ui.pending = null;
  ui.onlyBlank = false;
  ui.q = '';
  ui.findOpen = false;
  if (markAllPresent) {
    const key = keyFor(dateISO, linkedPeriods(dateISO, period)[0]);
    writeAtt(key, state.cls.students.map(s => ({ sid: s.sid, value: 'ม' })), { quiet: true });
    toast('ทำเครื่องหมาย "มา" ทุกคนแล้ว — แตะแก้เฉพาะคนที่ไม่ปกติ', 'ok', 3200, undoAction());
  }
  emit();
}

/**
 * เปิดหน้าเช็คชื่อของวันนี้ที่คาบนี้เลย — ใช้จากการ์ด "ตอนนี้" ของหน้าแรก (ตารางสอน)
 * ใส่ไว้เป็น pending ด้วย ไม่งั้นคาบที่ยังไม่มีในชีตจะถูกสลับกลับไปคาบแรกของวัน (ดู resolve)
 */
export function startCheckAt(period) {
  const d = todayISO();
  ui.mode = 'check';
  ui.date = d;
  ui.period = period;
  ui.halfOverride = null;
  ui.pending = { date: d, period };
  ui.onlyBlank = false;
  ui.q = '';
  ui.findOpen = false;
}

// ── หน้าเข้าสู่การเช็ค ──────────────────────────────────────

export function viewAttendance() {
  const cls = state.cls;
  if (!cls) {
    return state.loadingClass ? loadingPage() : h('div', { class: 'page empty' }, 'ยังไม่ได้เลือกห้องเรียน');
  }
  if (!cls.students.length) {
    return h('div', { class: 'page' }, h('div', { class: 'card empty' },
      h('div', { class: 'empty-icon' }, icon('users')), 'ห้องนี้ยังไม่มีรายชื่อนักเรียน'));
  }
  return ui.mode === 'check' ? checkScreen() : dayListScreen();
}

/** หน้าย่อย = หน้าประวัติ/เลือกวัน — ปุ่มย้อนกลับของเครื่องพากลับหน้าเช็ค (ดู syncRoute ใน app.js) */
viewAttendance.route = {
  get: () => (ui.mode === 'list' ? 'days' : ''),
  set: (sub) => { ui.mode = sub === 'days' ? 'list' : 'check'; }
};

/**
 * คาบที่มีของวันที่เลือก + สถิติของคาบปัจจุบัน
 * ใช้ร่วมกันระหว่างแถบหัว (มือถือ) กับตัวหน้า — ต้องได้ค่าเดียวกันเสมอ
 */
function resolve() {
  const cls = state.cls;
  const onDay = periodsOn(ui.date);
  const available = onDay.map(c => c.period);
  if (ui.pending && ui.pending.date === ui.date && !available.includes(ui.pending.period)) {
    available.push(ui.pending.period);
  }
  if (!available.length) available.push(1);
  if (!available.includes(ui.period)) ui.period = Math.min(...available);

  // คาบคู่ทำงานที่คาบแรกของชุดเสมอ (เปิดคาบหลังจากประวัติก็มาที่คาบแรก)
  const linked = linkedPeriods(ui.date, ui.period);
  ui.period = linked[0];
  if (!available.includes(ui.period)) available.push(ui.period);
  available.sort((a, b) => a - b);

  // ตัวเลือกคาบ — คาบที่รวมกันเป็นตัวเลือกเดียว "คาบ 3–4"
  const choices = [];
  for (const p of available) {
    if (choices.some(c => c.includes(p))) continue;
    choices.push(p === ui.period ? linked : linkedPeriods(ui.date, p));
  }

  const key = keyFor(ui.date, ui.period);
  return { cls, available, choices, linked, key, st: attStats(cls, key) };
}

/** ป้ายตัวเลือกคาบใน select */
const choiceOptions = (choices, fmt) => choices.map(ps => h('option', {
  value: String(ps[0]), selected: ps[0] === ui.period
}, fmt(periodText(ps))));

/** เลื่อนไปวันก่อนหน้า/ถัดไป (ปุ่ม ‹ › ในดีไซน์หน้า PC) */
function stepDay(delta) {
  const d = new Date(ui.date + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  const iso = d.toISOString().slice(0, 10);
  const p = periodsOn(iso);
  ui.date = iso;
  ui.period = p.length ? p[0].period : 1;
  ui.pending = null;
  ui.onlyBlank = false;
  emit();
}

/** แถบหัวสีเข้มของหน้านี้ (มือถือ) — วันที่ · คาบ · ตัวนับ · ปุ่มหลัก */
viewAttendance.head = function () {
  const cls = state.cls;
  if (!cls || !cls.students.length) return null;

  // หน้าประวัติ — แถบหัวบางกว่า มีแค่ชื่อหน้ากับทางกลับ
  if (ui.mode !== 'check') {
    const total = (cls.columns || []).filter(c => c.kind === 'ATT').length;
    return h('header', { class: 'pagehead' },
      h('div', { class: 'ph-row' },
        h('button', {
          class: 'ph-back', 'aria-label': 'กลับไปเช็ควันนี้',
          onclick: () => enterCheck(todayISO(), periodsOn(todayISO())[0]?.period || 1)
        }, icon('back')),
        h('div', { class: 'ph-grow' },
          h('div', { class: 'ph-title' }, 'ประวัติการเช็คชื่อ'),
          h('div', { class: 'ph-sub' },
            `${[cls.meta.grade, cls.meta.room].filter(Boolean).join('/')} ${cls.meta.subject} · ${total} คาบ`))));
  }

  const { available, choices, linked, key, st } = resolve();
  // คาบเดียวของวันก็บอกเลขคาบถ้าไม่ใช่คาบ 1 (มาจากตารางสอน) ครูจะได้มั่นใจว่าเช็คถูกคาบ
  const title = fmtDate(ui.date) +
    (choices.length > 1 || linked.length > 1 || ui.period !== 1 ? ` · คาบ ${periodText(linked)}` : '');

  /* แถบหัวเหลือ 2 แถว: ชื่อ + ปุ่มลัด — รายชื่อคนแรกขึ้นมาจาก ~300px เหลือ ~190px บนจอ 812
   *  · เลือกคาบ = แตะที่ชื่อหน้า (select ใสทับอยู่ ได้ตัวเลือกของเครื่องเอง) เดิมกินแถวเต็ม
   *  · เพิ่มคาบ / สุ่มเรียกชื่อ ย้ายเข้าเมนู ⋯ · ค้นหาเป็นไอคอน แตะแล้วช่องค้นหาโผล่ใต้แถบ
   *  · ป้าย 15/20 เอาออก — ปุ่ม "ยังว่าง 5" กับแถวตัวนับบอกเรื่องเดียวกันอยู่แล้ว */
  return h('header', { class: 'pagehead' },
    h('div', { class: 'ph-row' },
      // ปุ่มนี้พาไปหน้าประวัติ/เลือกวัน ไม่ได้ถอยกลับ — เดิมเป็นลูกศร ‹ ชื่อ "กลับ" ซึ่งความหมายไม่ตรงกับที่ทำ
      h('button', {
        class: 'ph-back', 'aria-label': 'ประวัติการเช็ค / เลือกวันอื่น', title: 'ประวัติการเช็ค / เลือกวันอื่น',
        onclick: () => { ui.mode = 'list'; emit(); }
      }, icon('calendar')),
      h('div', { class: 'ph-grow' },
        choices.length > 1
          ? h('label', { class: 'ph-title ph-title-pick' },
              h('span', null, title), icon('down', 'ico ico-sm'),
              h('select', {
                'aria-label': 'เลือกคาบเรียน',
                onchange: (e) => { ui.period = Number(e.target.value); ui.onlyBlank = false; emit(); }
              }, choiceOptions(choices, t => `คาบ ${t}`)))
          : h('div', { class: 'ph-title' }, title),
        h('div', { class: 'ph-sub' },
          `${[cls.meta.grade, cls.meta.room].filter(Boolean).join('/')} ${cls.meta.subject}`)),
      h('button', {
        class: 'ph-back', 'aria-label': 'ค้นหานักเรียน', 'aria-pressed': findOpen() ? 'true' : 'false',
        onclick: toggleFind
      }, icon('search')),
      h('button', { class: 'ph-back', 'aria-label': 'ตัวเลือกเพิ่มเติม', onclick: () => openMenu(available, key) }, icon('more'))
    ),
    h('div', { class: 'ph-actions' },
      // เช็คครบแล้วซ่อนปุ่มลายม์ — สีนี้แปลว่า "กดตัวนี้ต่อ" ห้ามค้างอยู่ตอนไม่มีอะไรให้กด
      h('button', { class: 'ph-main mark-rest', hidden: !st.blank, onclick: () => markRest(key) },
        withIcon('check', h('span', { 'data-t': 'rest' }, restLabel(st.blank, cls.students.length)))),
      st.blank > 0
        ? h('button', {
            class: 'ph-side', 'data-on': ui.onlyBlank ? '1' : '0',
            onclick: () => { ui.onlyBlank = !ui.onlyBlank; emit(); }
          }, ui.onlyBlank ? 'แสดงทุกคน' : `ยังว่าง ${st.blank}`)
        : h('div', { class: 'ph-side done' }, withIcon('check', 'ครบแล้ว'))
    )
  );
};

function dayListScreen() {
  const today = todayISO();
  const cols = periodsOn(today);
  const sum = daySummary(today);
  const checked = cols.length > 0 && sum.blank < state.cls.students.length;

  return h('div', { class: 'page' },

    // PC: หัวหน้าจอ + ทางกลับ (มือถืออยู่ในแถบเข้มแล้ว)
    h('div', { class: 'ctxbar' },
      h('button', {
        class: 'ctx-step', 'aria-label': 'กลับไปเช็ควันนี้',
        onclick: () => enterCheck(today, cols[0]?.period || 1)
      }, icon('back')),
      h('div', { style: { flex: '1', minWidth: '0' } },
        h('div', { class: 'ctx-title' }, 'ประวัติการเช็คชื่อ'),
        h('div', { class: 'ctx-sub' },
          checked
            ? `วันนี้เช็คแล้ว · มา ${sum['ม']} · สาย ${sum['ส']} · ลา ${sum['ล']} · ขาด ${sum['ข']}`
            : 'วันนี้ยังไม่ได้เช็คชื่อ')),
      h('div', { class: 'ctx-end' },
        h('button', { class: 'btn', onclick: () => enterCheck(today, cols[0]?.period || 1) },
          checked ? 'เช็คชื่อวันนี้ต่อ' : 'เริ่มเช็คชื่อวันนี้'))),

    // ── ย้อนไปวันอื่น ──
    h('div', { class: 'card', style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h('span', { style: { fontSize: 'var(--fs-sm)', color: 'var(--ink-2)', flex: 'none' } }, 'ย้อนไปเช็ควันอื่น'),
      h('input', {
        type: 'date', value: ui.date, style: { flex: '1', minWidth: '160px' },
        onchange: (e) => {
          if (!e.target.value) return;
          const d = e.target.value;
          const p = periodsOn(d);
          enterCheck(d, p.length ? p[0].period : 1);
        }
      }),
      // มือถือไม่มีปุ่มหลักในแถบบริบท จึงใส่ไว้ตรงนี้แทน
      h('button', {
        class: 'btn pc-hide', style: { flexBasis: '100%' },
        onclick: () => enterCheck(today, cols[0]?.period || 1)
      }, checked ? 'เช็คชื่อวันนี้ต่อ' : 'เริ่มเช็คชื่อวันนี้')
    ),

    historyCard()
  );
}

function historyCard() {
  const byDate = {};
  for (const c of state.cls.columns) {
    if (c.kind !== 'ATT') continue;
    (byDate[c.date] ||= []).push(c);
  }
  const dates = Object.keys(byDate).sort().reverse();
  const total = state.cls.columns.filter(c => c.kind === 'ATT').length;

  if (!dates.length) {
    return h('div', { class: 'card empty' },
      h('div', { class: 'empty-icon' }, icon('calendar')),
      h('div', { style: { fontSize: 'var(--fs-sm)' } },
        'ยังไม่เคยเช็คชื่อห้องนี้', h('br'), 'เช็ควันไหน ระบบจะบันทึกวันนั้นให้เอง วันที่ไม่เช็คไม่ถูกนำมาคิดคะแนน'));
  }

  return h('div', null,
    h('div', { class: 'section-title' }, `ประวัติการเช็ค · ${dates.length} วัน / ${total} คาบ`),
    h('div', { class: 'card card-tight' },
      dates.slice(0, 30).map(d => {
        const cols = byDate[d].sort((a, b) => a.period - b.period);
        const s = daySummary(d);
        return h('div', { class: 'list-row' },
          h('button', {
            style: { display: 'flex', alignItems: 'center', gap: '10px', flex: '1', minWidth: '0', textAlign: 'left' },
            onclick: () => enterCheck(d, cols[0].period)
          },
            h('div', { class: 'list-main' },
              h('div', { class: 'list-title' }, fmtDayFull(d),
                isToday(d) ? h('span', { class: 'badge g', style: { marginLeft: '6px' } }, 'วันนี้') : null),
              h('div', { class: 'list-sub' },
                (cols.length > 1 ? `${cols.length} คาบ · ` : '') +
                `มา ${s['ม']} · สาย ${s['ส']} · ลา ${s['ล']} · ขาด ${s['ข']}` +
                (s.blank ? ` · ยังไม่เช็ค ${s.blank}` : ''))),
            s['ข'] > 0 ? h('span', { class: 'badge r' }, 'ขาด ' + s['ข']) : h('span', { class: 'badge g' }, 'ครบ')
          ),
          h('button', {
            class: 'icon-btn', style: { color: 'var(--ink-3)' }, title: 'แก้ไข / ลบ',
            onclick: () => openDayMenu(d, cols)
          }, icon('more'))
        );
      })
    ));
}

/** เมนูแก้ไข/ลบ ของวันหนึ่ง ๆ ในประวัติ */
function openDayMenu(dateISO, cols) {
  // คาบคู่ที่เช็ครวมกันเป็นปุ่มเดียว "คาบ 3–4" — แก้/ลบทีเดียวทั้งชุด
  const groups = [];
  for (const c of cols) {
    const ps = linkedPeriods(dateISO, c.period);
    const g = groups.find(x => x.ps[0] === ps[0]);
    if (g) g.cols.push(c); else groups.push({ ps, cols: [c] });
  }
  const many = cols.length > 1;
  const name = (g) => periodText(g.cols.map(c => c.period));

  modal((close) => h('div', null,
    h('h2', null, fmtDayFull(dateISO)),
    h('div', { class: 'hint', style: { marginBottom: '12px' } },
      many ? `วันนี้เช็คไว้ ${cols.length} คาบ` : 'เช็คไว้ 1 คาบ'),
    h('div', { style: { display: 'grid', gap: '8px' } },

      ...groups.map(g => h('button', {
        class: 'btn btn-ghost btn-block',
        onclick: () => { close(); enterCheck(dateISO, g.cols[0].period); }
      }, withIcon('edit', many ? `แก้ไขคาบ ${name(g)}` : 'แก้ไขการเช็คชื่อ'))),

      h('div', { class: 'sep' }, 'ลบ'),

      ...groups.map(g => h('button', {
        class: 'btn btn-danger btn-block',
        onclick: async () => {
          close();
          const label = many ? `คาบ ${name(g)} ของ ${fmtDate(dateISO)}` : fmtDate(dateISO);
          if (!await confirmBox('ลบการเช็คชื่อ?', `${label} จะถูกลบออกจากชีต และไม่ถูกนำไปคิดคะแนนอีก`, 'ลบ')) return;
          for (const c of g.cols) await deleteColumn(c.key);
          toast('ลบแล้ว', 'ok');
        }
      }, withIcon('trash', many ? `ลบคาบ ${name(g)}` : 'ลบการเช็คชื่อวันนี้'))),

      groups.length > 1 && h('button', {
        class: 'btn btn-danger btn-block',
        onclick: async () => {
          close();
          if (!await confirmBox('ลบทั้งวัน?', `ทั้ง ${cols.length} คาบของ ${fmtDate(dateISO)} จะถูกลบ`, 'ลบทั้งวัน')) return;
          for (const c of cols) await deleteColumn(c.key);
          toast(`ลบ ${cols.length} คาบแล้ว`, 'ok');
        }
      }, withIcon('trash', `ลบทั้งวัน (${cols.length} คาบ)`))
    )
  ));
}

// ── หน้ากำลังเช็ค ───────────────────────────────────────────

function checkScreen() {
  const { cls, available, choices, linked, key, st } = resolve();
  bindKeys();
  const total = cls.students.length;
  const done = total - st.blank;
  const odd = st['ส'] + st['ล'] + st['ข'];
  const shown = ui.onlyBlank
    ? cls.students.filter(s => !ATT_CODES.includes(String(getCell(key, s.sid) || '')))
    : cls.students;

  return h('div', { class: 'page' },

    // ── PC: บริบทของหน้าเป็นการ์ดขาว (มือถืออยู่ในแถบเข้มด้านบนแล้ว) ──
    h('div', { class: 'ctxbar' },
      h('button', { class: 'ctx-step', 'aria-label': 'วันก่อนหน้า', onclick: () => stepDay(-1) }, icon('back')),
      h('div', null,
        h('div', { class: 'ctx-title' }, fmtDayFull(ui.date)),
        h('div', { class: 'ctx-sub' },
          // คาบคู่ต้องบอกว่าเช็คครั้งนี้ลงกี่คาบ — ตัวเลือกคาบบอกแค่ "3–4" ซึ่งอาจไม่มีให้เห็นถ้าวันนั้นมีคาบเดียว
          (linked.length > 1 ? `คาบ ${periodText(linked)} · เช็คครั้งเดียวลงทั้ง ${linked.length} คาบ · ` : '') +
          // บอกว่าเช็คครั้งนี้ไปลงช่องไหนของ SGS — เดิม "คะแนนช่วงก่อนกลางภาค" อ่านแล้วงงในหน้าเช็คชื่อ
          (halfOf(ui.date) === 1 ? 'นับเข้าช่อง 3 · เข้าเรียนก่อนกลางภาค' : 'นับเข้าช่อง 12 · เข้าเรียนหลังกลางภาค'))),
      h('button', { class: 'ctx-step', 'aria-label': 'วันถัดไป', onclick: () => stepDay(1) }, icon('next')),

      h('div', { class: 'ph-chips', style: { marginTop: '0', gap: '6px' } },
        choices.length > 1 && h('label', { class: 'pickbox' },
          h('span', null, 'คาบ'),
          h('select', {
            'aria-label': 'เลือกคาบเรียน',
            onchange: (e) => { ui.period = Number(e.target.value); ui.onlyBlank = false; emit(); }
          }, choiceOptions(choices, t => t))),
        h('button', { class: 'chip', onclick: () => addPeriod(available, ui.date) }, withIcon('plus', 'เพิ่มคาบ'))),

      h('div', { class: 'ctx-end' },
        h('span', { class: 'tnum', 'data-t': 'done', style: { fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' } },
          `เช็คแล้ว ${done}/${total}`),
        h('button', { class: 'btn btn-sm mark-rest', hidden: !st.blank, onclick: () => markRest(key) },
          withIcon('check', h('span', { 'data-t': 'rest' }, restLabel(st.blank, total)))),
        h('button', { class: 'icon-btn', 'aria-label': 'ตัวเลือกเพิ่มเติม', onclick: () => openMenu(available, key) }, icon('more')))
    ),

    // มือถือ: ซ่อนไว้จนกว่าจะแตะไอคอนค้นหาบนแถบหัว (หรือมีคำค้นค้างอยู่) · PC เห็นตลอด
    h('div', { class: 'find-row' + (findOpen() ? '' : ' m-collapsed') }, searchBox(), h('button', {
      class: 'dice-btn pc-only', 'aria-label': 'สุ่มเรียกชื่อ', title: 'สุ่มเรียกชื่อ',
      onclick: () => openPicker(key)
    }, icon('shuffle'))),
    h('div', { class: 'kbd-hint pc-only-block' },
      'ใช้แป้นพิมพ์ได้: ', h('kbd', null, '1'), ' มา ', h('kbd', null, '2'), ' สาย ',
      h('kbd', null, '3'), ' ลา ', h('kbd', null, '4'), ' ขาด · ', h('kbd', null, '↑'), h('kbd', null, '↓'), ' เลื่อนคน · ',
      h('kbd', null, '/'), ' ค้นหา · ', h('kbd', null, 'Ctrl'), '+', h('kbd', null, 'Z'), ' เลิกทำ'),

    // ── แถวกรอง + ตัวนับ (ตามดีไซน์ วางอยู่เหนือรายชื่อ) ──
    h('div', { class: 'filter-row', style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
      h('button', {
        class: 'chip', 'data-on': ui.onlyBlank ? '0' : '1',
        onclick: () => { ui.onlyBlank = false; emit(); }
      }, `ทั้งหมด ${total}`),
      h('button', {
        class: 'chip', 'data-on': ui.onlyBlank ? '1' : '0',
        onclick: () => { ui.onlyBlank = st.blank > 0 ? !ui.onlyBlank : false; emit(); }
      }, h('span', { 'data-t': 'blank' }, `ยังว่าง ${st.blank}`)),
      // ตัวนับเฉย ๆ — เดิมหน้าตาเป็นชิปเหมือนปุ่มข้าง ๆ แต่กดแล้วไม่มีอะไรเกิดขึ้น
      h('span', { class: 'filter-count' }, h('span', { 'data-t': 'odd' }, `ไม่ปกติ ${odd}`)),
      h('div', { class: 'tally', style: { marginLeft: 'auto' } },
        h('b', { class: 't-ok', 'data-t': 'ม' }, `มา ${st['ม']}`),
        h('b', { class: 't-late', 'data-t': 'ส' }, `สาย ${st['ส']}`),
        h('b', { class: 't-leave', 'data-t': 'ล' }, `ลา ${st['ล']}`),
        h('b', { class: 't-miss', 'data-t': 'ข' }, `ขาด ${st['ข']}`))
    ),

    h('div', { class: 'att-list', 'data-key': key },
      shown.length
        ? shown.map(s => studentRow(s, key))
        : h('div', { class: 'card empty', style: { padding: '26px' } },
            h('div', { class: 'empty-icon ok' }, icon('check')), 'เช็คครบแล้ว')),
    h('div', {
      class: 'card empty att-nomatch',
      hidden: !ui.q.trim() || shown.some(s => matchStudent(s, ui.q))
    }, 'ไม่พบนักเรียนที่ค้นหา'),

    h('div', { class: 'done-bar' },
      h('div', { class: 'done-note' },
        'บันทึกอัตโนมัติทุกครั้งที่แตะ · ออฟไลน์ก็เช็คได้ ระบบส่งให้เมื่อมีเน็ต'),
      h('button', {
        class: 'btn btn-solid', 'data-t': 'finish',
        onclick: () => finishCheck(key)
      }, finishLabel()))
  );
}

/**
 * จบการเช็ค — กลับหน้าแรกพร้อมยอดของคาบนี้
 * เดิมตกไปหน้ารายการประวัติ ซึ่งไม่ใช่ที่ที่ครูอยากไปต่อ และไม่มีอะไรบอกว่าเช็คได้เท่าไร
 * ครั้งหน้าที่เข้ามาเริ่มที่วันนี้เสมอ (ไม่ค้างวันที่เพิ่งเช็คย้อนหลัง)
 */
function finishCheck(key) {
  const st = attStats(state.cls, key);
  const when = isToday(ui.date) ? 'วันนี้' : fmtDate(ui.date);
  const saved = finishLabel().includes('ในเครื่อง') ? 'เก็บไว้ในเครื่อง ส่งเมื่อมีเน็ต' : 'บันทึกแล้ว';
  toast(`เช็คชื่อ${when}เสร็จ · มา ${st['ม']} สาย ${st['ส']} ลา ${st['ล']} ขาด ${st['ข']}` +
    (st.blank ? ` · ยังว่าง ${st.blank}` : '') + ` · ${saved}`, 'ok', 4200);
  ui.mode = 'check'; ui.date = todayISO(); ui.period = 1; ui.pending = null;
  ui.onlyBlank = false; ui.q = ''; ui.findOpen = false;
  go('home');
}

function studentRow(s, key) {
  const cur = String(getCell(key, s.sid) || '');
  return h('div', { class: 'stu-row', hidden: !matchStudent(s, ui.q), 'data-sid': s.sid },
    h('div', { style: { flex: '1', minWidth: '0' } },
      h('div', { class: 'stu-name' }, s.name || '—'),
      h('div', { class: 'stu-sid' }, `เลขที่ ${s.no}${s.sid ? ' · ' + s.sid : ''}`)),
    // กลุ่มปุ่มบอกชื่อคน + aria-pressed บอกว่าตอนนี้เลือกอะไรอยู่ — เดิมโปรแกรมอ่านหน้าจออ่านแค่
    // "มา ปุ่ม · สาย ปุ่ม" ทุกแถวเหมือนกัน ไม่รู้ว่าเป็นของใคร และไม่รู้ว่าเช็คไปแล้วหรือยัง
    h('div', { class: 'att-group', role: 'group', 'aria-label': `เช็คชื่อ ${s.name || 'เลขที่ ' + s.no}` },
      ATT_CODES.map(code => h('button', {
        class: 'att-btn', 'data-code': code, 'data-on': cur === code ? '1' : '0',
        'aria-pressed': cur === code ? 'true' : 'false',
        title: ATT_NAMES[code], 'aria-label': ATT_NAMES[code],
        onclick: (e) => {
          const now = String(getCell(key, s.sid) || '');
          markRow(e.currentTarget.parentElement, key, s.sid, now === code ? '' : code);
          buzz();
          // แตะซ้ำ = ล้างค่า — แตะพลาดตอนถือมือเดียวแล้วค่าหาย จึงมีเลิกทำให้กดคืน
          if (now === code) toast(`ล้างแล้ว · ${s.name || 'เลขที่ ' + s.no}`, '', 3000, undoAction());
        }
      }, code))
    )
  );
}

/** ตั้งค่าเช็คชื่อของคนหนึ่ง แล้วอัปเดตปุ่มในแถวนั้นตรง ๆ (ไม่วาดหน้าใหม่ โฟกัสจึงไม่หลุด) */
function markRow(group, key, sid, value) {
  writeAtt(key, [{ sid, value }], { quiet: true });
  [...group.children].forEach(b => {
    const on = b.dataset.code === value;
    b.dataset.on = on ? '1' : '0';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  refreshStats(key);
}

/**
 * เช็คชื่อด้วยแป้นพิมพ์ (PC)
 *
 * 1–4 (หรือ ม ส ล ข) = ตั้งค่าคนที่โฟกัสอยู่ แล้วไปคนถัดไป · ↑ ↓ = เลื่อนคน
 * ยังไม่ได้โฟกัสแถวไหน = เริ่มที่คนแรกที่ยังว่าง
 * ใช้ e.code ไม่ใช่ e.key — แป้นไทยแถวตัวเลขพิมพ์ออกมาเป็น ๅ / - ภ ไม่ใช่ 1 2 3 4
 * กดซ้ำค่าเดิมไม่ล้างค่า (ต่างจากแตะปุ่ม) — ไล่กดรัว ๆ แล้วพลาดไปล้างของคนอื่นไม่ได้
 */
const KEY_CODES = { Digit1: 'ม', Digit2: 'ส', Digit3: 'ล', Digit4: 'ข', Numpad1: 'ม', Numpad2: 'ส', Numpad3: 'ล', Numpad4: 'ข' };

function onAttKey(e) {
  if (ui.mode !== 'check' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const list = document.querySelector('.att-list');
  if (!list || document.querySelector('.modal-back')) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;

  const code = KEY_CODES[e.code] || (ATT_CODES.includes(e.key) ? e.key : null);
  const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!code && !move) return;

  const rows = [...list.querySelectorAll('.stu-row')].filter(r => !r.hidden);
  if (!rows.length) return;
  let row = t && t.closest ? t.closest('.att-list .stu-row') : null;
  if (!row) {
    if (move) row = rows[0];
    else row = rows.find(r => !r.querySelector('.att-btn[data-on="1"]')) || null;
    if (!row) return;
    if (move) { e.preventDefault(); focusRow(row, null); return; }
  }
  e.preventDefault();

  if (code) {
    const key = list.dataset.key;
    markRow(row.querySelector('.att-group'), key, row.dataset.sid, code);
    buzz();
  }
  const i = rows.indexOf(row);
  const next = rows[i + (move || 1)];
  if (next) focusRow(next, code || t?.dataset?.code);
  else if (code) focusRow(row, code);
}

/** โฟกัสปุ่มในแถว — ปุ่มที่ตรงกับค่าล่าสุด หรือปุ่ม "มา" */
function focusRow(row, code) {
  const btn = row.querySelector(`.att-btn[data-code="${code || 'ม'}"]`) || row.querySelector('.att-btn');
  btn?.focus();
  btn?.scrollIntoView({ block: 'nearest' });
}

let keysOn = false;
function bindKeys() {
  if (keysOn) return;
  keysOn = true;
  document.addEventListener('keydown', onAttKey);
}

/**
 * ช่องค้นหาชื่อ/เลขที่
 *
 * ห้องละ 40 คน ครูที่ถือใบลา/รายชื่อคนมาสายต้องเลื่อนหาทีละคน
 * กรองโดยซ่อนแถวที่มีอยู่แล้ว ไม่วาดหน้าใหม่ — วาดใหม่แล้วแป้นพิมพ์มือถือจะหุบทุกตัวอักษร
 */
function searchBox() {
  const input = h('input', {
    type: 'search', value: ui.q, placeholder: 'ค้นหาชื่อ หรือเลขที่',
    'aria-label': 'ค้นหานักเรียน', enterkeyhint: 'search', autocomplete: 'off',
    oninput: (e) => { ui.q = e.target.value; applySearch(); }
  });
  const clearBtn = h('button', {
    class: 'find-clear', 'aria-label': 'ล้างคำค้น', hidden: !ui.q,
    onclick: () => { ui.q = ''; input.value = ''; applySearch(); input.focus(); }
  }, icon('close'));
  return h('label', { class: 'find-box' }, icon('search'), input, clearBtn);
}

/** ช่องค้นหาบนมือถือโผล่ไหม — มีคำค้นค้างอยู่ก็ต้องเห็น ไม่งั้นรายชื่อถูกกรองโดยไม่รู้ตัว */
const findOpen = () => ui.findOpen || !!ui.q.trim();

function toggleFind() {
  if (findOpen()) { ui.findOpen = false; ui.q = ''; emit(); return; }
  ui.findOpen = true;
  emit();
  requestAnimationFrame(() => document.querySelector('.find-row input')?.focus());
}

function applySearch() {
  const bySid = new Map(state.cls.students.map(s => [String(s.sid), s]));
  let shown = 0;
  document.querySelectorAll('.att-list .stu-row').forEach(row => {
    const s = bySid.get(row.dataset.sid);
    const ok = !s || matchStudent(s, ui.q);
    row.hidden = !ok;
    if (ok) shown++;
  });
  const none = document.querySelector('.att-nomatch');
  if (none) none.hidden = shown > 0 || !ui.q.trim();
  const clr = document.querySelector('.find-box .find-clear');
  if (clr) clr.hidden = !ui.q;
}

/**
 * สั่นสั้น ๆ ตอนแตะปุ่มเช็คชื่อ — ครูเช็คเร็ว ๆ มักไม่ได้มองจอทุกครั้งที่กด
 * ได้เฉพาะมือถือ Android (iPhone ที่เปิดผ่านเว็บไม่รองรับ เครื่องที่ไม่รองรับก็แค่เงียบไป)
 */
function buzz() {
  try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* ไม่รองรับ */ }
}

/* คนที่สุ่มไปแล้วในรอบนี้ — ไม่ให้ซ้ำจนกว่าจะครบทุกคน (ปิดแอปแล้วเริ่มนับใหม่) */
const picked = new Map();   // classId → Set(sid)

/**
 * สุ่มเรียกชื่อ — ข้ามคนที่ขาด/ลาในคาบที่เปิดอยู่ และไม่สุ่มซ้ำคนเดิมจนกว่าจะครบรอบ
 */
function openPicker(key) {
  const cls = state.cls;
  const away = (s) => ['ข', 'ล'].includes(String(getCell(key, s.sid) || ''));
  const pool = cls.students.filter(s => !away(s));
  if (!pool.length) return toast('ไม่มีนักเรียนให้สุ่ม', 'err');

  const id = state.classId;
  if (!picked.has(id)) picked.set(id, new Set());
  const seen = picked.get(id);

  modal((close) => {
    const name = h('div', { class: 'pick-name' });
    const sub = h('div', { class: 'pick-sub' });
    const left = h('div', { class: 'hint', style: { textAlign: 'center' } });

    const roll = () => {
      let fresh = pool.filter(s => !seen.has(s.sid));
      if (!fresh.length) { seen.clear(); fresh = pool; }
      const s = fresh[Math.floor(Math.random() * fresh.length)];
      seen.add(s.sid);
      name.textContent = s.name || '—';
      sub.textContent = `เลขที่ ${s.no}`;
      const n = pool.filter(x => !seen.has(x.sid)).length;
      left.textContent = n ? `เหลือ ${n} คนที่ยังไม่ถูกเรียกรอบนี้` : 'ครบทุกคนแล้ว — กดอีกครั้งเริ่มรอบใหม่';
      buzz();
    };
    roll();

    return h('div', null,
      h('h2', null, 'สุ่มเรียกชื่อ'),
      h('div', { class: 'pick-card' }, sub, name),
      left,
      h('div', { class: 'hint', style: { textAlign: 'center', marginBottom: '12px' } },
        'ไม่สุ่มคนที่ขาด/ลาในคาบนี้ · ไม่ซ้ำคนเดิมจนกว่าจะครบทุกคน'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn btn-ghost', style: { flex: '1' }, onclick: close }, 'ปิด'),
        h('button', { class: 'btn', style: { flex: '2' }, onclick: roll }, 'สุ่มคนต่อไป')));
  });
}

// ── เมนู ⋯ เก็บของที่ไม่ค่อยได้ใช้ ──────────────────────────

function openMenu(available, key) {
  const exists = state.cls.columns.some(c => c.key === key);
  const half = halfOf(ui.date);
  const midSet = /^\d{4}-\d{2}-\d{2}$/.test(String(state.config.mid_date || '').trim());

  modal((close) => h('div', null,
    h('h2', null, fmtDayFull(ui.date)),
    // จัดกลุ่ม: ในห้อง · คาบและวัน · ช่วงคะแนน · ลบอยู่ท้ายสุด — เดิมเรียง 8 อย่างติดกันไม่มีหัวข้อ
    h('div', { class: 'menu-list' },
      h('div', { class: 'menu-sep' }, 'ในห้อง'),

      // มือถือย้ายปุ่มนี้ออกจากข้างช่องค้นหามาไว้ที่นี่ (ผู้ใช้เลือก 2026-10-14) · PC ยังมีไอคอนข้างช่องค้นหา
      // PC มีปุ่มลูกเต๋าข้างช่องค้นหาอยู่แล้ว — ซ่อนในเมนูไม่ให้ซ้ำ
      h('button', {
        class: 'btn btn-ghost btn-block pc-hide',
        onclick: () => { close(); openPicker(key); }
      }, withIcon('shuffle', 'สุ่มเรียกชื่อ')),

      h('button', {
        class: 'btn btn-ghost btn-block',
        onclick: () => { close(); printBlankSheet(); }
      }, withIcon('printer', 'พิมพ์ใบเช็คชื่อเปล่า')),

      h('div', { class: 'menu-sep' }, 'คาบและวัน'),
      // PC มีชิป "+ เพิ่มคาบ" บนแถบหัวอยู่แล้ว
      h('button', {
        class: 'btn btn-ghost btn-block pc-hide',
        onclick: () => { close(); addPeriod(available, ui.date); }
      }, withIcon('plus', 'เพิ่มคาบของวันนี้')),

      // บน PC ไม่มีปุ่มปฏิทินบนแถบหัวแบบมือถือ ทางเข้าหน้าประวัติจึงต้องอยู่ในเมนูนี้ด้วย
      h('button', {
        class: 'btn btn-ghost btn-block',
        onclick: () => { close(); ui.mode = 'list'; emit(); }
      }, withIcon('calendar', 'ประวัติการเช็ค / เลือกวันอื่น')),

      h('div', { class: 'menu-sep' }, 'ช่วงคะแนน'),
      h('div', { style: { fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' } },
        `ตอนนี้: ${half === 1 ? 'ก่อนกลางภาค' : 'หลังกลางภาค'}`,
        midSet ? ' (คำนวณจากวันสอบกลางภาค)' : ' · ยังไม่ได้ตั้งวันสอบกลางภาค'),
      h('div', { class: 'btn-row' },
        h('button', {
          class: 'chip', 'data-on': half === 1 ? '1' : '0', style: { flex: '1' },
          onclick: () => { ui.halfOverride = 1; close(); emit(); }
        }, 'ก่อนกลางภาค'),
        h('button', {
          class: 'chip', 'data-on': half === 2 ? '1' : '0', style: { flex: '1' },
          onclick: () => { ui.halfOverride = 2; close(); emit(); }
        }, 'หลังกลางภาค')),
      !midSet && h('button', {
        class: 'btn btn-soft btn-block btn-sm',
        onclick: () => { close(); go('settings'); }
      }, withIcon('gear', 'ไปตั้งวันสอบกลางภาค (ตั้งครั้งเดียวจบ)')),

      exists && h('div', { class: 'menu-sep' }, 'ลบ'),
      exists && h('button', {
        class: 'btn btn-danger btn-block',
        onclick: async () => {
          close();
          // คาบคู่ลบทั้งชุด — เช็คครั้งเดียวลงหลายคาบ ลบก็ต้องหายทุกคาบ ไม่งั้นคาบหลังค้างอยู่ในชีตเงียบ ๆ
          const keys = linkedKeys(key).filter(k => state.cls.columns.some(c => c.key === k));
          const ps = keys.map(k => colSpecFromKey(k).period);
          const lbl = available.length > 1 || ps.length > 1 ? `คาบ ${periodText(ps)} ของ${fmtDate(ui.date)}` : fmtDate(ui.date);
          if (!await confirmBox('ลบการเช็คชื่อ?', `ข้อมูลของ ${lbl} จะหายไป`, 'ลบ')) return;
          // เก็บของเดิมไว้ให้กดเลิกทำได้ — เดิมลบแล้วหายเลย ทั้งที่การลบคาบเกิดจากกดพลาดได้ง่าย
          const was = keys.map(k => [k, { ...(state.cls.values[k] || {}) }]);
          const at = { date: ui.date, period: ui.period };
          for (const k of keys) await deleteColumn(k);
          ui.period = 1; ui.mode = 'list'; emit();
          toast('ลบแล้ว', 'ok', 6000, {
            label: 'เลิกทำ',
            onclick: () => {
              const cells = [];
              for (const [k, vals] of was) {
                ensureColumn(colSpecFromKey(k), { quiet: true });
                for (const [sid, value] of Object.entries(vals)) cells.push({ key: k, sid, value });
              }
              if (cells.length) setCells(cells, { quiet: true, record: false });
              enterCheck(at.date, at.period);
              toast('กู้คืนแล้ว', 'ok');
            }
          });
        }
      }, withIcon('trash', 'ลบการเช็คครั้งนี้'))
    )
  ));
}

/**
 * ใบเช็คชื่อเปล่าสำหรับพิมพ์ — สำรองไว้ตอนเน็ตล่ม/มือถือแบตหมด หรือให้ครูสอนแทนใช้
 * กระดาษแนวนอน ช่องวันที่ว่าง 15 ช่องให้เขียนเอง แล้วค่อยมากรอกลงแอปทีหลัง
 */
function printBlankSheet() {
  const cls = state.cls;
  const meta = cls.meta;
  const room = [meta.grade, meta.room].filter(Boolean).join('/');
  const cfg = state.config || {};
  const N = 15;
  const blanks = (tag) => Array.from({ length: N }, () => h(tag, { class: 'pg-day' }));

  printPage([
    h('div', { class: 'print-head' },
      h('b', null, `ใบเช็คชื่อ · ${room ? room + ' · ' : ''}${meta.subject}${meta.subjectCode ? ' (' + meta.subjectCode + ')' : ''}`),
      h('span', null, [`ภาคเรียนที่ ${cfg.term || '—'}/${cfg.year || '—'}`, cfg.teacher ? 'ครู ' + cfg.teacher : '']
        .filter(Boolean).join(' · '))),
    h('table', { class: 'print-grid' },
      h('thead', null,
        h('tr', null,
          h('th', { class: 'pg-no' }, 'เลขที่'),
          h('th', { class: 'pg-sid' }, 'เลขประจำตัว'),
          h('th', { class: 'pg-name' }, 'ชื่อ-นามสกุล'),
          blanks('th')),
        h('tr', { class: 'pg-sub' },
          h('th', { colspan: '3', style: { textAlign: 'right' } }, 'วันที่ / คาบ →'),
          blanks('th'))),
      h('tbody', null, cls.students.map(s => h('tr', null,
        h('td', { class: 'pg-no' }, s.no),
        h('td', { class: 'pg-sid' }, s.sid && !/^T\d+$/.test(s.sid) ? s.sid : ''),
        h('td', { class: 'pg-name' }, s.name || ''),
        blanks('td'))))),
    h('div', { class: 'print-foot' },
      h('span', null, 'ม = มา · ส = สาย · ล = ลา · ข = ขาด'),
      h('span', null, 'ลงชื่อ ................................................ ผู้เช็คชื่อ'))
  ], { title: `ใบเช็คชื่อ ${room} ${meta.subject}`, landscape: true });
}

function addPeriod(used, dateISO) {
  const next = used.length ? Math.max(...used) + 1 : 2;
  const inp = h('input', { type: 'number', min: '1', value: String(next) });
  modal((close) => {
    const ok = h('button', { class: 'btn btn-block' }, 'เพิ่มคาบ');
    ok.onclick = () => {
      const pn = Number(inp.value);
      if (!Number.isInteger(pn) || pn < 1) return toast('เลขคาบต้องเป็นจำนวนเต็มตั้งแต่ 1', 'err');
      if (used.includes(pn)) return toast(`คาบ ${pn} ของวันนี้มีอยู่แล้ว`, 'err');
      ui.pending = { date: dateISO, period: pn };
      close();
      enterCheck(dateISO, pn);
    };
    return h('div', null,
      h('h2', null, 'เพิ่มคาบของ ' + fmtDate(dateISO)),
      h('div', { class: 'field' }, h('label', null, 'คาบที่'), inp,
        h('div', { class: 'hint' },
          used.length ? 'วันนี้เช็คไปแล้ว: คาบ ' + used.join(', ') : 'วันนี้ยังไม่ได้เช็คคาบไหนเลย')),
      h('div', { class: 'hint', style: { marginBottom: '10px' } },
        'ใส่เลขคาบเท่าไหร่ก็ได้ ไม่จำกัด 10 · คาบจะถูกบันทึกเมื่อเริ่มเช็คคนแรก'),
      ok
    );
  });
}

// ── เขียนค่า / รีเฟรช ───────────────────────────────────────

/**
 * "ทุกคนมา" ใส่ ม ให้เฉพาะคนที่ยังว่าง — ไม่ทับ สาย/ลา/ขาด ที่ครูแตะไว้ก่อน
 *
 * ของเดิมเขียนทับทั้งห้อง: แตะคนสาย 1 คนแล้วกดปุ่มนี้ คนสายกลายเป็นมาเงียบ ๆ
 * ครูหลายคนแตะคนที่ไม่ปกติก่อนแล้วค่อยกด "ที่เหลือมา" ลำดับนี้ต้องปลอดภัย
 * อยากเปลี่ยนคนที่เช็คไปแล้ว ก็แตะที่คนนั้นตรง ๆ
 */
const isBlankAt = (key, sid) => !ATT_CODES.includes(String(getCell(key, sid) ?? '').trim());

function markRest(key) {
  const sids = state.cls.students.filter(s => isBlankAt(key, s.sid)).map(s => s.sid);
  if (!sids.length) return;
  writeAtt(key, sids.map(sid => ({ sid, value: 'ม' })));
  toast(sids.length >= state.cls.students.length
    ? 'ทำเครื่องหมาย "มา" ทั้งห้อง'
    : `ให้ "มา" อีก ${sids.length} คนที่ยังว่าง`, 'ok', 1400, undoAction());
}

/** ยังไม่มีใครถูกเช็ค = "ทุกคนมา" · เช็คไปบ้างแล้ว = บอกว่าจะใส่ให้กี่คน */
const restLabel = (blank, total) => (blank >= total ? 'ทุกคนมา' : `ที่เหลือมา · ${blank} คน`);

/** ป้ายปุ่มเสร็จสิ้น — ถ้ายังส่งขึ้นชีตไม่ได้ อย่าบอกว่า "บันทึกแล้ว" เฉย ๆ */
const finishLabel = () => (queue.size && (!navigator.onLine || queue.maxTries() > 0)
  ? 'เสร็จสิ้น · เก็บไว้ในเครื่องแล้ว'
  : 'เสร็จสิ้น · บันทึกแล้ว');

function colSpecFromKey(key) {
  const [, half, id] = key.split('|');
  const [d, p] = id.split('-');
  return {
    kind: 'ATT', half: Number(half),
    date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
    period: Number(p)
  };
}

/**
 * อัปเดตตัวเลขทุกจุดหลังแตะปุ่มหนึ่งครั้ง — ทำเองแทนการวาดหน้าใหม่ทั้งหน้า
 * เพราะรายชื่อ 40 คนวาดใหม่ทุกครั้งแล้วสะดุดตอนกดรัว
 */
function refreshStats(key) {
  const st = attStats(state.cls, key);
  const total = state.cls.students.length;
  const set = (sel, text) => { const el = document.querySelector(sel); if (el) el.textContent = text; };

  for (const [code, name] of Object.entries(ATT_NAMES)) {
    set(`[data-t="${code}"]`, `${name} ${st[code]}`);
  }
  set('[data-t="blank"]', `ยังว่าง ${st.blank}`);
  set('[data-t="odd"]', `ไม่ปกติ ${st['ส'] + st['ล'] + st['ข']}`);
  set('[data-t="done"]', `เช็คแล้ว ${total - st.blank}/${total}`);
  set('.pagehead .ph-badge', `${total - st.blank}/${total}`);

  const side = document.querySelector('.pagehead .ph-side');
  if (side && !ui.onlyBlank) side.textContent = st.blank > 0 ? `ยังว่าง ${st.blank}` : 'ครบแล้ว';

  for (const b of document.querySelectorAll('.mark-rest')) b.hidden = !st.blank;
  for (const el of document.querySelectorAll('[data-t="rest"]')) el.textContent = restLabel(st.blank, total);
  set('[data-t="finish"]', finishLabel());
}
