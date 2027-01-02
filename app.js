const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxjykpZQ-Ln-ung2q3mlaRf-BHim27rsbz6RidioZu1kxexKTtSEOeXsZpAhoglGmUn/exec';
const DEFAULT_UPI_ID = 'yourname@okhdfcbank';
const DEFAULT_PAYEE_NAME = 'Devang Hadiyal';
const DEFAULT_SECRET_KEY = '1012';

let records = [];
let payments = [];
let currentFilter = 'all';
let lastUpiUrl = '';
let payMaxBalance = 0;
let toastTimer = null;

function getCfg() {
  return {
    scriptUrl: localStorage.getItem('mt_script_url') || DEFAULT_SCRIPT_URL,
    secretKey: localStorage.getItem('mt_secret_key') || DEFAULT_SECRET_KEY,
    upiId: localStorage.getItem('mt_upi_id') || DEFAULT_UPI_ID,
    payeeName: localStorage.getItem('mt_payee_name') || DEFAULT_PAYEE_NAME
  };
}

function encryptPayload(dataObj) {
  const { secretKey } = getCfg();
  return CryptoJS.AES.encrypt(JSON.stringify(dataObj), secretKey).toString();
}

function decryptPayload(cipherText) {
  const { secretKey } = getCfg();
  const bytes = CryptoJS.AES.decrypt(cipherText, secretKey);
  const text = bytes.toString(CryptoJS.enc.Utf8);
  if (!text) {
    throw new Error('Decryption failed. Check your Secret Key in Settings.');
  }
  return JSON.parse(text);
}

function today() {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60000).toISOString().slice(0, 10);
}

function normalizeDate(val) {
  if (!val) return '';

  const str = String(val).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);

  if (match) return match[1];

  const d = new Date(str);
  if (isNaN(d.getTime())) return '';

  return d.toISOString().slice(0, 10);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatINR(num) {
  return '₹' + Number(num || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
}

function computeStatus(amount, paid, dueDate) {
  if (paid >= amount && amount > 0) return 'Paid';
  if (paid > 0) return 'Partial';
  const dueStr = normalizeDate(dueDate);
  if (dueStr && dueStr < today()) return 'Overdue';
  return 'Pending';
}

function isOverdue(r) {
  if (r.paid >= r.amount || !r.dueDate) return false;
  const dueStr = normalizeDate(r.dueDate);
  if (!dueStr) return false;
  return dueStr < today();
}

function showToast(msg) {
  const t = document.getElementById('toast');
  document.getElementById('toastMessage').textContent = msg;

  t.classList.remove('hidden');

  if (toastTimer) clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    t.classList.add('hidden');
  }, 2600);

  lucide.createIcons();
}

function setSyncStatus(message, type = 'loading') {
  document.getElementById('syncStatus').textContent = message;

  const dot = document.getElementById('syncDot');

  const colors = {
    loading: 'bg-amber-400',
    success: 'bg-emerald-500',
    error: 'bg-rose-500'
  };

  dot.className = `w-1.5 h-1.5 rounded-full ${colors[type] || colors.loading}`;
}

async function loadData() {
  const { scriptUrl } = getCfg();

  setSyncStatus('Syncing with Google Sheet...', 'loading');

  try {
    if (!scriptUrl) throw new Error('Missing script URL');

    const res = await fetch(scriptUrl);

    if (!res.ok) throw new Error('Google Sheet request failed');

    const raw = await res.json();
    const json = raw.encrypted ? decryptPayload(raw.payload) : raw;

    if (!Array.isArray(json.data)) {
      throw new Error(json.message || 'Invalid Google Sheet response');
    }

    records = json.data.map(r => {
      const amount = Number(r.amount || 0);
      const paid = Number(r.paid || 0);
      const dueDate = normalizeDate(r.dueDate);
      const typeRaw = String(r.type || 'Lent').toLowerCase();

      return {
        id: String(r.id ?? ''),
        person: String(r.person ?? ''),
        phone: String(r.phone ?? ''),
        type: typeRaw === 'borrowed' ? 'Borrowed' : 'Lent',
        amount,
        paid,
        date: normalizeDate(r.date),
        dueDate,
        note: String(r.note ?? ''),
        status: computeStatus(amount, paid, dueDate)
      };
    });

    if (Array.isArray(json.payments)) {
      payments = json.payments;
      localStorage.setItem('mt_local_payments', JSON.stringify(payments));
    }

    localStorage.setItem('mt_local_records', JSON.stringify(records));

    setSyncStatus(`Synced · ${records.length} records`, 'success');

  } catch (err) {
    console.error('Load error:', err);
    try {
      records = JSON.parse(localStorage.getItem('mt_local_records') || '[]');
      payments = JSON.parse(localStorage.getItem('mt_local_payments') || '[]');
    } catch {
      records = [];
      payments = [];
    }

    setSyncStatus('Offline · Saved copy', 'error');
  }

  renderList();
}

