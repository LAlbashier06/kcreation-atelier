const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

if (location.hash) {
  sessionStorage.setItem('kcreation-owner', location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
}
let key = sessionStorage.getItem('kcreation-owner') || '';

const DOWN_PAYMENT = 500;
const SECURITY_DEPOSIT = 1000;
const CONFIRMED_RECIPIENT = 'Jocelyn Mata';
const ALL_SOURCES = ['Website', 'Messenger', 'Facebook page', 'Gmail / Email', 'Instagram', 'TikTok', 'Text', 'In person', 'Phone', 'Other'];
const CATALOG_CATEGORIES = ['All categories', 'Modern Barong', 'Classic Barong', 'Formal Wear', 'Statement & Creative Wear', 'Accessories'];
const DOWN_LABELS = { unverified: 'Unverified', received: 'Verified (₱500)' };
const DEPOSIT_LABELS = { unverified: 'Unverified', received: 'Held (₱1,000)', returned: 'Returned' };

const peso = amount => '₱' + Number(amount).toLocaleString('en-PH');
const manilaToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

function addDays(iso, days) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function diffDays(fromIso, toIso) {
  const a = Date.parse(fromIso + 'T00:00:00Z');
  const b = Date.parse(toIso + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}
function fmtShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00Z');
  return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' }).format(d);
}
function fmtFullDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00Z');
  return new Intl.DateTimeFormat('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}
function fmtDateTime(slot) {
  if (!slot) return '';
  const [d, t] = slot.split('T');
  if (!t) return fmtShortDate(d);
  const [hh, mm] = t.split(':').map(Number);
  const ap = hh >= 12 ? 'PM' : 'AM';
  const h12 = ((hh + 11) % 12) + 1;
  return `${fmtShortDate(d)}, ${h12}:${String(mm).padStart(2, '0')} ${ap}`;
}
function fmtTimeOnly(slot) {
  if (!slot || !slot.includes('T')) return '';
  const [hh, mm] = slot.split('T')[1].split(':').map(Number);
  const ap = hh >= 12 ? 'PM' : 'AM';
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${String(mm).padStart(2, '0')} ${ap}`;
}
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const pieceThumbUrl = id => String(id || '').startsWith('acc') ? `/assets/${esc(id)}-form.webp` : `/assets/models/${esc(id)}/01_front.webp`;

// Application state
let catalog = new Map();
let catalogList = [];
let records = { rentals: [], makeup: [] };
let view = 'inbox';
let inboxFilter = 'pending'; // pending | active | due | open
let typeFilter = 'all';      // all | rental | makeup
let scheduleMode = 'month';  // month | agenda
let wardrobeCat = 'All';
let archiveFilter = 'all';   // all | active | returned | cancelled | declined
let searchQuery = '';
let selectedRef = null;      // { kind, id }
let notifyHint = null;       // { kind, id, mode, text }
let inspectorEditFull = false;
let inspectorDirty = false;
let calMonth = null;         // { year, month } (0-indexed month)
let calSelectedDay = null;
let saving = false;
let refreshing = false;
let knownPendingKeys = null;
let soundEnabled = localStorage.getItem('kcreation-desk-sound') === '1';

const editor = $('#editor');
const form = $('#booking-editor');
const saveBtn = $('#save-booking');
const statusBanner = $('#status');
const inspectorEl = $('#inspector');
const inspectorBody = $('#inspector-body');
const inspectorTitle = $('#inspector-title');
const inspectorClose = $('#inspector-close');
const inspectorScrim = $('#inspector-scrim');
const alertsBtn = $('#alerts-btn');
const alertsPopover = $('#alerts-popover');
const searchInput = $('#search-input');

// API helper
async function api(payload) {
  const headers = { Authorization: 'Bearer ' + key };
  const options = { headers };
  if (payload) {
    headers['Content-Type'] = 'application/json';
    options.method = 'POST';
    options.body = JSON.stringify(payload);
  }
  const response = await fetch('/owner/bookings', options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Request failed.');
  return data;
}

// Gentle Web Audio chime when new request arrives (only when user enables it)
function playChime() {
  if (!soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.0001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.34);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.36);
    });
  } catch { /* ignore audio autoplay errors */ }
}

function showToast(title, detail = '', onClick = null) {
  const stack = $('#toast-stack');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<div><strong>${esc(title)}</strong>${detail ? ` <span>${esc(detail)}</span>` : ''}</div>`;
  if (onClick) {
    el.style.cursor = 'pointer';
    el.onclick = () => { onClick(); el.remove(); };
  }
  stack.append(el);
  setTimeout(() => el.remove(), 4800);
}

// Derived helpers
function allRows() {
  return [
    ...records.rentals.map(r => ({ ...r, kind: 'rental', sortKey: r.start })),
    ...records.makeup.map(m => ({ ...m, kind: 'makeup', sortKey: m.slot })),
  ];
}
function isActive(row, day = manilaToday()) {
  if (row.confirmed !== 1) return false;
  const endDate = row.kind === 'rental' ? row.end : (row.until || row.estimated_end || row.slot).slice(0, 10);
  return endDate >= day;
}
function isHandedOutNow(row, day = manilaToday()) {
  return row.kind === 'rental' && row.confirmed === 1 && row.handed_over !== 0 && row.start <= day;
}
function dueInfo(row, day = manilaToday()) {
  if (row.kind !== 'rental' || row.confirmed !== 1 || row.handed_over === 0) return null;
  const dueIso = row.event ? addDays(row.event, 3) : row.end;
  const delta = diffDays(day, dueIso);
  if (delta < 0) return { dueIso, delta, level: 'overdue', label: `Overdue ${Math.abs(delta)}d` };
  if (delta === 0) return { dueIso, delta, level: 'today', label: 'Due today' };
  if (delta <= 3) return { dueIso, delta, level: 'soon', label: `Due in ${delta}d` };
  return { dueIso, delta, level: 'ok', label: `Due ${fmtShortDate(dueIso)}` };
}
function pieceName(row) {
  if (row.kind === 'makeup') return `Makeup · ${row.guests} ${row.guests === 1 ? 'person' : 'people'}`;
  const entry = catalog.get(row.item);
  return entry ? entry[1] : row.item;
}
function rowAccessories(row) {
  if (!row || !row.accessories) return [];
  const raw = Array.isArray(row.accessories) ? row.accessories : (() => {
    try { return JSON.parse(row.accessories); } catch { return []; }
  })();
  return Array.isArray(raw) ? raw.filter(id => typeof id === 'string' && catalog.get(id)?.[2] === 'Accessories' && id !== row.item) : [];
}
function accessoryNames(ids) {
  return (ids || []).map(id => catalog.get(id)?.[1] || id);
}
function pieceBookings(pieceId, excludeBookingId = 0) {
  return records.rentals
    .filter(r => r.confirmed === 1 && r.id !== excludeBookingId && (r.item === pieceId || rowAccessories(r).includes(pieceId)))
    .sort((a, b) => a.start.localeCompare(b.start));
}
function nextFreeForPiece(pieceId, fromDay = manilaToday(), excludeBookingId = 0) {
  let free = fromDay;
  for (const r of pieceBookings(pieceId, excludeBookingId)) {
    if (r.start <= free && r.end >= free) free = addDays(r.end, 1);
  }
  return free;
}
function pieceConflict(pieceId, start, end, excludeBookingId = 0) {
  if (!start || !end || start > end) return null;
  const hit = pieceBookings(pieceId, excludeBookingId).find(r => r.start <= end && r.end >= start);
  if (!hit) return null;
  return { booking: hit, nextFree: nextFreeForPiece(pieceId, hit.start, excludeBookingId) };
}
function populateCategoryAndPieces(catSelect, itemSelect, preferredItemId = null) {
  if (!catSelect || !itemSelect) return;
  const preferredEntry = preferredItemId ? catalog.get(preferredItemId) : null;
  catSelect.replaceChildren(...CATALOG_CATEGORIES.map(c => new Option(c, c)));
  catSelect.value = preferredEntry ? preferredEntry[2] : 'All categories';

  const syncItems = (keepItemId = null) => {
    const chosenCat = catSelect.value;
    const prev = keepItemId || itemSelect.value;
    itemSelect.replaceChildren();
    if (chosenCat === 'All categories') {
      for (const catName of CATALOG_CATEGORIES.slice(1)) {
        const list = catalogList.filter(it => it[2] === catName);
        if (!list.length) continue;
        const grp = document.createElement('optgroup');
        grp.label = catName;
        for (const it of list) grp.append(new Option(`${it[1]} · ${sizeLabel(it[3])}`, it[0]));
        itemSelect.append(grp);
      }
    } else {
      for (const it of catalogList.filter(i => i[2] === chosenCat)) {
        itemSelect.append(new Option(`${it[1]} · ${sizeLabel(it[3])}`, it[0]));
      }
    }
    if (prev && [...itemSelect.options].some(o => o.value === prev)) {
      itemSelect.value = prev;
    } else if (itemSelect.options.length) {
      itemSelect.selectedIndex = 0;
    }
  };
  syncItems(preferredItemId);
  catSelect.onchange = () => {
    syncItems();
    itemSelect.dispatchEvent(new Event('change', { bubbles: true }));
  };
  return syncItems;
}
function renderDeskAccessoryPicker({ gridEl, countEl, selectedSet, mainItemId, start, end, excludeBookingId = 0, onChange = null }) {
  if (!gridEl) return;
  const day = manilaToday();
  const accessories = catalogList.filter(it => it[2] === 'Accessories' && it[0] !== mainItemId);
  selectedSet.delete(mainItemId);
  gridEl.replaceChildren();
  const updateCount = () => {
    if (!countEl) return;
    countEl.hidden = selectedSet.size === 0;
    countEl.textContent = selectedSet.size === 1 ? '1 included' : `${selectedSet.size} included`;
  };
  for (const acc of accessories) {
    const [accId, accName] = acc;
    const conflict = pieceConflict(accId, start, end, excludeBookingId);
    const outNow = pieceBookings(accId, excludeBookingId).find(r => r.handed_over !== 0 && r.start <= day && r.end >= day);
    if (conflict) selectedSet.delete(accId);
    const checked = selectedSet.has(accId);
    let meta = 'Available';
    let tone = 'open';
    if (conflict) {
      meta = `Booked ${fmtShortDate(conflict.booking.start)}–${fmtShortDate(conflict.booking.end)} (${conflict.booking.name}) · Avail. ${fmtShortDate(conflict.nextFree)}`;
      tone = 'conflict';
    } else if (outNow) {
      const nxt = nextFreeForPiece(accId, day, excludeBookingId);
      meta = start && end && start <= end ? 'Rented now · Free for dates' : `Rented now · Avail. ${fmtShortDate(nxt)}`;
      tone = 'out';
    }
    const label = document.createElement('label');
    label.className = 'desk-acc-tile' + (checked ? ' is-checked' : '') + (conflict ? ' is-conflict' : '');
    label.innerHTML = `
      <span class="desk-acc-thumb"><img src="${pieceThumbUrl(accId)}" alt="" decoding="async"></span>
      <span class="desk-acc-copy">
        <span class="desk-acc-name">${esc(accName)}</span>
        <span class="desk-acc-meta" data-tone="${tone}">${esc(meta)}</span>
      </span>
      <input type="checkbox" value="${esc(accId)}" ${checked ? 'checked' : ''} ${conflict ? 'disabled' : ''}>
    `;
    const cb = label.querySelector('input');
    cb.onchange = () => {
      if (cb.checked) selectedSet.add(accId);
      else selectedSet.delete(accId);
      label.classList.toggle('is-checked', cb.checked);
      updateCount();
      if (onChange) onChange();
    };
    gridEl.append(label);
  }
  updateCount();
}
function sizeLabel(size) {
  return size === 'One size' ? size : 'Size ' + size;
}
function rowStatusPill(row, day = manilaToday()) {
  if (row.confirmed === 0) {
    return { cls: 'pill--pending', text: row.kind === 'rental' ? 'Rental Request Received' : 'Pending request' };
  }
  if (row.confirmed === 2) return { cls: 'pill--ok', text: 'Returned' };
  if (row.confirmed === -1) return { cls: 'pill--alert', text: 'Cancelled' };
  if (row.confirmed === -2) return { cls: 'pill--alert', text: 'Declined' };
  if (row.kind === 'rental') {
    if (row.handed_over === 0) return { cls: 'pill--confirmed', text: 'Booking Confirmed · Reserved' };
    if (row.start <= day) return { cls: 'pill--out', text: 'Out with client' };
    return { cls: 'pill--confirmed', text: 'Booking Confirmed' };
  }
  return { cls: 'pill--confirmed', text: 'Confirmed' };
}
function bookingRefCode(row) {
  return `KC-${row.kind === 'rental' ? 'R' : 'M'}${row.id}`;
}
function matchesSearch(row, q) {
  if (!q) return true;
  const accs = row.kind === 'rental' ? rowAccessories(row) : [];
  const hay = [
    '#' + row.id,
    bookingRefCode(row),
    row.name,
    row.contact,
    row.message,
    row.source,
    pieceName(row),
    row.item || '',
    ...accs,
    ...accessoryNames(accs),
    row.start || '',
    row.end || '',
    row.slot || '',
  ].join(' ').toLowerCase();
  return hay.includes(q);
}
function findRow(ref) {
  if (!ref) return null;
  const list = ref.kind === 'rental' ? records.rentals : records.makeup;
  const hit = list.find(r => r.id === ref.id);
  return hit ? { ...hit, kind: ref.kind, sortKey: ref.kind === 'rental' ? hit.start : hit.slot } : null;
}

// Compute live telemetry & notifications
function computeAlerts() {
  const day = manilaToday();
  const rows = allRows();
  const alerts = [];
  for (const r of rows) {
    if (r.confirmed === 0) {
      alerts.push({
        priority: 1,
        kind: r.kind,
        id: r.id,
        title: `New ${r.kind}: ${pieceName(r)}`,
        detail: `${r.name} · ${r.kind === 'rental' ? `${fmtShortDate(r.start)} to ${fmtShortDate(r.end)}` : fmtDateTime(r.slot)}`,
        tone: 'pending',
      });
    }
    const due = dueInfo(r, day);
    if (due && due.delta <= 3) {
      alerts.push({
        priority: due.delta < 0 ? 0 : 2,
        kind: r.kind,
        id: r.id,
        title: `${due.label}: ${pieceName(r)}`,
        detail: `${r.name} · Return deadline ${fmtShortDate(due.dueIso)}`,
        tone: 'alert',
      });
    }
    if (r.kind === 'rental' && r.confirmed === 1 && isActive(r, day) && (r.down_payment_status !== 'received' || r.deposit_status === 'unverified')) {
      const missing = [];
      if (r.down_payment_status !== 'received') missing.push('₱500 down');
      if (r.deposit_status === 'unverified') missing.push('₱1,000 deposit');
      alerts.push({
        priority: 3,
        kind: r.kind,
        id: r.id,
        title: `Unverified payment: ${pieceName(r)}`,
        detail: `${r.name} · Waiting on ${missing.join(' & ')}`,
        tone: 'warn',
      });
    }
  }
  alerts.sort((a, b) => a.priority - b.priority || b.id - a.id);
  return alerts;
}

function updateTelemetryAndChrome() {
  const day = manilaToday();
  const rows = allRows();
  const pending = rows.filter(r => r.confirmed === 0);
  const activeAll = rows.filter(r => isActive(r, day));
  const outNow = rows.filter(r => isHandedOutNow(r, day));
  const dueSoon = rows.filter(r => {
    const d = dueInfo(r, day);
    return d && d.delta <= 3;
  });
  const depositsHeldCount = records.rentals.filter(r => r.confirmed === 1 && r.deposit_status === 'received').length;

  $('#stat-pending').textContent = String(pending.length);
  $('#stat-out').textContent = String(outNow.length);
  $('#stat-due').textContent = String(dueSoon.length);
  $('#stat-deposits').textContent = peso(depositsHeldCount * SECURITY_DEPOSIT);

  const dueCell = document.querySelector('[data-telemetry="due"]');
  dueCell.dataset.alert = String(dueSoon.some(r => dueInfo(r, day)?.delta < 0));

  const navPending = $('#nav-pending-count');
  navPending.textContent = String(pending.length);
  navPending.hidden = pending.length === 0;
  $('#dock-pending-dot').hidden = pending.length === 0;

  const navActive = $('#nav-active-count');
  navActive.textContent = String(activeAll.length);
  navActive.hidden = activeAll.length === 0;

  $('#nav-wardrobe-count').textContent = String(catalogList.length);
  const navHistory = $('#nav-history-count');
  if (navHistory) {
    navHistory.textContent = String(rows.length);
    navHistory.hidden = rows.length === 0;
  }

  // Document title live count
  document.title = pending.length ? `(${pending.length}) Studio Desk · KCreation` : 'Studio Desk · KCreation';

  // Alerts bell badge + list
  const alerts = computeAlerts();
  const badge = $('#alerts-badge');
  badge.textContent = String(alerts.length);
  badge.hidden = alerts.length === 0;

  const list = $('#alerts-list');
  list.replaceChildren();
  if (!alerts.length) {
    const p = document.createElement('p');
    p.className = 'form-hint';
    p.style.padding = '16px 14px';
    p.textContent = 'All caught up. No pending requests, overdue returns, or unverified deposits.';
    list.append(p);
  } else {
    for (const a of alerts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'alert-row';
      b.innerHTML = `<strong>${esc(a.title)}</strong><span>${esc(a.detail)}</span>`;
      b.onclick = () => {
        alertsPopover.hidden = true;
        alertsBtn.setAttribute('aria-expanded', 'false');
        selectBooking({ kind: a.kind, id: a.id }, true);
      };
      list.append(b);
    }
  }

  // Telemetry active indicator
  $$('[data-telemetry]').forEach(el => {
    const t = el.dataset.telemetry;
    const activeMatch =
      (t === 'pending' && view === 'inbox' && inboxFilter === 'pending') ||
      (t === 'out' && view === 'inbox' && inboxFilter === 'active') ||
      (t === 'due' && view === 'inbox' && inboxFilter === 'due');
    el.dataset.active = String(activeMatch);
  });
}

async function handleDeleteBooking(row) {
  if (saving) return;
  const label = `${pieceName(row)} (${row.name})`;
  if (!window.confirm(`Permanently delete booking #${row.id} (${label})? This cannot be undone.`)) return;
  saving = true;
  try {
    const result = await api({ kind: row.kind, action: 'delete', id: row.id });
    if (selectedRef && selectedRef.kind === row.kind && selectedRef.id === row.id) {
      selectedRef = null;
      inspectorEditFull = false;
      inspectorDirty = false;
      closeMobileInspector();
    }
    showToast(result.message);
    await refresh(true);
  } catch (err) {
    showToast('Delete failed', err.message);
  } finally {
    saving = false;
  }
}

function syncRentalDateBounds(formEl) {
  const start = formEl.elements.start;
  const end = formEl.elements.end;
  const ev = formEl.elements.event;
  if (!start || !end) return;
  const update = () => {
    end.min = start.value || '';
    if (ev) {
      ev.min = start.value || '';
      ev.max = end.value || '';
    }
  };
  start.addEventListener('input', update);
  end.addEventListener('input', update);
  update();
}

// Render reusable ledger row (accessible article with sibling Edit/Delete buttons, zero nested buttons)
function buildLedgerRow(row, { showRowTools = false } = {}) {
  const day = manilaToday();
  const rental = row.kind === 'rental';
  const pill = rowStatusPill(row, day);
  const due = dueInfo(row, day);
  const article = document.createElement('article');
  article.className = 'ledger-row' + (selectedRef && selectedRef.kind === row.kind && selectedRef.id === row.id ? ' is-selected' : '');

  const thumbHtml = rental
    ? `<div class="row-thumb"><img src="${pieceThumbUrl(row.item)}" alt="" loading="lazy"></div>`
    : `<div class="row-thumb row-thumb--makeup" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5 11.7 8.3 16.5 10l-4.8 1.7L10 16.5l-1.7-4.8L3.5 10l4.8-1.7Z"/></svg></div>`;

  const titleText = rental ? `${pieceName(row)} · ${sizeLabel(row.size)}` : pieceName(row);
  const whenText = rental
    ? `${fmtShortDate(row.start)} to ${fmtShortDate(row.end)}${row.event ? ` · Event ${fmtShortDate(row.event)}` : ''}`
    : `${fmtDateTime(row.slot)}${row.confirmed === 1 ? ` to ${fmtTimeOnly(row.until || row.estimated_end)}` : ''}`;

  const dueBadge = due && due.delta <= 3
    ? `<span class="pill ${due.delta < 0 ? 'pill--alert' : 'pill--pending'}">${esc(due.label)}</span>`
    : '';

  const fulfillmentHtml = rental ? `
    <div class="track-dots" aria-label="Payment and handover status">
      <span class="track-dot" data-done="${row.down_payment_status === 'received'}"><i></i>Down</span>
      <span class="track-dot" data-done="${row.deposit_status === 'received'}" data-returned="${row.deposit_status === 'returned'}"><i></i>${row.deposit_status === 'returned' ? 'Dep. returned' : 'Deposit'}</span>
      <span class="track-dot" data-done="${row.confirmed === 1 && row.handed_over !== 0}"><i></i>${row.confirmed === 2 ? 'Returned' : 'Out'}</span>
    </div>` : '';

  const toolsHtml = showRowTools ? `
    <div class="row-tools">
      <button type="button" class="row-tool" data-row-edit>Edit</button>
      <button type="button" class="row-tool row-tool--danger" data-row-delete>Delete</button>
    </div>` : '';

  const accIds = rental ? rowAccessories(row) : [];
  const accLineHtml = accIds.length
    ? `<div class="row-acc-line"><strong>+${accIds.length} ${accIds.length === 1 ? 'accessory' : 'accessories'}:</strong> <span>${esc(accessoryNames(accIds).join(', '))}</span></div>`
    : '';

  article.innerHTML = `
    <button type="button" class="ledger-main-btn">
      ${thumbHtml}
      <div class="row-main">
        <div class="row-top">
          <span class="row-title">${esc(titleText)}</span>
          <span class="pill ${pill.cls}">${esc(pill.text)}</span>
          ${dueBadge}
        </div>
        <div class="row-meta">
          <strong>${esc(row.name)}</strong>
          <span>${esc(whenText)}</span>
        </div>
        ${accLineHtml}
        <div class="row-sub">
          <span>${esc(row.contact)}</span>
          <span>${esc(row.source)} · #${row.id}</span>
          ${rental && row.rental_price ? `<span>${esc(peso(row.rental_price))}</span>` : ''}
        </div>
      </div>
      <div class="row-side">${fulfillmentHtml}</div>
    </button>
    ${toolsHtml}
  `;
  article.querySelector('.ledger-main-btn').onclick = () => selectBooking({ kind: row.kind, id: row.id }, true, false);
  if (showRowTools) {
    article.querySelector('[data-row-edit]').onclick = () => selectBooking({ kind: row.kind, id: row.id }, true, true);
    article.querySelector('[data-row-delete]').onclick = () => handleDeleteBooking(row);
  }
  return article;
}

// === VIEW 1: INBOX ===
function renderInbox() {
  const toolbar = $('#view-toolbar');
  const canvas = $('#view-canvas');
  const day = manilaToday();
  const q = searchQuery.trim().toLowerCase();

  toolbar.innerHTML = `
    <div class="seg-group" role="group" aria-label="Queue filter">
      <button type="button" data-inb="pending" aria-pressed="${inboxFilter === 'pending'}">Needs review</button>
      <button type="button" data-inb="active" aria-pressed="${inboxFilter === 'active'}">Active &amp; upcoming</button>
      <button type="button" data-inb="due" aria-pressed="${inboxFilter === 'due'}">Return radar</button>
      <button type="button" data-inb="open" aria-pressed="${inboxFilter === 'open'}">All open</button>
    </div>
    <div class="seg-group" role="group" aria-label="Booking type">
      <button type="button" data-type="all" aria-pressed="${typeFilter === 'all'}">All</button>
      <button type="button" data-type="rental" aria-pressed="${typeFilter === 'rental'}">Rentals</button>
      <button type="button" data-type="makeup" aria-pressed="${typeFilter === 'makeup'}">Makeup</button>
    </div>
  `;
  toolbar.querySelectorAll('[data-inb]').forEach(b => b.onclick = () => { inboxFilter = b.dataset.inb; render(); });
  toolbar.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { typeFilter = b.dataset.type; render(); });

  let rows = allRows().filter(r => typeFilter === 'all' || r.kind === typeFilter);
  if (inboxFilter === 'pending') rows = rows.filter(r => r.confirmed === 0);
  else if (inboxFilter === 'active') rows = rows.filter(r => isActive(r, day));
  else if (inboxFilter === 'due') rows = rows.filter(r => { const d = dueInfo(r, day); return d && d.delta <= 3; });
  else rows = rows.filter(r => r.confirmed === 0 || isActive(r, day) || (r.kind === 'rental' && r.confirmed === 1));

  rows = rows.filter(r => matchesSearch(r, q));
  rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  canvas.replaceChildren();
  if (!rows.length) {
    const emptyMsg = q
      ? ['No bookings match your search', 'Try a different client name, garment, contact, or booking ID, or clear the search bar.']
      : {
          pending: ['No pending website requests', 'New customer requests from the KCreation site appear here immediately. You can also log a Messenger, Gmail, or walk-in booking directly.'],
          active: ['No active or upcoming bookings', 'Confirmed rentals and upcoming makeup sessions will appear here.'],
          due: ['No rentals due within 3 days', 'Any handed-over rental approaching its 3-day post-event return deadline will surface here automatically.'],
          open: ['No open bookings yet', 'Log a rental or makeup appointment, or open History to review, edit, or export past bookings.'],
        }[inboxFilter];
    const box = document.createElement('div');
    box.className = 'empty-state';
    box.innerHTML = `<h3>${esc(emptyMsg[0])}</h3><p>${esc(emptyMsg[1])}</p><div class="empty-actions"><button type="button" class="btn-primary" id="empty-add-rental">Log rental</button><button type="button" class="btn-secondary" id="empty-add-makeup">Log makeup</button></div>`;
    box.querySelector('#empty-add-rental').onclick = () => openNewDialog('rental');
    box.querySelector('#empty-add-makeup').onclick = () => openNewDialog('makeup');
    canvas.append(box);
    return;
  }

  const ledger = document.createElement('div');
  ledger.className = 'ledger';
  for (const r of rows) ledger.append(buildLedgerRow(r));
  canvas.append(ledger);
}

// === VIEW 2: VISUAL SCHEDULE (Month Calendar + Agenda) ===
function renderSchedule() {
  const toolbar = $('#view-toolbar');
  const canvas = $('#view-canvas');
  const day = manilaToday();
  const q = searchQuery.trim().toLowerCase();

  if (!calMonth) {
    const [y, m] = day.split('-').map(Number);
    calMonth = { year: y, month: m - 1 };
    calSelectedDay = day;
  }

  toolbar.innerHTML = `
    <div class="seg-group" role="group" aria-label="Schedule display">
      <button type="button" data-smode="month" aria-pressed="${scheduleMode === 'month'}">Month grid</button>
      <button type="button" data-smode="agenda" aria-pressed="${scheduleMode === 'agenda'}">Agenda list</button>
    </div>
    <div class="toolbar-actions">
      <button type="button" class="btn-secondary" id="cal-today-btn">Today</button>
      <button type="button" class="btn-secondary" id="cal-add-makeup-btn">Log makeup</button>
      <button type="button" class="btn-primary" id="cal-add-btn">Log rental</button>
    </div>
  `;
  toolbar.querySelectorAll('[data-smode]').forEach(b => b.onclick = () => { scheduleMode = b.dataset.smode; render(); });
  toolbar.querySelector('#cal-today-btn').onclick = () => {
    const [y, m] = manilaToday().split('-').map(Number);
    calMonth = { year: y, month: m - 1 };
    calSelectedDay = manilaToday();
    render();
  };
  toolbar.querySelector('#cal-add-btn').onclick = () => openNewDialog('rental');
  toolbar.querySelector('#cal-add-makeup-btn').onclick = () => openNewDialog('makeup');

  const openRows = allRows().filter(r => (r.confirmed === 0 || r.confirmed === 1) && matchesSearch(r, q));

  canvas.replaceChildren();
  if (scheduleMode === 'agenda') {
    const sorted = [...openRows].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    if (!sorted.length) {
      canvas.innerHTML = `<div class="empty-state"><h3>Schedule is open</h3><p>No confirmed or pending rentals or makeup bookings match this view.</p></div>`;
      return;
    }
    const ledger = document.createElement('div');
    ledger.className = 'ledger';
    for (const r of sorted) ledger.append(buildLedgerRow(r));
    canvas.append(ledger);
    return;
  }

  // Month grid computation
  const { year, month } = calMonth;
  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const startDow = firstOfMonth.getUTCDay(); // 0 = Sun
  const gridStart = new Date(Date.UTC(year, month, 1 - startDow));
  const monthLabel = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(firstOfMonth);

  const shell = document.createElement('div');
  shell.className = 'cal-shell';
  shell.innerHTML = `
    <div class="cal-head">
      <h2 class="cal-month">${esc(monthLabel)}</h2>
      <div class="cal-nav">
        <button type="button" class="icon-btn icon-btn--sm" id="cal-prev" aria-label="Previous month"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 5 7.5 10l5 5"/></svg></button>
        <button type="button" class="icon-btn icon-btn--sm" id="cal-next" aria-label="Next month"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 5 12.5 10l-5 5"/></svg></button>
      </div>
    </div>
    <div class="cal-weekdays"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div>
    <div class="cal-grid" id="cal-grid"></div>
  `;
  shell.querySelector('#cal-prev').onclick = () => {
    const d = new Date(Date.UTC(year, month - 1, 1));
    calMonth = { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    render();
  };
  shell.querySelector('#cal-next').onclick = () => {
    const d = new Date(Date.UTC(year, month + 1, 1));
    calMonth = { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    render();
  };

  function eventsForDay(iso) {
    return openRows.filter(r => {
      if (r.kind === 'rental') return r.start <= iso && r.end >= iso;
      return r.slot.slice(0, 10) === iso;
    });
  }

  const grid = shell.querySelector('#cal-grid');
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getTime() + i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const inMonth = d.getUTCMonth() === month;
    const evs = eventsForDay(iso);

    const cell = document.createElement('div');
    cell.className = 'cal-cell' + (!inMonth ? ' is-outside' : '') + (iso === day ? ' is-today' : '') + (iso === calSelectedDay ? ' is-selected' : '');
    cell.innerHTML = `<span class="cal-day-num">${d.getUTCDate()}</span><div class="cal-events"></div>`;
    const evWrap = cell.querySelector('.cal-events');

    evs.slice(0, 3).forEach(ev => {
      const chip = document.createElement('button');
      chip.type = 'button';
      const chipCls = ev.kind === 'makeup'
        ? 'cal-chip--makeup'
        : ev.confirmed === 0
          ? 'cal-chip--rental-pend'
          : ev.handed_over !== 0 && ev.start <= day
            ? 'cal-chip--rental-out'
            : 'cal-chip--rental-res';
      chip.className = 'cal-chip ' + chipCls;
      chip.textContent = ev.kind === 'makeup' ? `${fmtTimeOnly(ev.slot)} Makeup` : pieceName(ev);
      chip.onclick = e => {
        e.stopPropagation();
        calSelectedDay = iso;
        selectBooking({ kind: ev.kind, id: ev.id }, true);
      };
      evWrap.append(chip);
    });
    if (evs.length > 3) {
      const more = document.createElement('span');
      more.className = 'cal-more';
      more.textContent = `+${evs.length - 3} more`;
      evWrap.append(more);
    }
    cell.onclick = () => { calSelectedDay = iso; render(); };
    grid.append(cell);
  }
  canvas.append(shell);

  // Selected day breakdown panel directly below month grid
  if (calSelectedDay) {
    const dayEvs = eventsForDay(calSelectedDay);
    const panel = document.createElement('div');
    panel.className = 'cal-day-drawer';
    panel.innerHTML = `<div class="cal-day-head"><span>${esc(fmtFullDate(calSelectedDay))}</span><span>${dayEvs.length} ${dayEvs.length === 1 ? 'booking' : 'bookings'}</span></div>`;
    if (!dayEvs.length) {
      const p = document.createElement('p');
      p.className = 'form-hint';
      p.style.padding = '14px 16px';
      p.textContent = 'No rentals or makeup bookings on this date.';
      panel.append(p);
    } else {
      for (const r of dayEvs) panel.append(buildLedgerRow(r));
    }
    canvas.append(panel);
  }
}

// === VIEW 3: VISUAL WARDROBE STOCK BOARD ===
function renderWardrobe() {
  const toolbar = $('#view-toolbar');
  const canvas = $('#view-canvas');
  const day = manilaToday();
  const q = searchQuery.trim().toLowerCase();
  const cats = ['All', 'Modern Barong', 'Classic Barong', 'Formal Wear', 'Statement & Creative Wear', 'Accessories'];

  toolbar.innerHTML = `
    <div class="seg-group" role="group" aria-label="Wardrobe category">
      ${cats.map(c => `<button type="button" data-wcat="${esc(c)}" aria-pressed="${wardrobeCat === c}">${esc(c === 'Statement & Creative Wear' ? 'Creative Wear' : c)}</button>`).join('')}
    </div>
  `;
  toolbar.querySelectorAll('[data-wcat]').forEach(b => b.onclick = () => { wardrobeCat = b.dataset.wcat; render(); });

  const items = catalogList.filter(item => {
    if (wardrobeCat !== 'All' && item[2] !== wardrobeCat) return false;
    if (!q) return true;
    return [item[0], item[1], item[2], item[3]].join(' ').toLowerCase().includes(q);
  });

  canvas.replaceChildren();
  const grid = document.createElement('div');
  grid.className = 'stock-grid';

  for (const item of items) {
    const [id, name, cat, size] = item;
    const itemRentals = records.rentals.filter(r => (r.item === id || rowAccessories(r).includes(id)) && (r.confirmed === 0 || r.confirmed === 1));
    const outNow = itemRentals.find(r => r.confirmed === 1 && r.handed_over !== 0 && r.start <= day && r.end >= day);
    const reserved = itemRentals.find(r => r.confirmed === 1 && r.end >= day);
    const pending = itemRentals.find(r => r.confirmed === 0);
    const primaryBooking = outNow || reserved || pending || null;
    const nextFree = nextFreeForPiece(id, day);

    let statusPill = '<span class="pill pill--ok">Available</span>';
    let holderText = 'Ready for booking';
    if (outNow) {
      statusPill = '<span class="pill pill--out">Out now</span>';
      const pairedNote = outNow.item !== id ? `With ${pieceName({ ...outNow, kind: 'rental' })} · ` : '';
      holderText = `${pairedNote}${outNow.name} · Next avail. ${fmtShortDate(nextFree)}`;
    } else if (reserved) {
      statusPill = '<span class="pill pill--confirmed">Reserved</span>';
      const pairedNote = reserved.item !== id ? `With ${pieceName({ ...reserved, kind: 'rental' })} · ` : '';
      holderText = `${pairedNote}${reserved.name} · ${fmtShortDate(reserved.start)} to ${fmtShortDate(reserved.end)}`;
    } else if (pending) {
      statusPill = '<span class="pill pill--pending">Pending</span>';
      const pairedNote = pending.item !== id ? `Paired w/ ${pieceName({ ...pending, kind: 'rental' })} · ` : '';
      holderText = `${pairedNote}Request by ${pending.name}`;
    }

    const card = document.createElement('article');
    card.className = 'stock-card';
    card.innerHTML = `
      <div class="stock-media">
        <img src="${pieceThumbUrl(id)}" alt="${esc(name)}" loading="lazy">
        <div class="stock-status">${statusPill}</div>
      </div>
      <div class="stock-body">
        <h3 class="stock-name">${esc(name)}</h3>
        <div class="stock-meta">${esc(cat)} · ${esc(sizeLabel(size))}</div>
        <div class="stock-holder">${esc(holderText)}</div>
        <div class="stock-foot">
          ${primaryBooking ? '<button type="button" class="btn-secondary" data-inspect>Inspect</button>' : ''}
          <button type="button" class="btn-primary" data-book>Log rental</button>
        </div>
      </div>
    `;
    if (primaryBooking) {
      card.querySelector('[data-inspect]').onclick = () => selectBooking({ kind: 'rental', id: primaryBooking.id }, true);
    }
    card.querySelector('[data-book]').onclick = () => openNewDialog('rental', id);
    grid.append(card);
  }
  canvas.append(grid);
}

// === VIEW 4: ARCHIVE & LEDGER + CSV EXPORT ===
function exportArchiveCsv(rows) {
  const cols = ['Kind', 'ID', 'Status', 'Piece / Guests', 'Size', 'Included Accessories', 'Customer', 'Contact', 'Source', 'Start', 'End', 'Event', 'Rental Price', 'Down Payment', 'Security Deposit', 'Notes'];
  const csvEsc = v => {
    let s = String(v ?? '');
    if (/^[\t\r\n ]*[=+\-@]/.test(s) || /^[\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const lines = [cols.map(csvEsc).join(',')];
  for (const r of rows) {
    const st = { 0: 'Pending', 1: 'Confirmed', 2: 'Returned', '-1': 'Cancelled', '-2': 'Declined' }[r.confirmed] || String(r.confirmed);
    const accText = r.kind === 'rental' ? accessoryNames(rowAccessories(r)).join('; ') : '';
    lines.push([
      r.kind,
      r.id,
      st,
      pieceName(r),
      r.size || '',
      accText,
      r.name,
      r.contact,
      r.source,
      r.kind === 'rental' ? r.start : r.slot,
      r.kind === 'rental' ? r.end : (r.until || r.estimated_end || ''),
      r.event || '',
      r.rental_price || '',
      r.down_payment_status || '',
      r.deposit_status || '',
      r.message || '',
    ].map(csvEsc).join(','));
  }
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kcreation-bookings-${manilaToday()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('CSV exported', `${rows.length} records downloaded.`);
}

function renderArchive() {
  const toolbar = $('#view-toolbar');
  const canvas = $('#view-canvas');
  const day = manilaToday();
  const q = searchQuery.trim().toLowerCase();

  toolbar.innerHTML = `
    <div class="seg-group" role="group" aria-label="History log filter">
      <button type="button" data-arch="all" aria-pressed="${archiveFilter === 'all'}">All log</button>
      <button type="button" data-arch="active" aria-pressed="${archiveFilter === 'active'}">Active &amp; pending</button>
      <button type="button" data-arch="returned" aria-pressed="${archiveFilter === 'returned'}">Returned</button>
      <button type="button" data-arch="cancelled" aria-pressed="${archiveFilter === 'cancelled'}">Cancelled</button>
      <button type="button" data-arch="declined" aria-pressed="${archiveFilter === 'declined'}">Declined</button>
    </div>
    <div class="toolbar-actions">
      <button type="button" class="btn-secondary" id="export-csv">Export CSV</button>
    </div>
  `;
  toolbar.querySelectorAll('[data-arch]').forEach(b => b.onclick = () => { archiveFilter = b.dataset.arch; render(); });

  let rows = allRows();
  if (archiveFilter === 'active') rows = rows.filter(r => r.confirmed === 0 || isActive(r, day) || (r.kind === 'rental' && r.confirmed === 1));
  else if (archiveFilter === 'returned') rows = rows.filter(r => r.confirmed === 2);
  else if (archiveFilter === 'cancelled') rows = rows.filter(r => r.confirmed === -1);
  else if (archiveFilter === 'declined') rows = rows.filter(r => r.confirmed === -2);
  rows = rows.filter(r => matchesSearch(r, q));
  rows.sort((a, b) => b.id - a.id || b.sortKey.localeCompare(a.sortKey));

  toolbar.querySelector('#export-csv').onclick = () => exportArchiveCsv(rows);

  canvas.replaceChildren();
  if (!rows.length) {
    canvas.innerHTML = `<div class="empty-state"><h3>No records in this view</h3><p>Logged rentals, makeup appointments, returned bookings, and declined requests appear in your History log.</p></div>`;
    return;
  }
  const ledger = document.createElement('div');
  ledger.className = 'ledger';
  for (const r of rows) ledger.append(buildLedgerRow(r, { showRowTools: true }));
  canvas.append(ledger);
}

// === RIGHT-HAND LIVE ATELIER INSPECTOR ===
const KIAN_MESSENGER_URL = 'https://www.messenger.com/';
const KIAN_FB_PAGE_INBOX_URL = 'https://business.facebook.com/latest/inbox/all';

function statusLinkFor(row) {
  return `${location.origin}/?check=${encodeURIComponent(bookingRefCode(row))}`;
}
function buildQuickReply(row, mode) {
  const first = (row.name || 'there').split(/\s+/)[0];
  const ref = bookingRefCode(row);
  const link = statusLinkFor(row);
  if (row.kind === 'makeup') {
    if (mode === 'confirm') {
      return `Hi ${first}! Your KCreation makeup appointment (${ref}) for ${row.guests} ${row.guests === 1 ? 'person' : 'people'} on ${fmtDateTime(row.slot)} is confirmed. Check status anytime: ${link}`;
    }
    if (mode === 'decline') {
      return `Hi ${first}, thank you for booking with KCreation (${ref}) for ${fmtDateTime(row.slot)}. Unfortunately that slot is unavailable right now. Message us if you would like to check another open time!`;
    }
    return `Hi ${first}, quick reminder for your upcoming KCreation makeup session (${ref}) on ${fmtDateTime(row.slot)}. Looking forward to seeing you!`;
  }
  const piece = pieceName(row);
  const accNames = accessoryNames(rowAccessories(row));
  const pieceWithAcc = accNames.length ? `${piece} (with ${accNames.join(', ')})` : piece;
  const dates = `${fmtShortDate(row.start)} to ${fmtShortDate(row.end)}`;
  if (mode === 'confirm') {
    const pricePart = row.rental_price ? ` Rental price is ${peso(row.rental_price)} (remaining balance after ₱500 down payment: ${peso(Math.max(0, row.rental_price - DOWN_PAYMENT))}).` : '';
    return `Hi ${first}! Your KCreation booking (${ref}) for ${pieceWithAcc} (${sizeLabel(row.size)}) on ${dates} is Booking Confirmed.${pricePart} Please return all rented items within 3 calendar days after your event. Check live status: ${link}`;
  }
  if (mode === 'decline') {
    return `Hi ${first}, thank you for requesting ${pieceWithAcc} from KCreation (${ref}, ${dates}). Unfortunately that piece is not available for those dates. Let us know if you would like to pick another outfit or open dates!`;
  }
  if (mode === 'gcash') {
    return `Hi ${first}! We received your KCreation rental request (${ref}) for ${pieceWithAcc} (${dates}). To reserve your booking, please send the ₱500 down payment and separate ₱1,000 refundable security deposit via GCash/InstaPay (Recipient: ${CONFIRMED_RECIPIENT}) and send your receipt screenshot here so Kian can confirm. Track status: ${link}`;
  }
  const dueIso = row.event ? addDays(row.event, 3) : row.end;
  return `Hi ${first}! Friendly reminder from KCreation (${ref}) that ${pieceWithAcc} is due for return on or before ${fmtFullDate(dueIso)} (within 3 calendar days after your event). Once returned in good condition, your ₱1,000 refundable deposit will be returned right away. Thank you!`;
}
function defaultNotifyMode(row) {
  if (notifyHint && notifyHint.kind === row.kind && notifyHint.id === row.id) return notifyHint.mode;
  if (row.confirmed === -1 || row.confirmed === -2) return 'decline';
  if (row.confirmed === 0 && row.kind === 'rental') return 'gcash';
  return 'confirm';
}
function parseContactChannels(contact, explicitEmail = '') {
  const trimmed = (contact || '').trim();
  const cleanExplicit = (explicitEmail || '').trim();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanExplicit)
    ? cleanExplicit
    : (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : '');
  const rawDigits = trimmed.replace(/[^+\d]/g, '');
  const phone = rawDigits.length >= 10 ? rawDigits : '';
  return { email, phone };
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied to clipboard', label);
  } catch {
    showToast('Copy failed', 'Select and copy manually.');
  }
}

function contactActionsHtml(contact, explicitEmail = '') {
  const { email, phone } = parseContactChannels(contact, explicitEmail);
  const links = [];
  if (phone) {
    links.push(`<a class="quick-link" href="tel:${esc(phone)}">Call</a>`);
  }
  if (email) {
    links.push(`<span class="quick-link">Email ready</span>`);
  }
  links.push(`<button type="button" class="quick-link" id="copy-contact-btn">Copy contact</button>`);
  return links.join('');
}

function renderDailyBriefing() {
  inspectorTitle.textContent = "Today's briefing";
  inspectorClose.hidden = true;
  inspectorBody.replaceChildren();

  const day = manilaToday();
  const rows = allRows();
  const pending = rows.filter(r => r.confirmed === 0);
  const due = rows.filter(r => { const d = dueInfo(r, day); return d && d.delta <= 3; });
  const unverified = rows.filter(r => r.kind === 'rental' && r.confirmed === 1 && isActive(r, day) && (r.down_payment_status !== 'received' || r.deposit_status === 'unverified'));

  const addBriefBlock = (heading, items, emptyText, subFn) => {
    const sec = document.createElement('section');
    sec.className = 'brief-section';
    sec.innerHTML = `<h3>${esc(heading)}</h3>`;
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'form-hint';
      p.textContent = emptyText;
      sec.append(p);
    } else {
      const list = document.createElement('div');
      list.className = 'brief-list';
      items.slice(0, 5).forEach(item => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'brief-item';
        b.innerHTML = `<div><strong>${esc(pieceName(item))}</strong><span>${esc(subFn(item))}</span></div><span class="pill">#${item.id}</span>`;
        b.onclick = () => selectBooking({ kind: item.kind, id: item.id }, true);
        list.append(b);
      });
      sec.append(list);
    }
    inspectorBody.append(sec);
  };

  addBriefBlock(
    `Needs review (${pending.length})`,
    pending,
    'No pending customer requests right now.',
    r => `${r.name} · ${r.kind === 'rental' ? fmtShortDate(r.start) : fmtDateTime(r.slot)}`
  );
  addBriefBlock(
    `Return radar (${due.length})`,
    due,
    'No handed-over rentals due within the next 3 days.',
    r => `${r.name} · ${dueInfo(r, day).label}`
  );
  addBriefBlock(
    `Payment checks (${unverified.length})`,
    unverified,
    'All active bookings have verified down payment and deposit.',
    r => `${r.name} · Down: ${DOWN_LABELS[r.down_payment_status]}, Deposit: ${DEPOSIT_LABELS[r.deposit_status]}`
  );
}

function renderInspector() {
  const row = findRow(selectedRef);
  if (!row) {
    selectedRef = null;
    inspectorDirty = false;
    closeMobileInspector();
    renderDailyBriefing();
    return;
  }

  const day = manilaToday();
  const rental = row.kind === 'rental';
  const editable = row.confirmed === 0 || row.confirmed === 1;
  const pill = rowStatusPill(row, day);
  const due = dueInfo(row, day);

  inspectorTitle.textContent = `${bookingRefCode(row)} · ${rental ? 'Rental' : 'Makeup'}`;
  inspectorClose.hidden = false;
  inspectorBody.replaceChildren();

  const thumbHtml = rental
    ? `<div class="insp-thumb"><img src="${pieceThumbUrl(row.item)}" alt=""></div>`
    : `<div class="insp-thumb row-thumb--makeup"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5 11.7 8.3 16.5 10l-4.8 1.7L10 16.5l-1.7-4.8L3.5 10l4.8-1.7Z"/></svg></div>`;

  const activeNotifyMode = defaultNotifyMode(row);
  const activeHint = notifyHint && notifyHint.kind === row.kind && notifyHint.id === row.id ? notifyHint.text : '';
  const { email: clientEmail, phone: clientPhone } = parseContactChannels(row.contact, row.email);
  const notifyModes = rental
    ? [['confirm', 'Confirmed'], ['gcash', 'GCash'], ['decline', 'Declined'], ['return', 'Return']]
    : [['confirm', 'Confirmed'], ['decline', 'Declined'], ['reminder', 'Reminder']];

  const wrap = document.createElement('div');
  wrap.style.display = 'grid';
  wrap.style.gap = '16px';
  wrap.innerHTML = `
    <div class="insp-hero">
      ${thumbHtml}
      <div class="insp-hero-copy">
        <h3>${esc(pieceName(row))}${rental ? ` · ${esc(sizeLabel(row.size))}` : ''}</h3>
        <p>${esc(bookingRefCode(row))} · ${esc(row.source)} · Booked ${esc(row.booked_on || fmtShortDate(row.start || row.slot.slice(0, 10)))}</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">
          <span class="pill ${pill.cls}">${esc(pill.text)}</span>
          ${due ? `<span class="pill ${due.delta < 0 ? 'pill--alert' : due.delta <= 3 ? 'pill--pending' : ''}">${esc(due.label)}</span>` : ''}
        </div>
      </div>
    </div>

    <div class="insp-block">
      <h4>Client &amp; notify</h4>
      <div class="client-row">
        <div>
          <strong>${esc(row.name)}</strong>
          <span>${esc(row.contact)}${row.email && row.email !== row.contact ? ` · ${esc(row.email)}` : ''}</span>
        </div>
      </div>
      <div class="quick-links">${contactActionsHtml(row.contact, row.email)}</div>
      ${activeHint ? `<div class="notify-banner">${esc(activeHint)}</div>` : ''}
      <div class="notify-tabs" role="group" aria-label="Reply template">
        ${notifyModes.map(([m, lbl]) => `<button type="button" class="notify-tab" data-notify-mode="${m}" aria-pressed="${m === activeNotifyMode}">${esc(lbl)}</button>`).join('')}
      </div>
      <textarea class="notify-preview" id="notify-preview" aria-label="Client message template">${esc(buildQuickReply(row, activeNotifyMode))}</textarea>
      <div class="channel-grid">
        ${clientPhone ? `<a class="channel-btn channel-btn--primary" id="send-sms-btn" href="#">Send SMS</a>` : ''}
        ${clientEmail ? `<a class="channel-btn channel-btn--primary" id="send-email-btn" href="#">Send Email</a>` : ''}
        <button type="button" class="channel-btn" id="open-messenger-btn">Copy &amp; Messenger</button>
        <button type="button" class="channel-btn" id="open-fbpage-btn">Copy &amp; FB Page</button>
        <button type="button" class="channel-btn channel-btn--full" id="copy-notify-btn">Copy message</button>
      </div>
    </div>
  `;

  wrap.querySelector('#copy-contact-btn').onclick = () => copyText(row.contact, 'Client contact copied.');
  const previewEl = wrap.querySelector('#notify-preview');
  const smsBtn = wrap.querySelector('#send-sms-btn');
  const emailBtn = wrap.querySelector('#send-email-btn');
  let currentMode = activeNotifyMode;
  const syncChannelLinks = () => {
    const msg = previewEl.value.trim();
    if (smsBtn && clientPhone) {
      smsBtn.href = `sms:${clientPhone}?body=${encodeURIComponent(msg)}`;
    }
    if (emailBtn && clientEmail) {
      const subj = currentMode === 'decline'
        ? `KCreation Booking Update (${bookingRefCode(row)})`
        : `KCreation ${rental ? 'Rental' : 'Makeup'} Confirmation (${bookingRefCode(row)})`;
      emailBtn.href = `mailto:${clientEmail}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(msg)}`;
    }
  };
  syncChannelLinks();
  previewEl.addEventListener('input', syncChannelLinks);
  wrap.querySelectorAll('[data-notify-mode]').forEach(btn => {
    btn.onclick = () => {
      currentMode = btn.dataset.notifyMode;
      wrap.querySelectorAll('[data-notify-mode]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      previewEl.value = buildQuickReply(row, currentMode);
      syncChannelLinks();
    };
  });
  wrap.querySelector('#copy-notify-btn').onclick = () => copyText(previewEl.value.trim(), 'Ready to paste into Messenger, SMS, or IG.');
  wrap.querySelector('#open-messenger-btn').onclick = async () => {
    await copyText(previewEl.value.trim(), 'Copied! Paste into Messenger to send.');
    window.open(KIAN_MESSENGER_URL, '_blank', 'noopener');
  };
  wrap.querySelector('#open-fbpage-btn').onclick = async () => {
    await copyText(previewEl.value.trim(), 'Copied! Paste into KCreations FB Page Inbox.');
    window.open(KIAN_FB_PAGE_INBOX_URL, '_blank', 'noopener');
  };

  if (editable || inspectorEditFull) {
    const editForm = document.createElement('form');
    editForm.className = 'insp-block';
    editForm.id = 'insp-form';
    const sourceOptions = ALL_SOURCES.map(s => `<option value="${esc(s)}" ${row.source === s ? 'selected' : ''}>${esc(s)}</option>`).join('');
    const showFullClientFields = inspectorEditFull;
    const clientFieldsHtml = showFullClientFields ? `
      <div class="field-row">
        <label class="field"><span>Customer name</span><input name="name" value="${esc(row.name)}" required maxlength="100"></label>
        <label class="field"><span>Booking source</span><select name="source">${sourceOptions}</select></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Phone, email, or chat handle</span><input name="contact" value="${esc(row.contact)}" required maxlength="160"></label>
        <label class="field"><span>Customer email <small>(optional)</small></span><input name="email" type="email" value="${esc(row.email || '')}" maxlength="160" placeholder="client@gmail.com"></label>
      </div>
      ${rental ? `
        <div class="field-row">
          <label class="field"><span>Category</span><select name="category" id="insp-category"></select></label>
          <label class="field"><span>Garment or accessory</span><select name="item" id="insp-item"></select></label>
        </div>` : `<label class="field"><span>Number of people</span><input name="guests" type="number" min="1" max="99" value="${esc(row.guests)}" required></label>`}
    ` : '';

    const inspAccSet = new Set(rental ? rowAccessories(row) : []);

    if (rental) {
      const checkedHanded = row.confirmed === 1 ? row.handed_over !== 0 : row.start <= day;
      editForm.innerHTML = `
        <div class="insp-block-head">
          <h4>${inspectorEditFull ? 'Edit full booking record' : 'Schedule & payment verification'}</h4>
          ${editable ? `<button type="button" class="link-btn" id="toggle-full-edit">${inspectorEditFull ? 'Compact view' : 'Edit client / piece'}</button>` : ''}
        </div>
        ${clientFieldsHtml}
        <div class="field-row">
          <label class="field"><span>Pickup date</span><input name="start" type="date" value="${esc(row.start)}" required></label>
          <label class="field"><span>Return date</span><input name="end" type="date" value="${esc(row.end)}" required></label>
        </div>
        <div class="field-row">
          <label class="field"><span>Event date <small>(opt.)</small></span><input name="event" type="date" value="${esc(row.event || '')}"></label>
          <label class="field"><span>Booked on</span><input name="booked_on" type="date" value="${esc(row.booked_on || day)}"></label>
        </div>
        <div class="desk-acc-block">
          <div class="desk-acc-head">
            <button type="button" class="desk-acc-toggle" id="insp-acc-toggle" aria-expanded="true" aria-controls="insp-acc-body">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 11.7 8.3 16.5 10l-4.8 1.7L10 16.5l-1.7-4.8L3.5 10l4.8-1.7Z"/></svg>
              <span>Match &amp; pair accessories</span>
              <span class="desk-acc-count" id="insp-acc-count" hidden></span>
            </button>
            <button type="button" class="link-btn" id="insp-acc-clear" hidden>Clear</button>
          </div>
          <div id="insp-acc-body" class="desk-acc-body">
            <div class="desk-acc-grid" id="insp-acc-grid"></div>
          </div>
        </div>
        <label class="field"><span>Rental price in ₱ <small>(optional)</small></span><input name="rental_price" type="number" min="1" max="1000000" step="1" value="${esc(row.rental_price ?? '')}" placeholder="Price on request"></label>
        <p class="balance-strip" id="insp-balance"></p>
        <div class="field-row">
          <label class="field"><span>Down payment (₱500)</span>
            <select name="down_payment_status">
              <option value="unverified" ${row.down_payment_status !== 'received' ? 'selected' : ''}>Not yet verified</option>
              <option value="received" ${row.down_payment_status === 'received' ? 'selected' : ''}>Verified received (₱500)</option>
            </select>
          </label>
          <label class="field"><span>Refundable deposit (₱1,000)</span>
            <select name="deposit_status">
              <option value="unverified" ${row.deposit_status === 'unverified' ? 'selected' : ''}>Not yet verified</option>
              <option value="received" ${row.deposit_status === 'received' ? 'selected' : ''}>Verified held (₱1,000)</option>
              <option value="returned" ${row.deposit_status === 'returned' ? 'selected' : ''}>Returned to client</option>
            </select>
          </label>
        </div>
        <label class="check-field"><input type="checkbox" name="handed_over" value="1" ${checkedHanded ? 'checked' : ''}><span>Items handed over (mark currently rented)</span></label>
        <label class="field"><span>Notes &amp; fitting details</span><textarea name="message" maxlength="1000">${esc(row.message || '')}</textarea></label>
        <p class="form-error" id="insp-error" role="status"></p>
        <div class="insp-actions">
          <button type="submit" class="btn-primary" id="insp-save" data-mode="${!editable || row.confirmed === 1 ? 'edit' : 'confirm'}">${!editable ? 'Save record changes' : row.confirmed === 1 ? 'Save booking updates' : inspectorEditFull ? 'Save & confirm booking' : 'Approve & confirm booking'}</button>
          ${row.confirmed === 0 && inspectorEditFull ? `<button type="button" class="btn-secondary" id="insp-save-pending">Save edits (keep pending)</button>` : ''}
          ${!editable ? `<button type="button" class="btn-secondary" id="insp-stop-edit">Done editing</button>` : ''}
          ${row.confirmed === 1 && row.start <= day ? `
            <button type="button" class="btn-secondary" id="insp-return">${row.deposit_status === 'received' ? 'Mark returned & refund ₱1,000 deposit' : 'Mark returned'}</button>
          ` : ''}
          <div class="insp-actions-row">
            ${editable ? `<button type="button" class="btn-secondary" id="insp-cancel">${row.confirmed === 1 ? 'Cancel booking' : 'Decline request'}</button>` : ''}
            <button type="button" class="btn-danger" id="insp-delete">Delete record</button>
          </div>
        </div>
      `;
    } else {
      const endVal = row.until || row.estimated_end || '';
      editForm.innerHTML = `
        <div class="insp-block-head">
          <h4>${inspectorEditFull ? 'Edit makeup record' : 'Makeup session schedule'}</h4>
          ${editable ? `<button type="button" class="link-btn" id="toggle-full-edit">${inspectorEditFull ? 'Compact view' : 'Edit client / party'}</button>` : ''}
        </div>
        ${clientFieldsHtml}
        <div class="field-row">
          <label class="field"><span>Start time</span><input name="slot" type="datetime-local" value="${esc(row.slot)}" required></label>
          <label class="field"><span>End time</span><input name="until" type="datetime-local" value="${esc(endVal)}" required></label>
        </div>
        <label class="field"><span>Notes &amp; occasion</span><textarea name="message" maxlength="1000">${esc(row.message || '')}</textarea></label>
        <p class="form-error" id="insp-error" role="status"></p>
        <div class="insp-actions">
          <button type="submit" class="btn-primary" id="insp-save" data-mode="${!editable || row.confirmed === 1 ? 'edit' : 'confirm'}">${!editable ? 'Save record changes' : row.confirmed === 1 ? 'Save session updates' : inspectorEditFull ? 'Save & confirm appointment' : 'Confirm makeup appointment'}</button>
          ${row.confirmed === 0 && inspectorEditFull ? `<button type="button" class="btn-secondary" id="insp-save-pending">Save edits (keep pending)</button>` : ''}
          ${!editable ? `<button type="button" class="btn-secondary" id="insp-stop-edit">Done editing</button>` : ''}
          <div class="insp-actions-row">
            ${editable ? `<button type="button" class="btn-secondary" id="insp-cancel">${row.confirmed === 1 ? 'Cancel appointment' : 'Decline request'}</button>` : ''}
            <button type="button" class="btn-danger" id="insp-delete">Delete record</button>
          </div>
        </div>
      `;
    }

    const toggleFullBtn = editForm.querySelector('#toggle-full-edit');
    if (toggleFullBtn) {
      toggleFullBtn.onclick = () => {
        inspectorEditFull = !inspectorEditFull;
        inspectorDirty = false;
        renderInspector();
      };
    }
    const stopEditBtn = editForm.querySelector('#insp-stop-edit');
    if (stopEditBtn) {
      stopEditBtn.onclick = () => {
        inspectorEditFull = false;
        inspectorDirty = false;
        renderInspector();
      };
    }

    const updateInspBalance = () => {
      const el = editForm.querySelector('#insp-balance');
      if (!el) return;
      const raw = editForm.elements.rental_price.value.trim();
      const price = /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
      el.textContent = price !== null
        ? `Down payment: ${peso(DOWN_PAYMENT)} · Remaining balance: ${peso(Math.max(0, price - DOWN_PAYMENT))} · Refundable deposit (separate): ${peso(SECURITY_DEPOSIT)}`
        : `Down payment: ${peso(DOWN_PAYMENT)} · Remaining balance: Uncalculated · Refundable deposit (separate): ${peso(SECURITY_DEPOSIT)}`;
    };
    if (rental) {
      if (showFullClientFields) {
        populateCategoryAndPieces(editForm.querySelector('#insp-category'), editForm.querySelector('#insp-item'), row.item);
      }
      const inspAccClear = editForm.querySelector('#insp-acc-clear');
      const inspAccToggle = editForm.querySelector('#insp-acc-toggle');
      const inspAccBody = editForm.querySelector('#insp-acc-body');
      const syncInspAcc = () => {
        const activeItem = editForm.elements.namedItem('item')?.value || row.item;
        renderDeskAccessoryPicker({
          gridEl: editForm.querySelector('#insp-acc-grid'),
          countEl: editForm.querySelector('#insp-acc-count'),
          selectedSet: inspAccSet,
          mainItemId: activeItem,
          start: editForm.elements.start.value,
          end: editForm.elements.end.value,
          excludeBookingId: row.id,
          onChange: () => {
            inspectorDirty = true;
            if (inspAccClear) inspAccClear.hidden = inspAccSet.size === 0;
          },
        });
        if (inspAccClear) inspAccClear.hidden = inspAccSet.size === 0;
      };
      if (inspAccToggle && inspAccBody) {
        inspAccToggle.onclick = () => {
          const open = inspAccBody.hidden;
          inspAccBody.hidden = !open;
          inspAccToggle.setAttribute('aria-expanded', String(open));
        };
      }
      if (inspAccClear) {
        inspAccClear.onclick = () => {
          inspAccSet.clear();
          inspectorDirty = true;
          syncInspAcc();
        };
      }
      syncInspAcc();
      editForm.elements.start.addEventListener('input', syncInspAcc);
      editForm.elements.end.addEventListener('input', syncInspAcc);
      editForm.elements.namedItem('item')?.addEventListener('change', syncInspAcc);
      updateInspBalance();
      syncRentalDateBounds(editForm);
      editForm.elements.rental_price.oninput = () => { inspectorDirty = true; updateInspBalance(); };
    }
    editForm.addEventListener('input', () => { inspectorDirty = true; });
    editForm.addEventListener('change', () => { inspectorDirty = true; });

    async function submitInspectorForm(mode) {
      if (saving) return;
      if (!editForm.reportValidity()) return;
      const saveB = editForm.querySelector('#insp-save');
      const errEl = editForm.querySelector('#insp-error');
      errEl.textContent = '';
      saving = saveB.disabled = true;
      try {
        const fields = Object.fromEntries(new FormData(editForm));
        delete fields.category;
        if (rental) {
          fields.handed_over = editForm.elements.handed_over.checked ? 1 : 0;
          fields.accessories = [...inspAccSet];
        }
        let result;
        if (mode === 'confirm' && inspectorEditFull && row.confirmed === 0) {
          // Save client/piece edits first, then confirm booking cleanly
          await api({ ...fields, kind: row.kind, action: 'edit', id: row.id });
          result = await api({ ...fields, kind: row.kind, action: 'confirm', id: row.id });
        } else {
          result = await api({ ...fields, kind: row.kind, action: mode, id: row.id });
        }
        inspectorDirty = false;
        if (!editable || mode === 'confirm') inspectorEditFull = false;
        if (mode === 'confirm') {
          notifyHint = { kind: row.kind, id: row.id, mode: 'confirm', text: 'Confirmed! Tap Send SMS, Email, Messenger, or FB Page below to notify the client.' };
        }
        showToast(result.message, mode === 'confirm' ? 'Ready to notify client in Inspector.' : '');
        await refresh(true);
      } catch (err) {
        errEl.textContent = err.message;
      } finally {
        saving = saveB.disabled = false;
      }
    }

    editForm.onsubmit = e => {
      e.preventDefault();
      const mode = editForm.querySelector('#insp-save').dataset.mode;
      submitInspectorForm(mode);
    };
    const savePendingBtn = editForm.querySelector('#insp-save-pending');
    if (savePendingBtn) {
      savePendingBtn.onclick = () => submitInspectorForm('edit');
    }

    const returnBtn = editForm.querySelector('#insp-return');
    if (returnBtn) {
      returnBtn.onclick = async () => {
        if (saving) return;
        const shouldRefund = row.deposit_status === 'received';
        const q = shouldRefund
          ? 'Mark this rental returned, record the ₱1,000 security deposit as returned, and release its dates?'
          : 'Mark this rental returned and release its reserved dates?';
        if (!window.confirm(q)) return;
        saving = returnBtn.disabled = true;
        try {
          if (shouldRefund) {
            await api({
              kind: 'rental', action: 'edit', id: row.id,
              deposit_status: 'returned',
            });
          }
          const result = await api({ kind: 'rental', action: 'return', id: row.id });
          inspectorDirty = false;
          inspectorEditFull = false;
          showToast(result.message, shouldRefund ? 'Deposit recorded as returned.' : '');
          await refresh(true);
        } catch (err) {
          editForm.querySelector('#insp-error').textContent = err.message;
        } finally {
          saving = returnBtn.disabled = false;
        }
      };
    }

    const cancelBtn = editForm.querySelector('#insp-cancel');
    if (cancelBtn) {
      cancelBtn.onclick = async () => {
        if (saving) return;
        const q = row.confirmed === 1
          ? (rental
            ? 'Rental policy states confirmed bookings cannot be cancelled. Cancel this booking anyway as studio owner and release the dates?'
            : 'Cancel this confirmed makeup appointment?')
          : 'Decline this website request?';
        if (!window.confirm(q)) return;
        saving = true;
        try {
          const result = await api({ kind: row.kind, action: 'cancel', id: row.id });
          inspectorDirty = false;
          inspectorEditFull = false;
          notifyHint = { kind: row.kind, id: row.id, mode: 'decline', text: 'Updated! Send the decline/cancellation message below to notify the client.' };
          showToast(result.message, 'Decline message ready to send in Inspector.');
          await refresh(true);
        } catch (err) {
          editForm.querySelector('#insp-error').textContent = err.message;
        } finally {
          saving = false;
        }
      };
    }

    editForm.querySelector('#insp-delete').onclick = () => handleDeleteBooking(row);
    wrap.append(editForm);
  } else {
    // History record summary with explicit Edit and Delete buttons
    const summary = document.createElement('div');
    summary.className = 'insp-block';
    const priceLine = rental
      ? `Rental price: ${row.rental_price ? peso(row.rental_price) : 'Unset'} · Down payment: ${DOWN_LABELS[row.down_payment_status]} · Security deposit: ${DEPOSIT_LABELS[row.deposit_status]}`
      : `Session: ${fmtDateTime(row.slot)} to ${fmtTimeOnly(row.until || row.estimated_end)}`;
    const histAccNames = rental ? accessoryNames(rowAccessories(row)) : [];
    summary.innerHTML = `
      <h4>History record</h4>
      <p class="balance-strip">${esc(priceLine)}</p>
      ${rental ? `<p class="form-hint">Dates: ${esc(fmtShortDate(row.start))} to ${esc(fmtShortDate(row.end))}${row.event ? ` · Event ${esc(fmtShortDate(row.event))}` : ''}</p>` : ''}
      ${histAccNames.length ? `<p class="balance-strip"><strong>Included accessories:</strong> ${esc(histAccNames.join(', '))}</p>` : ''}
      ${row.message ? `<p class="balance-strip"><strong>Notes:</strong> ${esc(row.message)}</p>` : ''}
      <div class="insp-actions-row">
        <button type="button" class="btn-secondary" id="hist-edit-btn">Edit record</button>
        <button type="button" class="btn-danger" id="hist-delete-btn">Delete record</button>
      </div>
    `;
    summary.querySelector('#hist-edit-btn').onclick = () => {
      inspectorEditFull = true;
      renderInspector();
    };
    summary.querySelector('#hist-delete-btn').onclick = () => handleDeleteBooking(row);
    wrap.append(summary);
  }

  inspectorBody.append(wrap);
}

function openMobileInspector() {
  inspectorEl.classList.add('is-open');
  if (window.innerWidth <= 1120) inspectorScrim.hidden = false;
}
function closeMobileInspector() {
  inspectorEl.classList.remove('is-open');
  inspectorScrim.hidden = true;
}

function selectBooking(ref, openDrawer = false, editFull = false) {
  selectedRef = ref;
  inspectorEditFull = editFull;
  inspectorDirty = false;
  render();
  if (openDrawer) openMobileInspector();
}

// === NEW BOOKING DIALOG ===
let newDialogKind = 'rental';
const newAccSet = new Set();
function syncNewAccPicker() {
  const clearBtn = $('#new-acc-clear');
  renderDeskAccessoryPicker({
    gridEl: $('#new-acc-grid'),
    countEl: $('#new-acc-count'),
    selectedSet: newAccSet,
    mainItemId: form.elements.namedItem('item')?.value || '',
    start: form.elements.start?.value || '',
    end: form.elements.end?.value || '',
    excludeBookingId: 0,
    onChange: () => {
      if (clearBtn) clearBtn.hidden = newAccSet.size === 0;
    },
  });
  if (clearBtn) clearBtn.hidden = newAccSet.size === 0;
}
$('#new-acc-toggle')?.addEventListener('click', () => {
  const body = $('#new-acc-body');
  const btn = $('#new-acc-toggle');
  if (!body || !btn) return;
  const open = body.hidden;
  body.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
});
$('#new-acc-clear')?.addEventListener('click', () => {
  newAccSet.clear();
  syncNewAccPicker();
});
function setNewDialogKind(kind) {
  newDialogKind = kind;
  $$('[data-new-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.newKind === kind)));
  const rental = kind === 'rental';
  const rFields = $('#rental-fields');
  const mFields = $('#makeup-fields');
  rFields.hidden = rFields.disabled = !rental;
  mFields.hidden = mFields.disabled = rental;
  $('#editor-title').textContent = rental ? 'Log rental' : 'Log makeup appointment';
  saveBtn.textContent = rental ? 'Save confirmed rental' : 'Save confirmed makeup';
  const notesLabel = $('#new-notes-label');
  const notesInput = $('#new-notes-input');
  if (notesLabel) {
    notesLabel.innerHTML = rental
      ? 'Notes or measurements <small>(optional)</small>'
      : 'Occasion, look, or location notes <small>(optional)</small>';
  }
  if (notesInput) {
    notesInput.placeholder = rental
      ? 'Fitting sizes, styling details, pickup notes'
      : 'Event type, look inspiration, home service address';
  }
}

function updateNewBalancePreview() {
  const el = $('#owner-balance-preview');
  const raw = form.elements.rental_price.value.trim();
  const price = /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
  el.textContent = price !== null
    ? `Down payment: ${peso(DOWN_PAYMENT)} · Remaining balance: ${peso(Math.max(0, price - DOWN_PAYMENT))} · Refundable deposit (separate): ${peso(SECURITY_DEPOSIT)}`
    : `Down payment: ${peso(DOWN_PAYMENT)} · Remaining balance: Uncalculated · Refundable deposit (separate): ${peso(SECURITY_DEPOSIT)}`;
}

function openNewDialog(kind = 'rental', preselectItemId = null, { allowSwitch = false } = {}) {
  form.reset();
  newAccSet.clear();
  const kindSwitch = $('#new-kind-switch');
  if (kindSwitch) kindSwitch.hidden = !allowSwitch;
  const accBody = $('#new-acc-body');
  const accToggle = $('#new-acc-toggle');
  if (accBody && accToggle) {
    accBody.hidden = false;
    accToggle.setAttribute('aria-expanded', 'true');
  }
  setNewDialogKind(kind);
  const day = manilaToday();
  form.elements.booked_on.value = day;
  form.elements.start.value = day;
  form.elements.end.value = addDays(day, 3);
  populateCategoryAndPieces($('#new-category'), form.elements.namedItem('item'), preselectItemId);
  form.elements.down_payment_status.value = 'unverified';
  form.elements.deposit_status.value = 'unverified';
  form.elements.handed_over.checked = false;
  syncNewAccPicker();
  updateNewBalancePreview();
  $('#edit-status').textContent = '';
  editor.showModal();
}

// === VIEW SWITCHER & RENDER ===
const VIEW_TITLES = { inbox: 'Inbox', schedule: 'Schedule', wardrobe: 'Wardrobe stock', archive: 'History & log' };

function setView(next) {
  view = next;
  $('#view-title').textContent = VIEW_TITLES[view] || 'Studio Desk';
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  render();
}

function render() {
  updateTelemetryAndChrome();
  if (view === 'inbox') renderInbox();
  else if (view === 'schedule') renderSchedule();
  else if (view === 'wardrobe') renderWardrobe();
  else renderArchive();
  if (!inspectorDirty) renderInspector();
}

// === LIVE POLLING & NEW REQUEST DETECTION ===
async function refresh(forceRender = false) {
  if (refreshing) return;
  refreshing = true;
  try {
    const next = await api();
    const changed = JSON.stringify(next) !== JSON.stringify(records);
    const nextPending = new Map();
    for (const r of next.rentals) if (r.confirmed === 0) nextPending.set('rental:' + r.id, { ...r, kind: 'rental' });
    for (const m of next.makeup) if (m.confirmed === 0) nextPending.set('makeup:' + m.id, { ...m, kind: 'makeup' });

    if (knownPendingKeys !== null) {
      for (const [k, row] of nextPending) {
        if (!knownPendingKeys.has(k)) {
          const title = `New ${row.kind} request`;
          const detail = `${pieceName(row)} · ${row.name}`;
          playChime();
          showToast(title, detail, () => selectBooking({ kind: row.kind, id: row.id }, true));
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(title, { body: detail, icon: '/assets/seal.webp' });
          }
        }
      }
    }
    knownPendingKeys = new Set(nextPending.keys());

    if (changed || forceRender) {
      records = next;
      render();
    }
    $('#sync-pill').dataset.state = 'ok';
    $('#sync-label').textContent = 'Live sync · ' + new Intl.DateTimeFormat('en-PH', {
      timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit',
    }).format(new Date());
  } catch (err) {
    $('#sync-pill').dataset.state = 'error';
    $('#sync-label').textContent = 'Connection paused';
    throw err;
  } finally {
    refreshing = false;
  }
}

// Wire controls
$$('[data-new-kind]').forEach(b => b.onclick = () => setNewDialogKind(b.dataset.newKind));
$$('[data-add]').forEach(b => b.onclick = () => openNewDialog(b.dataset.add));
$('#mobile-add-btn').onclick = () => openNewDialog('rental', null, { allowSwitch: true });
$$('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));

$$('[data-telemetry]').forEach(btn => {
  btn.onclick = () => {
    const target = btn.dataset.telemetry;
    if (target === 'pending') { inboxFilter = 'pending'; setView('inbox'); }
    else if (target === 'out') { inboxFilter = 'active'; setView('inbox'); }
    else if (target === 'due') { inboxFilter = 'due'; setView('inbox'); }
    else if (target === 'deposits') { inboxFilter = 'open'; typeFilter = 'rental'; setView('inbox'); }
  };
});

searchInput.oninput = () => { searchQuery = searchInput.value; render(); };

$('#close').onclick = () => editor.close();
$('#cancel-dialog').onclick = () => editor.close();
syncRentalDateBounds(form);
form.elements.start.addEventListener('input', syncNewAccPicker);
form.elements.end.addEventListener('input', syncNewAccPicker);
form.elements.namedItem('item').addEventListener('change', syncNewAccPicker);
form.elements.rental_price.oninput = updateNewBalancePreview;
form.onsubmit = async e => {
  e.preventDefault();
  if (saving) return;
  saving = saveBtn.disabled = true;
  $('#edit-status').textContent = '';
  try {
    const payload = { ...Object.fromEntries(new FormData(form)), kind: newDialogKind, action: 'add' };
    delete payload.category;
    if (newDialogKind === 'rental') {
      payload.handed_over = form.elements.handed_over.checked ? 1 : 0;
      payload.size = catalog.get(payload.item)[3];
      payload.accessories = [...newAccSet];
    }
    const result = await api(payload);
    editor.close();
    showToast(result.message);
    await refresh(true);
    if (result.id) selectBooking({ kind: newDialogKind, id: result.id }, true);
  } catch (err) {
    $('#edit-status').textContent = err.message;
  } finally {
    saving = saveBtn.disabled = false;
  }
};

inspectorClose.onclick = () => {
  selectedRef = null;
  inspectorDirty = false;
  closeMobileInspector();
  render();
};
inspectorScrim.onclick = () => {
  closeMobileInspector();
};

alertsBtn.onclick = e => {
  e.stopPropagation();
  const nextOpen = alertsPopover.hidden;
  alertsPopover.hidden = !nextOpen;
  alertsBtn.setAttribute('aria-expanded', String(nextOpen));
};
document.addEventListener('click', e => {
  if (!alertsPopover.hidden && !alertsPopover.contains(e.target) && !alertsBtn.contains(e.target)) {
    alertsPopover.hidden = true;
    alertsBtn.setAttribute('aria-expanded', 'false');
  }
});

// Notification preferences
const soundBtn = $('#toggle-sound');
function syncAlertToggles() {
  soundBtn.setAttribute('aria-pressed', String(soundEnabled));
  soundBtn.textContent = soundEnabled ? 'Chime on' : 'Chime off';
  const deskBtn = $('#toggle-desktop-notify');
  const granted = 'Notification' in window && Notification.permission === 'granted';
  deskBtn.setAttribute('aria-pressed', String(granted));
  deskBtn.textContent = granted ? 'Alerts on' : 'Browser alerts';
}
soundBtn.onclick = () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem('kcreation-desk-sound', soundEnabled ? '1' : '0');
  syncAlertToggles();
  if (soundEnabled) playChime();
};
$('#toggle-desktop-notify').onclick = async () => {
  if (!('Notification' in window)) {
    showToast('Unavailable', 'This browser does not support desktop notifications.');
    return;
  }
  const perm = await Notification.requestPermission();
  syncAlertToggles();
  if (perm === 'granted') showToast('Browser alerts enabled', 'You will be notified when new requests arrive.');
};

// Keyboard shortcuts
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!alertsPopover.hidden) {
      alertsPopover.hidden = true;
      alertsBtn.setAttribute('aria-expanded', 'false');
    } else if (inspectorEl.classList.contains('is-open')) {
      closeMobileInspector();
    }
    return;
  }
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (e.key === '/' && !typing && !editor.open) {
    e.preventDefault();
    searchInput.focus();
  } else if (!typing && !editor.open && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const map = { '1': 'inbox', '2': 'schedule', '3': 'wardrobe', '4': 'archive' };
    if (map[e.key]) setView(map[e.key]);
  }
});

