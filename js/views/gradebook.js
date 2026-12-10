/* สมุดคะแนน — ทั้งห้องในตารางเดียว เหมือนชีตที่ครูทำเอง
 *
 * แถว = นักเรียน · คอลัมน์ = ชิ้นงาน จัดกลุ่มตามช่อง SGS (งาน · สอบเก็บ · เข้าเรียน · กลาง/ปลายภาค)
 * ท้ายแต่ละกลุ่มมีช่อง "รวม" ที่คิดด้วยสูตรเดียวกับหน้าสรุป SGS (computeClass) ไม่มีสูตรแยก
 * ครึ่งเทอมที่ไม่ได้ดูอยู่ย่อเหลือแค่ช่องรวม ตารางจะได้ไม่กว้างเกินจอ
 *
 * แก้ในช่องได้เลย:
 *   งานส่ง  แตะ = วน ว่าง → ส่ง (เต็ม) → ส่งช้า → ว่าง · ช่องที่ได้ไม่เต็ม/สอบซ่อม แตะแล้วเปิดช่องพิมพ์แทน (กันวนทับคะแนน)
 *   ข้อสอบ  แตะ = เปิดช่องพิมพ์คะแนน
 *   แป้นพิมพ์  ลูกศรเลื่อนช่อง · พิมพ์ตัวเลข/Enter = แก้ · Space = วนสถานะงาน · Delete = ล้าง · Ctrl+Z = เลิกทำ (ของเดิมในแอป)
 * เขียนค่าแล้วแก้เฉพาะแถวนั้นในหน้าจอ ไม่วาดใหม่ทั้งหน้า — กดรัวได้ เคอร์เซอร์ไม่หลุด */

import { h, toast, nf } from '../dom.js';
import { icon } from '../icons.js';
import { state, settings, setCells } from '../state.js';
import { BUCKETS, bucketColumns, computeClass, parseWork, formatWork, blankMissCols, NOT_SUBMITTED } from '../score.js';

const gb = {
  half: null,     // ครึ่งที่กางอยู่ 1 · 2 · 'all' — null = เลือกให้เอง (มีงานหลังกลางภาคแล้วกางครึ่งหลัง)
  only: false,    // แสดงเฉพาะคนที่ต้องตาม
  focus: null     // { sid, key } ช่องที่เลือกอยู่ — คืนโฟกัสให้หลังหน้าวาดใหม่ (ซิงก์ · เลิกทำ)
};

const KIND_NAME = { WORK: 'งาน', QUIZ: 'สอบเก็บ', ATT: 'เข้าเรียน', MID: 'กลางภาค', FIN: 'ปลายภาค' };
const SLOT = { work1: '1', quiz1: '2', att1: '3', mid: 'กลาง', work2: '10', quiz2: '11', att2: '12', fin: 'ปลาย' };

const isExam = (col) => col.kind !== 'WORK';

/** ต้องตาม = มีงานไม่ส่ง/ขาดสอบ หรือเวลาเรียนไม่ถึงเกณฑ์ (มส) */
const needsChase = (r) => r.missN > 0 || r.grade === 'มส';

function autoHalf(byBucket) {
  return ['work2', 'quiz2', 'fin'].some(id => byBucket[id].length) ? 2 : 1;
}

/**
 * คอลัมน์ทั้งหมดของตาราง เรียงซ้ายไปขวา
 * { type: 'item', col, b } = ชิ้นงานที่แก้ได้ · { type: 'sum', b } = ช่องรวมของถัง
 */
function layout(byBucket, half, S) {
  const out = [];
  for (const b of BUCKETS) {
    const cols = byBucket[b.id];
    const open = half === 'all' || half === b.half;
    if (open && b.kind !== 'ATT') {
      for (const col of cols) out.push({ type: 'item', col, b });
    }
    // กลางภาค/ปลายภาคที่มีช่องเดียวและเต็มเท่าน้ำหนัก — ช่องรวมคือเลขเดียวกัน ไม่ต้องซ้ำ
    const same = open && (b.kind === 'MID' || b.kind === 'FIN') && cols.length === 1
      && Number(cols[0].max) === Number(S.weight[b.id]);
    if (!same) out.push({ type: 'sum', b, open });
  }
  return out;
}

// ── หน้าตาในช่อง ────────────────────────────────────────────