async function postToSheet(payload) {
  const { scriptUrl } = getCfg();

  if (!scriptUrl) return;

  try {
    const encryptedBody = JSON.stringify({
      encrypted: true,
      payload: encryptPayload(payload)
    });

    await fetch(scriptUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: encryptedBody
    });
  } catch (err) {
    console.error('Sheet sync error:', err);
    showToast('Saved locally. Sheet sync may have failed.');
  }
}

function setFilter(f) {
  currentFilter = f;

  document.querySelectorAll('.pill-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === f);
  });

  renderList();
}

function renderList() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();

  let totalReceive = 0;
  let totalPay = 0;
  let pendingCount = 0;
  let overdueCount = 0;

  records.forEach(r => {
    const rem = Math.max(0, r.amount - r.paid);

    if (r.type === 'Lent') totalReceive += rem;
    else totalPay += rem;

    if (rem > 0) pendingCount++;
    if (isOverdue(r)) overdueCount++;
  });

  const net = totalReceive - totalPay;

  document.getElementById('statReceive').textContent = formatINR(totalReceive);
  document.getElementById('statPay').textContent = formatINR(totalPay);
  document.getElementById('statNet').textContent = (net < 0 ? '-' : '') + formatINR(Math.abs(net));

  document.getElementById('statReceiveSmall').textContent = formatINR(totalReceive);
  document.getElementById('statPaySmall').textContent = formatINR(totalPay);

  document.getElementById('statPending').textContent = pendingCount;
  document.getElementById('statOverdue').textContent = overdueCount;

  document.getElementById('statOverdueText').textContent =
    overdueCount > 0 ? `${overdueCount} require attention` : 'All on track';

  document.getElementById('netDescription').textContent =
    net > 0 ? 'You are expecting more money than you owe.' :
    net < 0 ? 'Your outstanding payable amount is higher.' :
    'Your outstanding receivables and payables are equal.';

  const filtered = records.filter(r => {
    const matchesQ =
      (r.person || '').toLowerCase().includes(q) ||
      (r.note || '').toLowerCase().includes(q) ||
      (r.phone || '').toLowerCase().includes(q);

    const rem = Math.max(0, r.amount - r.paid);
    const overdue = isOverdue(r);

    let matchesF = true;

    if (currentFilter === 'Lent') matchesF = r.type === 'Lent';
    else if (currentFilter === 'Borrowed') matchesF = r.type === 'Borrowed';
    else if (currentFilter === 'Open') matchesF = rem > 0;
    else if (currentFilter === 'Overdue') matchesF = overdue;
    else if (currentFilter === 'Paid') matchesF = rem === 0;

    return matchesQ && matchesF;
  });

  document.getElementById('recordCount').textContent =
    `${filtered.length} ${filtered.length === 1 ? 'Record' : 'Records'}`;

  const container = document.getElementById('cardList');

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="lg:col-span-2 card p-12 text-center">
        <div class="icon-box bg-indigo-50 text-indigo-500 mx-auto mb-4 w-14 h-14">
          <i data-lucide="inbox" class="w-6 h-6"></i>
        </div>
        <h3 class="font-bold text-slate-800 text-sm">No transactions found</h3>
        <p class="text-xs text-slate-400 mt-2">
          Add a new entry or change your search filters.
        </p>
        <button onclick="openFormModal()" class="mt-5 px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold">
          + Add New Entry
        </button>
      </div>`;

    lucide.createIcons();
    return;
  }

  container.innerHTML = filtered.map(r => {
    const rem = Math.max(0, r.amount - r.paid);
    const pct = r.amount > 0
      ? Math.min(100, Math.round((r.paid / r.amount) * 100))
      : 0;

    const overdue = isOverdue(r);
    const isLent = r.type === 'Lent';

    let badge = '';

    if (overdue) {
      badge = '<span class="px-2 py-1 rounded-md text-[9px] font-bold bg-rose-50 text-rose-600">OVERDUE</span>';
    } else if (rem === 0) {
      badge = '<span class="px-2 py-1 rounded-md text-[9px] font-bold bg-emerald-50 text-emerald-600">PAID</span>';
    } else if (r.paid > 0) {
      badge = '<span class="px-2 py-1 rounded-md text-[9px] font-bold bg-amber-50 text-amber-600">PARTIAL</span>';
    } else {
      badge = '<span class="px-2 py-1 rounded-md text-[9px] font-bold bg-slate-100 text-slate-600">PENDING</span>';
    }

    const id = escapeHtml(r.id);

    return `
    <article class="transaction-card card p-4 sm:p-5 flex flex-col gap-4">

      <div class="flex justify-between items-start gap-3">

        <div class="flex gap-3 min-w-0">

          <div class="icon-box ${isLent ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}">
            <i data-lucide="${isLent ? 'arrow-up-right' : 'arrow-down-left'}" class="w-5 h-5"></i>
          </div>

          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-sm font-bold text-slate-900 truncate">${escapeHtml(r.person)}</h3>
              ${badge}
            </div>

            <p class="text-[10px] mt-1 ${isLent ? 'text-emerald-600' : 'text-rose-600'} font-semibold">
              ${isLent ? 'LENT (YOU GAVE)' : 'BORROWED (YOU TOOK)'}
            </p>

            <p class="text-[10px] text-slate-400 mt-1">
              ${r.date ? escapeHtml(r.date) : 'No date'}
              ${r.phone ? ' · ' + escapeHtml(r.phone) : ''}
            </p>
          </div>

        </div>

        <div class="text-right shrink-0">
          <p class="text-[9px] font-semibold text-slate-400 uppercase">Remaining</p>
          <p class="text-lg font-extrabold ${rem > 0 ? (isLent ? 'text-emerald-600' : 'text-rose-600') : 'text-slate-400'}">
            ${formatINR(rem)}
          </p>
        </div>

      </div>


      <div class="bg-slate-50 rounded-xl p-3">

        <div class="flex justify-between text-[10px] mb-2">
          <span class="text-slate-500">
            Paid <strong class="text-slate-800">${formatINR(r.paid)}</strong>
          </span>

          <span class="text-slate-500">
            Total <strong class="text-slate-800">${formatINR(r.amount)}</strong>
          </span>
        </div>

        <div class="progress-track">
          <div class="progress-fill ${rem === 0 ? 'bg-emerald-500' : isLent ? 'bg-indigo-500' : 'bg-rose-500'}"
            style="width:${pct}%"></div>
        </div>

        <div class="flex justify-between mt-2 text-[9px] text-slate-400">
          <span>${pct}% completed</span>
          <span>${r.dueDate ? 'Due: ' + escapeHtml(r.dueDate) : 'No due date'}</span>
        </div>

      </div>


      ${r.note ? `
      <div class="flex gap-2 items-start">
        <i data-lucide="file-text" class="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5"></i>
        <p class="text-[10px] text-slate-500 break-words">${escapeHtml(r.note)}</p>
      </div>` : ''}


      <div class="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">

        <div class="flex items-center gap-1.5">

          ${rem > 0 ? `
          <button onclick="openPayModal('${id}')"
            class="flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">
            <i data-lucide="plus" class="w-3 h-3"></i>
            Payment
          </button>

          <button onclick="openQR('${id}')"
            class="flex items-center gap-1 px-3 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold">
            <i data-lucide="qr-code" class="w-3 h-3"></i>
            UPI
          </button>` : ''}

        </div>

        <div class="flex gap-1.5">

          <button onclick="openFormModal('${id}')"
            class="w-8 h-8 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600"
            title="Edit">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
          </button>

          <button onclick="deleteEntry('${id}')"
            class="w-8 h-8 flex items-center justify-center rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600"
            title="Delete">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>

        </div>

      </div>

    </article>`;
  }).join('');

  lucide.createIcons();
}

function setFormType(t) {
  const val = String(t || '').toLowerCase() === 'borrowed' ? 'Borrowed' : 'Lent';
  document.getElementById('type').value = val;

  const lent = val === 'Lent';

  document.getElementById('btnLent').className = lent
    ? 'py-3 text-xs font-bold rounded-lg bg-white text-emerald-700 shadow-sm'
    : 'py-3 text-xs font-bold rounded-lg text-slate-500';

  document.getElementById('btnBorrowed').className = !lent
    ? 'py-3 text-xs font-bold rounded-lg bg-white text-rose-700 shadow-sm'
    : 'py-3 text-xs font-bold rounded-lg text-slate-500';
}

function openFormModal(id = '') {
  document.getElementById('entryId').value = id;

  if (id) {
    const r = records.find(x => String(x.id) === String(id));
    if (!r) return;

    document.getElementById('formTitle').textContent = 'Edit Entry';

    document.getElementById('person').value = r.person || '';
    document.getElementById('phone').value = r.phone || '';

    setFormType(r.type || 'Lent');

    document.getElementById('amount').value = r.amount;
    document.getElementById('paid').value = r.paid;

    document.getElementById('date').value = normalizeDate(r.date) || today();
    document.getElementById('dueDate').value = normalizeDate(r.dueDate);

    document.getElementById('note').value = r.note || '';
  } else {
    document.getElementById('formTitle').textContent = 'Add New Entry';

    document.getElementById('person').value = '';
    document.getElementById('phone').value = '';

    setFormType('Lent');

    document.getElementById('amount').value = '';
    document.getElementById('paid').value = 0;

    document.getElementById('date').value = today();
    document.getElementById('dueDate').value = '';

    document.getElementById('note').value = '';
  }

  document.getElementById('formModal').classList.remove('hidden');
}

async function saveEntry(e) {
  e.preventDefault();

  const id = document.getElementById('entryId').value || String(Date.now());

  const amount = Number(document.getElementById('amount').value);
  const paid = Number(document.getElementById('paid').value || 0);
  const dueDate = document.getElementById('dueDate').value;

  if (!Number.isFinite(amount) || amount <= 0) {
    showToast('Enter a valid amount');
    return;
  }

  if (!Number.isFinite(paid) || paid < 0 || paid > amount) {
    showToast('Paid amount must be between 0 and total amount');
    return;
  }

  const item = {
    id,
    person: document.getElementById('person').value.trim(),
    phone: document.getElementById('phone').value.trim(),
    type: document.getElementById('type').value === 'Borrowed' ? 'Borrowed' : 'Lent',
    amount,
    paid,
    date: document.getElementById('date').value || today(),
    dueDate,
    note: document.getElementById('note').value.trim(),
    status: computeStatus(amount, paid, dueDate)
  };

  const isEdit = !!document.getElementById('entryId').value;

  if (isEdit) {
    records = records.map(r => String(r.id) === String(id) ? item : r);
  } else {
    records.unshift(item);
  }

  localStorage.setItem('mt_local_records', JSON.stringify(records));

  closeModal('formModal');
  renderList();

  showToast(isEdit ? 'Entry updated' : 'Entry added');

  await postToSheet({
    action: isEdit ? 'update' : 'add',
    id,
    item
  });

  setTimeout(loadData, 3000);
}

function openPayModal(id) {
  const r = records.find(x => String(x.id) === String(id));
  if (!r) return;

  payMaxBalance = Math.max(0, r.amount - r.paid);

  document.getElementById('payEntryId').value = id;

  document.getElementById('paySubtitle').textContent =
    `${r.person} · ${formatINR(payMaxBalance)} remaining`;

  document.getElementById('payAmount').value = '';
  document.getElementById('payAmount').max = payMaxBalance;
  document.getElementById('payDate').value = today();
  document.getElementById('payMethod').value = 'UPI';
  document.getElementById('payNote').value = '';

  document.getElementById('payModal').classList.remove('hidden');
}

function fillFullBalance() {
  document.getElementById('payAmount').value = payMaxBalance.toFixed(2);
}

async function submitQuickPay(e) {
  e.preventDefault();

  const id = document.getElementById('payEntryId').value;
  const added = Number(document.getElementById('payAmount').value);
  const payDate = document.getElementById('payDate').value || today();
  const payMethod = document.getElementById('payMethod').value || 'UPI';
  const payNote = document.getElementById('payNote').value.trim();

  const r = records.find(x => String(x.id) === String(id));
  if (!r) return;

  if (!Number.isFinite(added) || added <= 0 || added > payMaxBalance) {
    showToast('Enter an amount within the remaining balance');
    return;
  }

  const updated = {
    ...r,
    paid: Math.min(r.amount, Number((r.paid + added).toFixed(2)))
  };

  updated.status = computeStatus(updated.amount, updated.paid, updated.dueDate);

  records = records.map(x => String(x.id) === String(id) ? updated : x);

  localStorage.setItem('mt_local_records', JSON.stringify(records));

  closeModal('payModal');
  renderList();

  showToast(updated.status === 'Paid'
    ? 'Payment logged & marked Paid!'
    : 'Payment logged successfully');

  await postToSheet({
    action: 'addPayment',
    id,
    item: updated,
    payment: {
      entryId: id,
      person: r.person,
      amount: added,
      date: payDate,
      method: payMethod,
      note: payNote
    }
  });

  setTimeout(loadData, 3000);
}

async function deleteEntry(id) {
  if (!confirm('Are you sure you want to delete this entry?')) return;

  records = records.filter(r => String(r.id) !== String(id));

  localStorage.setItem('mt_local_records', JSON.stringify(records));

  renderList();

  showToast('Entry deleted');

  await postToSheet({
    action: 'delete',
    id
  });

  setTimeout(loadData, 3000);
}

function openQR(id) {
  const r = records.find(x => String(x.id) === String(id));
  if (!r) return;

  const rem = Math.max(0, r.amount - r.paid);

  if (rem <= 0) {
    showToast('This entry is already paid');
    return;
  }

  const { upiId, payeeName } = getCfg();

  const note = r.note
    ? `${r.person} - ${r.note}`
    : r.person;

  lastUpiUrl =
    `upi://pay?pa=${encodeURIComponent(upiId)}` +
    `&pn=${encodeURIComponent(payeeName)}` +
    `&am=${rem.toFixed(2)}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(note)}`;

  document.getElementById('qrSubtitle').textContent =
    `${r.person} · ${formatINR(rem)}`;

  const qrEl = document.getElementById('qrContainer');

  qrEl.innerHTML = '';

  new QRCode(qrEl, {
    text: lastUpiUrl,
    width: 190,
    height: 190,
    colorDark: '#172554',
    colorLight: '#ffffff',
    correctLevel: QRCode.CorrectLevel.H
  });

  const msg = encodeURIComponent(
    `Hi ${r.person}, friendly reminder that ${formatINR(rem)} is pending` +
    `${r.note ? ' for ' + r.note : ''}. You can pay via UPI: ${upiId}`
  );

  const digits = (r.phone || '').replace(/\D/g, '');

  const cleanPhone = digits.length === 10
    ? '91' + digits
    : digits;

  document.getElementById('waBtn').href =
    cleanPhone.length >= 10
      ? `https://wa.me/${cleanPhone}?text=${msg}`
      : `https://wa.me/?text=${msg}`;

  document.getElementById('qrModal').classList.remove('hidden');

  lucide.createIcons();
}

