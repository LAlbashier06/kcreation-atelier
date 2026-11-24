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
const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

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
    const state = {0:'Pending', 1:'Confirmed', 2:'Returned', '-1':'Cancelled', '-2':'Declined'}[row.confirmed];
    find('.kind').textContent = [rental ? 'Rental' : 'Makeup', state, row.source, '#' + row.id].join(' · ');
    find('h3').textContent = rental ? (catalog.get(row.item)?.[1] ?? row.item) + ' · Size ' + row.size :
      'Makeup for ' + row.guests + (row.guests === 1 ? ' person' : ' people');
    const format = value => value.replace('T', ' at ');
    const end = row.until || row.estimated_end;
    find('.when').textContent = rental ? 'Pickup ' + row.start + ' / Return ' + row.end + ' / Event ' + row.event :
      format(row.slot) + (row.confirmed ? ' to ' + format(end) + (row.until ? '' : ' (estimated)') : ' requested');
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
      action(row.confirmed ? 'Change dates or time' : 'Review and confirm', () => openEditor(row.kind, row), true);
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
    row.confirmed ? 'Cancel this booking and release the reservation?' : 'Decline this website request?';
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
form.onsubmit = async event => {
  event.preventDefault();
  if (saving) return;
  saving = save.disabled = true;
  try {
    const payload = {...Object.fromEntries(new FormData(form)), ...edit};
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
  form.elements.namedItem('item').replaceChildren(...items.map(item => new Option(item[1] + ' · Size ' + item[3], item[0])));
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