/** เนื้อในช่องชิ้นงาน + คำอ่านสำหรับโปรแกรมอ่านหน้าจอ */
function cellFace(col, raw, blankMiss) {
  const w = parseWork(raw);
  const full = Number(w.score) === Number(col.max);
  if (w.status === 'none') {
    return { tone: blankMiss && !isExam(col) ? 'gap' : '', node: '', say: isExam(col) ? 'ยังไม่ได้กรอก' : 'ยังไม่ส่ง' };
  }
  if (w.status === 'miss') {
    return { tone: 'miss', node: isExam(col) ? 'ขาด' : 'x', say: isExam(col) ? 'ขาดสอบ' : 'ไม่ส่ง' };
  }
  if (w.retake) {
    return { tone: '', node: [nf(w.score), h('sup', null, 'ซ')], say: `สอบซ่อม ได้ ${nf(w.score)}` };
  }
  if (w.status === 'late') {
    return { tone: 'late', node: full ? 'ช้า' : nf(w.score), say: `ส่งช้า ได้ ${nf(w.score)} จาก ${col.max}` };
  }
  if (!isExam(col) && full) return { tone: 'ok', node: icon('check'), say: `ส่งแล้ว ได้เต็ม ${col.max}` };
  return { tone: '', node: nf(w.score), say: `ได้ ${nf(w.score)} จาก ${col.max}` };
}

/** ชื่อ / นามสกุล แยกกัน — จอแคบแสดงแค่ชื่อต้น (คนในห้องเดียวกันชื่อซ้ำยังมีเลขที่กำกับ) */
function nameParts(full) {
  const s = String(full || '').trim();
  const i = s.indexOf(' ');
  if (i < 0) return s;
  return [h('span', { class: 'gb-first' }, s.slice(0, i)), h('span', { class: 'gb-last' }, s.slice(i))];
}

const sumText = (r, id) => (r['_has_' + id] ? nf(r[id]) : '—');

/** ตัวนับท้ายคอลัมน์: งาน = ส่งแล้วกี่คน · ข้อสอบ = กรอกแล้วกี่คน */
function colCount(col) {
  const vals = state.cls.values[col.key] || {};
  const n = state.cls.students.filter(s => {
    const st = parseWork(vals[s.sid]).status;
    return isExam(col) ? st === 'ok' : (st === 'ok' || st === 'late');
  }).length;
  return `${n}/${state.cls.students.length}`;
}

function sumAvg(rows, id) {
  const has = rows.filter(r => r['_has_' + id]);
  return has.length ? nf(Math.round(has.reduce((a, r) => a + r[id], 0) / has.length * 10) / 10) : '';
}

// ── ตาราง ──────────────────────────────────────────────────

/**
 * @param opts.openItem (col) => void — เปิดหน้ากรอกรายชิ้นของงานนั้น (กดที่หัวคอลัมน์)
 */
