const $ = selector => document.querySelector(selector);
if (location.hash) {
  sessionStorage.setItem('kcreation-owner', location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
}
const key = sessionStorage.getItem('kcreation-owner');
const editor = $('#editor');
const form = $('#booking-editor');
const status = $('#status');
const save = $('#save-booking');
let catalog, records, view = 'pending', edit, saving = false, refreshing = false;
const DOWN_PAYMENT = 500;
const SECURITY_DEPOSIT = 1000;
const peso = amount => '₱' + Number(amount).toLocaleString('en-PH');
const DOWN_LABELS = {unverified: 'Not yet verified', received: 'Received (₱500)'};
const DEPOSIT_LABELS = {unverified: 'Not yet verified', received: 'Received (₱1,000)', returned: 'Returned'};
const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

function rentalPaymentSummary(row) {
  const down = DOWN_LABELS[row.down_payment_status] ?? 'Not yet verified';
  const deposit = DEPOSIT_LABELS[row.deposit_status] ?? 'Not yet verified';
  const price = typeof row.rental_price === 'number' && Number.isFinite(row.rental_price) && row.rental_price > 0 ? row.rental_price : null;
  const balance = price !== null
    ? `Rental price: ${peso(price)} · Remaining balance: ${peso(Math.max(0, price - DOWN_PAYMENT))}`
    : 'Remaining balance: Uncalculated (rental price unset)';
  return `Down payment (₱500): ${down} · Security deposit (₱1,000): ${deposit} · ${balance}`;
}

function updateBalancePreview() {
  const el = $('#owner-balance-preview');
  if (!el) return;
  const raw = form.elements.rental_price.value.trim();
  const price = /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
  el.textContent = price !== null
    ? `Down payment: ${peso(DOWN_PAYMENT)} · Remaining rental balance: ${peso(Math.max(0, price - DOWN_PAYMENT))} · Refundable deposit (separate): ${peso(SECURITY_DEPOSIT)}`
    : `Down payment: ${peso(DOWN_PAYMENT)} · Remaining rental balance: Uncalculated · Refundable deposit (separate): ${peso(SECURITY_DEPOSIT)}`;
}

async function api(payload) {
  const headers = {Authorization: 'Bearer ' + key};
  const options = {headers};
  if (payload) {
    headers['Content-Type'] = 'application/json';
    options.method = 'POST';
    options.body = JSON.stringify(payload);
  }
  const response = await fetch('/owner/bookings', options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.message);
  return data;
}

function setView(next) {
  view = next;
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
  render();
}

function render() {
  const rows = [
    ...records.rentals.map(row => ({...row, kind: 'rental', time: row.start})),
    ...records.makeup.map(row => ({...row, kind: 'makeup', time: row.slot})),
  ];
  const day = today();
  const active = row => row.confirmed === 1 && (row.end || row.estimated_end.slice(0, 10)) >= day;
  const pending = rows.filter(row => row.confirmed === 0);
  $('#pending-count').textContent = pending.length;
  const list = $('#records');
  list.replaceChildren();
  const visible = view === 'pending' ? pending :
    rows.filter(row => row.confirmed !== 0 && (view === 'calendar' ? active(row) : !active(row)));
  visible.sort((a,b) => view === 'history' ? b.time.localeCompare(a.time) : a.time.localeCompare(b.time));
  if (!visible.length) {
    const empty = document.createElement('p');
    empty.textContent = {pending:'No new requests.', calendar:'No upcoming bookings.', history:'No past or closed bookings.'}[view];
    list.append(empty);
  }
  for (const row of visible) {
    const rental = row.kind === 'rental';
    const card = $('#record-template').content.firstElementChild.cloneNode(true);
    const find = selector => card.querySelector(selector);
    const state = rental
      ? {0:'Rental Request Received', 1:'Booking Confirmed', 2:'Returned', '-1':'Cancelled', '-2':'Declined'}[row.confirmed]
      : {0:'Pending', 1:'Confirmed', 2:'Returned', '-1':'Cancelled', '-2':'Declined'}[row.confirmed];
    const kindParts = [rental ? 'Rental' : 'Makeup', state];
    if (rental && row.confirmed === 1) {
      if (row.handed_over === 0) kindParts.push('Reserved · Not yet handed over');
      else if (row.start <= day) kindParts.push('Currently rented');
    }
    kindParts.push(row.source, '#' + row.id);
    find('.kind').textContent = kindParts.join(' · ');
    const sizeText = row.size === 'One size' ? row.size : 'Size ' + row.size;
    find('h3').textContent = rental ? (catalog.get(row.item)?.[1] ?? row.item) + ' · ' + sizeText :
      'Makeup for ' + row.guests + (row.guests === 1 ? ' person' : ' people');
    const format = value => value.replace('T', ' at ');
    const end = row.until || row.estimated_end;
    const rentalWhen = [
      row.booked_on ? 'Booked ' + row.booked_on : '',
      'Pickup ' + row.start,
      'Return ' + row.end,
      row.event ? 'Event ' + row.event : '',
    ].filter(Boolean).join(' / ');
    find('.when').textContent = rental ? rentalWhen :
      format(row.slot) + (row.confirmed ? ' to ' + format(end) + (row.until ? '' : ' (estimated)') : ' requested');
    find('.payment').textContent = rental ? rentalPaymentSummary(row) : '';
    find('.payment').hidden = !rental;
    find('.person').textContent = row.name;
    find('.contact').textContent = row.contact;
    find('.note').textContent = row.message;
    find('.note').hidden = !row.message;
    const action = (label, handler, primary = false) => {
      const button = document.createElement('button');
      button.textContent = label;
      if (primary) button.className = 'primary';
      button.onclick = handler;
      find('.actions').append(button);
    };
    if (row.confirmed === 0 || active(row)) {
      action(row.confirmed ? (rental ? 'Update booking & payment' : 'Change dates or time') : 'Review and confirm', () => openEditor(row.kind, row), true);
      action(row.confirmed ? 'Cancel booking' : 'Decline request', () => closeBooking(row, 'cancel'));
    }
    if (rental && row.confirmed === 1 && row.start <= day) {
      action('Mark returned', () => closeBooking(row, 'return'));
      if (!active(row)) action('Extend rental', () => openEditor(row.kind, row));
    }
    list.append(card);
  }
}

function showFields(id, enabled) {
  const group = $(id);
  group.hidden = !enabled;
  group.disabled = !enabled;
}

function openEditor(kind, row) {
  edit = {kind, action: row ? 'confirm' : 'add', id: row?.id};
  const rental = kind === 'rental';
  form.reset();
  showFields('#new-fields', !row);
  showFields('#rental-fields', rental);
  showFields('#makeup-fields', !rental);
  $('#garment-field').hidden = form.elements.namedItem('item').disabled = !!row;
  $('#group-field').hidden = form.elements.guests.disabled = !!row;
  for (const field of ['start','end','event','slot','until']) {
    form.elements[field].value = row?.[field] ?? '';
  }
  if (rental) {
    form.elements.booked_on.value = row?.booked_on ?? today();
    form.elements.rental_price.value = row?.rental_price ?? '';
    form.elements.down_payment_status.value = row?.down_payment_status ?? 'unverified';
    form.elements.deposit_status.value = row?.deposit_status ?? 'unverified';
    form.elements.handed_over.checked = row
      ? (row.confirmed === 1 ? row.handed_over !== 0 : row.start <= today())
      : false;
    updateBalancePreview();
  }
  if (row?.confirmed && !rental && !row.until) form.elements.until.value = row.estimated_end;
  $('#editor-title').textContent = (row ? (row.confirmed ? 'Update ' : 'Confirm ') : 'Add ') + (rental ? 'rental' : 'makeup appointment');
  save.textContent = row?.confirmed ? 'Save changes' : row ? 'Confirm booking' : 'Save booking';
  $('#edit-status').textContent = '';
  editor.showModal();
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const next = await api();
    if (JSON.stringify(next) !== JSON.stringify(records)) {
      records = next;
      render();
    }
  } finally {
    refreshing = false;
  }
}
async function closeBooking(row, action) {
  if (saving) return;
  const question = action === 'return' ? 'Mark this garment returned and release its reserved dates?' :
    row.confirmed
      ? (row.kind === 'rental'
        ? 'Rental policy states confirmed bookings cannot be cancelled. Cancel this booking anyway as studio owner and release the reservation?'
        : 'Cancel this booking and release the reservation?')
      : 'Decline this website request?';
  if (!window.confirm(question)) return;
  saving = true;
  try {
    const result = await api({kind: row.kind, action, id: row.id});
    status.textContent = result.message;
    await refresh();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    saving = false;
  }
}