const DESK_CHROME_IDS = ['#add-actions', '#desk-nav', '#lock-desk-btn', '#search-wrap', '#mobile-add-btn', '#mobile-lock-btn', '#alerts-btn', '#telemetry-strip', '#desk', '#inspector', '#mobile-dock'];

function lockDesk() {
  key = '';
  sessionStorage.removeItem('kcreation-owner');
  selectedRef = null;
  inspectorEditFull = false;
  inspectorDirty = false;
  closeMobileInspector();
  alertsPopover.hidden = true;
  alertsBtn.setAttribute('aria-expanded', 'false');
  for (const id of DESK_CHROME_IDS) $(id).hidden = true;
  $('#view-title').textContent = 'Studio Desk';
  $('#signin-panel').hidden = false;
  $('#signin-key').value = '';
  $('#signin-error').textContent = '';
  $('#sync-pill').dataset.state = 'error';
  $('#sync-label').textContent = 'Locked';
  showToast('Studio Desk locked', 'Enter owner passcode to sign back in.');
}

$('#lock-desk-btn')?.addEventListener('click', lockDesk);
$('#mobile-lock-btn')?.addEventListener('click', lockDesk);

$('#test-email-btn')?.addEventListener('click', async () => {
  const btn = $('#test-email-btn');
  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Sending test…';
  try {
    const res = await api({ action: 'test_email' });
    showToast('Email check', res.message);
  } catch (err) {
    showToast('Test email failed', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send test email';
  }
});

// Boot sequence (supports local Preview.cmd token and online passcode sign-in)
let pollerStarted = false;
async function bootDesk() {
  const [data, items] = await Promise.all([
    api(),
    fetch('/catalog.json').then(r => r.json()),
  ]);
  records = data;
  catalogList = items;
  catalog = new Map(items.map(item => [item[0], item]));
  populateCategoryAndPieces($('#new-category'), form.elements.namedItem('item'));

  knownPendingKeys = new Set([
    ...records.rentals.filter(r => r.confirmed === 0).map(r => 'rental:' + r.id),
    ...records.makeup.filter(m => m.confirmed === 0).map(m => 'makeup:' + m.id),
  ]);

  $('#signin-panel').hidden = true;
  for (const id of DESK_CHROME_IDS) {
    $(id).hidden = false;
  }
  $('#view-title').textContent = VIEW_TITLES[view] || 'Studio Desk';
  statusBanner.textContent = '';
  $('#manila-clock').textContent = fmtFullDate(manilaToday()) + ' · PHT';
  $('#sync-pill').dataset.state = 'ok';
  $('#sync-label').textContent = 'Live sync active';
  syncAlertToggles();

  if (!records.rentals.some(r => r.confirmed === 0) && !records.makeup.some(m => m.confirmed === 0)) {
    const hasActive = allRows().some(r => isActive(r));
    inboxFilter = hasActive ? 'active' : 'open';
  }
  render();

  if (!pollerStarted) {
    pollerStarted = true;
    async function pollWhenVisible() {
      if (document.hidden || editor.open || saving) return;
      try { await refresh(); } catch { /* sync pill already shows state */ }
    }
    window.addEventListener('focus', pollWhenVisible);
    setInterval(pollWhenVisible, 4000);
  }
}

$('#signin-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const input = $('#signin-key');
  const errEl = $('#signin-error');
  const btn = $('#signin-submit');
  const candidate = input.value.trim();
  if (!candidate) return;
  errEl.textContent = '';
  btn.disabled = true;
  key = candidate;
  try {
    await bootDesk();
    sessionStorage.setItem('kcreation-owner', key);
  } catch (err) {
    key = '';
    sessionStorage.removeItem('kcreation-owner');
    errEl.textContent = err.message || 'Incorrect passcode. Please try again.';
  } finally {
    btn.disabled = false;
  }
});

try {
  await bootDesk();
} catch (error) {
  statusBanner.textContent = '';
  $('#signin-panel').hidden = false;
  $('#signin-error').textContent = key ? error.message : '';
  $('#sync-pill').dataset.state = 'error';
  $('#sync-label').textContent = 'Sign-in required';
}