export function gradebook({ openItem } = {}) {
  const cls = state.cls;
  const S = settings();
  const byBucket = bucketColumns(cls);
  for (const id in byBucket) byBucket[id].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const half = gb.half || autoHalf(byBucket);
  const lay = layout(byBucket, half, S);
  const items = lay.filter(x => x.type === 'item');
  let rows = computeClass(cls, S);
  let missCols = blankMissCols(cls);
  const chaseN = rows.filter(needsChase).length;
  const shown = gb.only ? rows.filter(needsChase) : rows;

  const wrap = h('div', { class: 'tablewrap gb-wrap' });
  const table = h('table', { class: 'grid gb', 'aria-label': 'สมุดคะแนนทั้งห้อง' });

  // ── หัวตาราง 2 แถว: กลุ่มถัง · ชิ้นงาน ──
  const groups = [];
  for (const x of lay) {
    const last = groups[groups.length - 1];
    if (last && last.b.id === x.b.id) last.n++;
    else groups.push({ b: x.b, n: 1, open: x.type === 'item' || x.open });
  }
  const groupTh = (g) => {
    const exam = g.b.kind === 'MID' || g.b.kind === 'FIN';
    const label = exam ? KIND_NAME[g.b.kind] : `${KIND_NAME[g.b.kind]} · ช่อง ${SLOT[g.b.id]}`;
    return h('th', {
      colspan: g.n, scope: 'colgroup',
      class: 'gb-g ' + (exam ? 'h1' : 'h4') + (g.b.half === 2 ? ' gb-g2' : '')
    }, g.n === 1 && !g.open ? SLOT[g.b.id] : label);
  };

  const headTh = (x) => {
    if (x.type === 'sum') {
      const w = S.weight[x.b.id];
      return h('th', { class: 'gb-sum', scope: 'col', title: `${x.b.label} ${x.b.sgs} · เต็ม ${w}` },
        h('div', { class: 'gb-h' }, x.open ? 'รวม' : KIND_NAME[x.b.kind]),
        h('div', { class: 'gb-hs' }, `/${w}`));
    }
    const c = x.col;
    return h('th', { scope: 'col', class: 'gb-item' },
      h('button', {
        class: 'gb-hbtn', title: `${c.label} · เต็ม ${c.max} · แตะเพื่อเปิดหน้ากรอกของชิ้นนี้`,
        'aria-label': `${c.label} เต็ม ${c.max} · เปิดหน้ากรอก`,
        onclick: () => openItem && openItem(c)
      },
        h('div', { class: 'gb-h' }, c.label),
        h('div', { class: 'gb-hs' }, `/${c.max}`)));
  };

  table.append(h('thead', null,
    h('tr', { class: 'group' },
      h('th', { class: 'sticky-l c-no', rowspan: 2 }, '#'),
      h('th', { class: 'sticky-l c-name', rowspan: 2 }, 'ชื่อ'),
      groups.map(groupTh),
      h('th', { class: 'h1 gb-total', rowspan: 2 }, 'รวม')),
    h('tr', { class: 'gb-sub' }, lay.map(headTh))));

  // ── แถวนักเรียน ──
  const tbody = h('tbody');
  const rowOf = {};   // sid → <tr>

  const itemCell = (r, x, ri, ci) => {
    const c = x.col;
    const raw = (cls.values[c.key] || {})[r.sid];
    const f = cellFace(c, raw, missCols[c.key]);
    const btn = h('button', {
      class: 'gb-c', 'data-tone': f.tone, tabindex: '-1',
      'data-r': ri, 'data-c': ci, 'data-sid': r.sid, 'data-key': c.key,
      'aria-label': `${r.name} · ${c.label} · ${f.say}`
    }, f.node);
    return h('td', { class: 'gb-td' }, btn);
  };

  const sumCell = (r, x) => h('td', { class: 'gb-sumtd', 'data-b': x.b.id }, sumText(r, x.b.id));

  shown.forEach((r, ri) => {
    let ci = 0;
    const tr = h('tr', { 'data-sid': r.sid, class: needsChase(r) ? 'gb-chase' : '' },
      h('td', { class: 'sticky-l c-no num' }, r.no),
      h('td', { class: 'sticky-l c-name', title: r.flag || null },
        // มือถือซ่อนคอลัมน์ # และนามสกุล (ดู CSS) — เลขที่ย้ายมาอยู่หน้าชื่อ ให้ช่องงานได้จอมากขึ้น
        h('span', { class: 'gb-no' }, r.no),
        h('span', { class: 'gb-name' }, nameParts(r.name)),
        r.grade === 'มส' && h('span', { class: 'badge r gb-badge' }, 'มส')),
      lay.map(x => (x.type === 'item' ? itemCell(r, x, ri, ci++) : sumCell(r, x))),
      h('td', { class: 'gb-totaltd', 'data-total': '1' }, r.dataN ? nf(r.total) : '—'));
    rowOf[r.sid] = tr;
    tbody.append(tr);
  });
  table.append(tbody);

  // ── แถวท้าย: ส่งแล้วกี่คน / ค่าเฉลี่ยของช่องรวม ──
  const foot = h('tr', null,
    h('th', { class: 'sticky-l c-no' }),
    h('th', { class: 'sticky-l c-name gb-foot-lbl' }, 'ส่งแล้ว · เฉลี่ย'),
    lay.map(x => (x.type === 'item'
      ? h('td', { class: 'gb-cnt', 'data-cnt': x.col.key }, colCount(x.col))
      : h('td', { class: 'gb-cnt gb-avg', 'data-avg': x.b.id }, sumAvg(rows, x.b.id)))),
    h('td', { class: 'gb-cnt' }));
  table.append(h('tfoot', null, foot));
  wrap.append(table);

  // ── แก้ค่าแล้วอัปเดตเฉพาะส่วนที่เกี่ยว ──
  function refresh(sid, key) {
    rows = computeClass(cls, S);
    missCols = blankMissCols(cls);
    const r = rows.find(x => x.sid === sid);
    const tr = rowOf[sid];
    if (!r || !tr) return;
    tr.classList.toggle('gb-chase', needsChase(r));
    // ช่องงานในแถวนี้ (งานชิ้นแรกที่ถูกตรวจทำให้ช่องว่างของทุกคนกลายเป็น "ไม่ส่ง" — อัปเดตทั้งคอลัมน์)
    const btns = key ? wrap.querySelectorAll(`.gb-c[data-key="${CSS.escape(key)}"]`) : [];
    for (const b of btns) paintCell(b);
    for (const b of tr.querySelectorAll('.gb-c')) paintCell(b);
    for (const td of tr.querySelectorAll('[data-b]')) td.textContent = sumText(r, td.dataset.b);
    tr.querySelector('[data-total]').textContent = r.dataN ? nf(r.total) : '—';
    const cnt = key && wrap.querySelector(`[data-cnt="${CSS.escape(key)}"]`);
    const col = key && items.find(x => x.col.key === key);
    if (cnt && col) cnt.textContent = colCount(col.col);
    for (const td of wrap.querySelectorAll('[data-avg]')) td.textContent = sumAvg(rows, td.dataset.avg);
    // แถวอื่นที่ได้รับผลจากช่องว่าง→ไม่ส่ง เปลี่ยนสถานะ "ต้องตาม" ด้วย
    for (const rr of rows) rowOf[rr.sid]?.classList.toggle('gb-chase', needsChase(rr));
  }

  function paintCell(btn) {
    const col = items.find(x => x.col.key === btn.dataset.key)?.col;
    if (!col) return;
    const raw = (cls.values[col.key] || {})[btn.dataset.sid];
    const f = cellFace(col, raw, missCols[col.key]);
    btn.dataset.tone = f.tone;
    btn.replaceChildren(...[].concat(f.node).filter(n => n !== ''));
    const name = rows.find(x => x.sid === btn.dataset.sid)?.name || '';
    btn.setAttribute('aria-label', `${name} · ${col.label} · ${f.say}`);
  }

  function write(btn, value) {
    const { sid, key } = btn.dataset;
    setCells([{ key, sid, value }], { quiet: true });
    refresh(sid, key);
  }

  const colOfBtn = (btn) => items.find(x => x.col.key === btn.dataset.key)?.col;

  /** แตะ/Space ที่ช่องงาน: ว่าง → ส่ง → ช้า → ว่าง · ที่เหลือเปิดช่องพิมพ์ */
  function tap(btn) {
    const col = colOfBtn(btn);
    if (!col) return;
    const w = parseWork((cls.values[col.key] || {})[btn.dataset.sid]);
    const full = Number(w.score) === Number(col.max);
    if (isExam(col) || w.retake || ((w.status === 'ok' || w.status === 'late') && !full)) return edit(btn);
    if (w.status === 'none' || w.status === 'miss') return write(btn, col.max);
    if (w.status === 'ok') return write(btn, formatWork('late', col.max));
    return write(btn, '');
  }

  /** ช่องพิมพ์ทับบนช่อง — Enter/ลูกศรล่าง = บันทึกแล้วลงคนถัดไป · Tab = ไปขวา · Esc = ยกเลิก */
  function edit(btn, first) {
    const col = colOfBtn(btn);
    if (!col) return;
    const cur = parseWork((cls.values[col.key] || {})[btn.dataset.sid]);
    if (cur.retake) {
      toast('คะแนนสอบซ่อมแก้ในหน้ากรอกของชิ้นนี้ (แตะที่หัวคอลัมน์)', '', 3500);
      return;
    }
    const td = btn.parentNode;
    const start = first !== undefined ? first
      : cur.status === 'none' ? '' : cur.status === 'miss' ? NOT_SUBMITTED
      : (cur.status === 'late' ? 'ช' : '') + nf(cur.score);
    const inp = h('input', {
      class: 'gb-inp', value: start, inputmode: 'decimal', autocomplete: 'off',
      'aria-label': `${btn.getAttribute('aria-label')} · พิมพ์คะแนน 0–${col.max}${isExam(col) ? '' : ' · ช นำหน้า = ส่งช้า'} · x = ${isExam(col) ? 'ขาดสอบ' : 'ไม่ส่ง'}`
    });
    let done = false;
    const close = (move) => {
      if (done) return;
      done = true;
      inp.remove();
      td.classList.remove('gb-editing');
      if (move) go(btn, move[0], move[1]); else btn.focus();
    };
    const commit = (move) => {
      const v = parse(inp.value, col);
      if (v.err) {
        inp.classList.add('bad');
        toast(v.err, 'err', 3000);
        inp.focus();
        return;
      }
      const before = String((cls.values[col.key] || {})[btn.dataset.sid] ?? '');
      if (String(v.value) !== before) write(btn, v.value);
      close(move);
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); commit([e.shiftKey ? -1 : 1, 0]); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); commit([-1, 0]); }
      else if (e.key === 'Tab') { e.preventDefault(); commit([0, e.shiftKey ? -1 : 1]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    inp.addEventListener('input', () => inp.classList.remove('bad'));
    inp.addEventListener('blur', () => { if (!done) commit(null); });
    td.classList.add('gb-editing');
    td.append(inp);
    inp.focus();
    if (first === undefined) inp.select();
  }

  /** เลื่อนโฟกัสไป dr แถว dc คอลัมน์ (เฉพาะช่องที่แก้ได้) */
  function go(btn, dr, dc) {
    const r = Number(btn.dataset.r) + dr;
    const c = Number(btn.dataset.c) + dc;
    const next = wrap.querySelector(`.gb-c[data-r="${r}"][data-c="${c}"]`);
    if (next) focusCell(next); else btn.focus();
  }

  function focusCell(btn) {
    for (const b of wrap.querySelectorAll('.gb-c[tabindex="0"]')) b.tabIndex = -1;
    btn.tabIndex = 0;
    btn.focus();
    btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    gb.focus = { sid: btn.dataset.sid, key: btn.dataset.key };
  }

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('.gb-c');
    if (!btn) return;
    focusCell(btn);
    tap(btn);
  });
  wrap.addEventListener('dblclick', (e) => {
    const btn = e.target.closest('.gb-c');
    if (btn && !isExam(colOfBtn(btn) || {})) { e.preventDefault(); edit(btn); }
  });
  wrap.addEventListener('focusin', (e) => {
    const btn = e.target.closest('.gb-c');
    if (btn) gb.focus = { sid: btn.dataset.sid, key: btn.dataset.key };
  });
  wrap.addEventListener('keydown', (e) => {
    const btn = e.target.closest && e.target.closest('.gb-c');
    if (!btn || e.target !== btn || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
    if (mv) { e.preventDefault(); go(btn, mv[0], mv[1]); return; }
    if (k === 'Enter' || k === 'F2') { e.preventDefault(); edit(btn); return; }
    if (k === ' ') { e.preventDefault(); tap(btn); return; }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); write(btn, ''); return; }
    // พิมพ์ตัวเลข/x/ช ทับได้ทันทีแบบชีต
    if (/^[0-9.xXlLช]$/.test(k)) { e.preventDefault(); edit(btn, k); }
  });

  // ช่องแรกของตารางรับ Tab ได้ (roving tabindex) · หลังวาดใหม่ คืนโฟกัสช่องเดิม
  const first = wrap.querySelector('.gb-c');
  if (first) first.tabIndex = 0;
  if (gb.focus) {
    const { sid, key } = gb.focus;
    const again = wrap.querySelector(`.gb-c[data-sid="${CSS.escape(sid)}"][data-key="${CSS.escape(key)}"]`);
    if (again) {
      if (first) first.tabIndex = -1;
      again.tabIndex = 0;
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (again.isConnected && (!a || a === document.body)) again.focus({ preventScroll: true });
      });
    }
  }

  /* ครึ่งที่กางอยู่ต้องเห็นทันทีที่เปิด — บนมือถือช่องรวมของครึ่งแรก (ย่อไว้) กินจอไปเกือบหมด
   * ครูต้องปัดขวาเองทุกครั้งกว่าจะเจองานที่กำลังตรวจ จึงเลื่อนให้ช่องงานแรกของครึ่งนี้ชิดคอลัมน์ชื่อ */
  if (!gb.focus && half === 2) {
    requestAnimationFrame(() => {
      const td = wrap.querySelector('.gb-c[data-c="0"]')?.parentNode;
      const name = wrap.querySelector('thead .c-name');
      const no = wrap.querySelector('thead .c-no');
      if (!td || !name || !no) return;
      const pinned = no.offsetWidth + name.offsetWidth;
      wrap.scrollLeft = Math.max(0, td.offsetLeft - pinned);
    });
  }

  // ── แถบควบคุมเหนือตาราง ──
  const setHalf = (v) => { gb.half = v; gb.focus = null; rerender(); };
  const rerender = () => { const next = gradebook({ openItem }); root.replaceWith(next); };

  const bar = h('div', { class: 'gb-bar' },
    h('div', { class: 'seg seg-inline', role: 'group', 'aria-label': 'ช่วงที่กางดู' },
      // มือถือตัด "ภาค" ท้ายคำ ให้ปุ่มช่วงกับปุ่มต้องตามอยู่แถวเดียวกัน ตารางจะได้ขึ้นมาสูงขึ้น
      [[1, 'ก่อนกลาง', 'ภาค'], [2, 'หลังกลาง', 'ภาค'], ['all', 'ทั้งเทอม', '']].map(([v, l, tail]) => h('button', {
        'data-on': half === v ? '1' : '0', 'aria-pressed': half === v ? 'true' : 'false',
        onclick: () => setHalf(v)
      }, l, tail && h('span', { class: 'gb-long' }, tail)))),
    h('button', {
      class: 'chip gb-only', 'data-on': gb.only ? '1' : '0', 'aria-pressed': gb.only ? 'true' : 'false',
      onclick: () => { gb.only = !gb.only; rerender(); }
    }, `ต้องตาม ${chaseN}`, h('span', { class: 'gb-long' }, ' คน')));

  const legend = h('div', { class: 'gb-legend' },
    h('span', null, h('span', { class: 'gb-key', 'data-tone': 'ok' }, icon('check')), 'ส่งเต็ม'),
    h('span', null, h('span', { class: 'gb-key', 'data-tone': 'late' }, 'ช้า'), 'ส่งช้า'),
    h('span', null, h('span', { class: 'gb-key', 'data-tone': 'miss' }, 'x'), 'ไม่ส่ง'),
    h('span', null, h('span', { class: 'gb-key gb-key-row' }), 'แถวที่ต้องตาม'),
    h('span', { class: 'gb-tip pc-only' }, 'แตะช่องงาน = ส่ง → ช้า → ว่าง · พิมพ์ตัวเลขทับได้ · ลูกศรเลื่อนช่อง'),
    h('span', { class: 'gb-tip pc-hide' }, 'แตะช่องงาน = ส่ง → ช้า → ว่าง · แตะหัวคอลัมน์เพื่อกรอกทีละคน'));

  const root = h('div', { class: 'gb-root' },
    bar,
    shown.length
      ? wrap
      : h('div', { class: 'card empty' }, gb.only ? 'ไม่มีใครต้องตามแล้ว' : 'ยังไม่มีนักเรียน'),
    legend);
  return root;
}

/** แปลงสิ่งที่พิมพ์เป็นค่าที่เก็บในชีต — ช/l นำหน้า = ส่งช้า · x = ไม่ส่ง/ขาดสอบ · ว่าง = ล้าง */
function parse(text, col) {
  const s = String(text).trim().replace(',', '.');
  if (s === '') return { value: '' };
  if (/^x$/i.test(s)) return { value: NOT_SUBMITTED };
  const late = /^[lLช]/.test(s);
  if (late && isExam(col)) return { err: 'ข้อสอบไม่มีส่งช้า — พิมพ์แค่คะแนน' };
  const body = late ? s.slice(1).trim() : s;
  const n = body === '' && late ? Number(col.max) : Number(body);
  if (!isFinite(n)) return { err: `พิมพ์ได้เฉพาะตัวเลข 0–${col.max} — ยังไม่ได้บันทึก` };
  if (n > Number(col.max)) return { err: `เกินคะแนนเต็ม ${col.max} — ยังไม่ได้บันทึก` };
  if (n < 0) return { err: 'คะแนนติดลบไม่ได้ — ยังไม่ได้บันทึก' };
  return { value: late ? formatWork('late', n) : n };
}