$('#close').onclick = () => editor.close();
form.elements.rental_price.oninput = updateBalancePreview;
form.onsubmit = async event => {
  event.preventDefault();
  if (saving) return;
  saving = save.disabled = true;
  try {
    const payload = {...Object.fromEntries(new FormData(form)), ...edit};
    if (edit.kind === 'rental') {
      payload.handed_over = form.elements.handed_over.checked ? 1 : 0;
    }
    if (payload.item) payload.size = catalog.get(payload.item)[3];
    const result = await api(payload);
    editor.close();
    status.textContent = result.message;
    setView('calendar');
    await refresh();
  } catch (error) {
    (editor.open ? $('#edit-status') : status).textContent = error.message;
  } finally {
    saving = save.disabled = false;
  }
};

try {
  records = await api();
  const items = await fetch('/catalog.json').then(response => response.json());
  catalog = new Map(items.map(item => [item[0], item]));
  form.elements.namedItem('item').replaceChildren(...items.map(item => new Option(item[1] + ' · ' + (item[3] === 'One size' ? item[3] : 'Size ' + item[3]), item[0])));
  for (const button of document.querySelectorAll('[data-add]')) button.onclick = () => openEditor(button.dataset.add);
  for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => setView(button.dataset.view);
  $('#desk').hidden = $('#add-actions').hidden = false;
  status.textContent = '';
  render();
  async function refreshWhenVisible() {
    if (document.hidden || editor.open || saving) return;
    try { await refresh(); } catch (error) { status.textContent = error.message; }
  }
  window.addEventListener('focus', refreshWhenVisible);
  setInterval(refreshWhenVisible, 4000);
} catch (error) {
  status.textContent = error.message;
}