async function copyUpiLink() {
  try {
    await navigator.clipboard.writeText(lastUpiUrl);
    showToast('UPI link copied successfully');
  } catch (err) {
    showToast('Clipboard unavailable. Copy the link manually.');
  }
}

function downloadQR() {
  const canvas = document.querySelector('#qrContainer canvas');

  if (!canvas) {
    showToast('QR code not available');
    return;
  }

  const a = document.createElement('a');

  a.download = 'moneytrack-payment-qr.png';
  a.href = canvas.toDataURL('image/png');

  a.click();
}

function openSettingsModal() {
  const cfg = getCfg();

  document.getElementById('cfgScriptUrl').value = cfg.scriptUrl;
  const secretEl = document.getElementById('cfgSecretKey');
  if (secretEl) secretEl.value = cfg.secretKey;
  document.getElementById('cfgUpiId').value = cfg.upiId;
  document.getElementById('cfgPayeeName').value = cfg.payeeName;

  document.getElementById('settingsModal').classList.remove('hidden');
}

function saveSettings(e) {
  e.preventDefault();

  localStorage.setItem(
    'mt_script_url',
    document.getElementById('cfgScriptUrl').value.trim()
  );

  const secretEl = document.getElementById('cfgSecretKey');
  if (secretEl) {
    localStorage.setItem(
      'mt_secret_key',
      secretEl.value.trim() || DEFAULT_SECRET_KEY
    );
  }

  localStorage.setItem(
    'mt_upi_id',
    document.getElementById('cfgUpiId').value.trim()
  );

  localStorage.setItem(
    'mt_payee_name',
    document.getElementById('cfgPayeeName').value.trim()
  );

  closeModal('settingsModal');

  showToast('Settings saved successfully');

  loadData();
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

document.querySelectorAll('.modal-overlay').forEach(modal => {
  modal.addEventListener('click', e => {
    if (e.target === modal) {
      modal.classList.add('hidden');
    }
  });
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-overlay').forEach(modal => {
      modal.classList.add('hidden');
    });
  }
});

document.getElementById('currentDate').textContent =
  new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

lucide.createIcons();

loadData();
