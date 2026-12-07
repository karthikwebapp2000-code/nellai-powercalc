const $ = (id) => document.getElementById(id);
const HISTORY_KEY = 'nellaiPowerCalcHistory';
const STATES = [
  'Andaman and Nicobar Islands','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chandigarh','Chhattisgarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh','Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Ladakh','Lakshadweep','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Puducherry','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal'
];
const state = { last: null, user: null, supabase: null, signup: false, history: [] };
const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n);
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const historyStorageKey = () => {
  const services = window.powercalcServices;
  const uid = services?.auth?.currentUser?.uid || null;
  if (services?.getStorageKey) return services.getStorageKey(uid, 'history');
  return uid ? `${HISTORY_KEY}_${String(uid).replace(/[^A-Za-z0-9_-]/g, '_')}` : HISTORY_KEY;
};
const localHistory = () => {
  try {
    const data = JSON.parse(localStorage.getItem(historyStorageKey()) || '[]');
    return Array.isArray(data) ? data : [];
  } catch { return []; }
};
const saveLocal = (items) => localStorage.setItem(historyStorageKey(), JSON.stringify(items));
function initLocations() {
  $('stateSelect').innerHTML = STATES.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
  $('stateSelect').value = 'Tamil Nadu';
  $('billDate').value = new Date().toISOString().slice(0, 7);
  updateRateFields();
}
function updateRateFields() {
  const tn = $('stateSelect').value === 'Tamil Nadu';
  $('customRateGroup').hidden = tn;
  $('dutyRate').value = tn && $('category').value === 'domestic' ? '5' : (tn ? '9' : '0');
  $('tariffNote').textContent = tn
    ? 'Tamil Nadu uses the app’s simplified illustrative slab model. Tariff orders and subsidies change; verify against your latest bill.'
    : 'No verified state-specific tariff is bundled. Enter your average energy rate and any applicable duty from your local provider.';
}
function calculate() {
  const raw = Number($('units').value);
  if (!Number.isSafeInteger(raw) || raw < 0) { $('error').textContent = 'Enter a non-negative whole number of units.'; return false; }
  const units = raw;
  const stateName = $('stateSelect').value;
  const category = $('category').value;
  const rate = Number($('unitRate').value);
  const dutyRate = Number($('dutyRate').value);
  if (stateName !== 'Tamil Nadu' && (!Number.isFinite(rate) || rate < 0)) { $('error').textContent = 'Enter a valid non-negative average rate.'; return false; }
  if (!Number.isFinite(dutyRate) || dutyRate < 0 || dutyRate > 100) { $('error').textContent = 'Duty / tax must be between 0 and 100%.'; return false; }
  $('error').textContent = '';
  const rows = [];
  let energy = 0;
  if (stateName === 'Tamil Nadu') {
    // Simplified legacy estimator only; this is not an authoritative or complete TANGEDCO/TNPDCL tariff.
    const slabs = category === 'commercial'
      ? [{ label: 'Commercial (illustrative flat rate)', from: 0, to: Infinity, rate: 8.5 }]
      : units <= 500
        ? [{ label: '0–200 (illustrative free band)', from: 0, to: 200, rate: 0 }, { label: '201–400', from: 200, to: 400, rate: 4.7 }, { label: '401–500', from: 400, to: 500, rate: 6.3 }, { label: '501+', from: 500, to: Infinity, rate: 8.4 }]
        : [{ label: '0–400', from: 0, to: 400, rate: 4.7 }, { label: '401–500', from: 400, to: 500, rate: 6.3 }, { label: '501–600', from: 500, to: 600, rate: 8.4 }, { label: '601–800', from: 600, to: 800, rate: 9.45 }, { label: '801–1000', from: 800, to: 1000, rate: 10.5 }, { label: '1001+', from: 1000, to: Infinity, rate: 11.55 }];
    slabs.forEach((slab) => { const used = Math.max(0, Math.min(units, slab.to) - slab.from); if (!used) return; const amount = used * slab.rate; energy += amount; rows.push({ label: slab.label, detail: `${used} kWh × ${slab.rate === 0 ? 'free' : money(slab.rate)}`, amount }); });
  } else {
    energy = units * rate;
    rows.push({ label: 'User-entered average energy rate', detail: `${units} kWh × ${money(rate)}/kWh`, amount: energy });
  }
  const duty = energy * dutyRate / 100;
  const total = energy + duty;
  if (!Number.isFinite(total)) { $('error').textContent = 'That value is too large to calculate safely.'; return false; }
  state.last = { id: crypto.randomUUID?.() || String(Date.now()), units, state: stateName, category, rate: stateName === 'Tamil Nadu' ? null : rate, dutyRate, energy, duty, total, rows, customer: $('customerName').value.trim(), period: $('billDate').value, createdAt: new Date().toISOString() };
  renderBill(state.last);
  return true;
}
function renderBill(bill) {
  $('breakdown').innerHTML = bill.rows.map((r) => `<tr><td>${escapeHtml(r.label)}</td><td>${escapeHtml(r.detail)}</td><td>${money(r.amount)}</td></tr>`).join('') + `<tr><td>Duty / tax (${bill.dutyRate}%)</td><td>${money(bill.energy)} × ${bill.dutyRate}%</td><td>${money(bill.duty)}</td></tr>`;
  $('energy').textContent = money(bill.energy); $('duty').textContent = money(bill.duty); $('total').textContent = money(bill.total);
  $('statUnits').textContent = `${bill.units.toLocaleString('en-IN')} kWh`; $('statTotal').textContent = money(bill.total); $('statLocation').textContent = bill.state;
  $('cycleBadge').textContent = bill.period || 'Estimate';
}
async function loadHistory() {
  if (state.user && state.supabase) {
    const { data, error } = await state.supabase.from('calculations').select('id, payload, created_at').order('created_at', { ascending: false }).limit(200);
    if (!error) { state.history = (data || []).map((row) => ({ ...row.payload, id: row.id, createdAt: row.created_at })); renderHistory(); return; }
    $('historyList').innerHTML = `<p class="empty-state">Cloud history unavailable; showing this browser's saved history. ${escapeHtml(error.message)}</p>`;
  }
  state.history = localHistory(); renderHistory();
}
function renderHistory() {
  const list = $('historyList');
  if (!state.history.length) { list.innerHTML = '<p class="empty-state">No saved calculations yet.</p>'; return; }
  list.innerHTML = state.history.map((b) => `<article class="history-item"><div><strong>${escapeHtml(b.state || 'Location')} · ${Number(b.units).toLocaleString('en-IN')} kWh</strong><small>${escapeHtml(b.category)} · ${escapeHtml(b.period || '')} · ${money(Number(b.total) || 0)} · ${escapeHtml(new Date(b.createdAt).toLocaleString('en-IN'))}</small></div><button class="history-load" data-id="${escapeHtml(b.id)}">Load</button></article>`).join('');
  list.querySelectorAll('.history-load').forEach((btn) => btn.addEventListener('click', () => { const b = state.history.find((x) => x.id === btn.dataset.id); if (!b) return; $('stateSelect').value = b.state || 'Tamil Nadu'; $('category').value = b.category || 'domestic'; $('units').value = b.units; $('unitRate').value = b.rate ?? 7; $('dutyRate').value = b.dutyRate ?? 0; $('customerName').value = b.customer || ''; $('billDate').value = b.period || ''; updateRateFields(); if (b.state !== 'Tamil Nadu') $('dutyRate').value = b.dutyRate ?? 0; calculate(); activateTab('dashboard'); }));
}
async function saveBill() {
  if (!state.last && !calculate()) return;
  const bill = state.last;
  if (state.user && state.supabase) {
    const { error } = await state.supabase.from('calculations').insert({ payload: bill });
    if (error) { $('error').textContent = `Could not save to Firebase Cloud Firestore: ${error.message}`; return; }
  } else {
    const items = localHistory().filter((x) => x.id !== bill.id);
    items.unshift(bill); saveLocal(items);
  }
  await loadHistory(); $('error').textContent = state.user ? 'Saved to your Firebase account.' : 'Saved in this browser. Sign in to sync across devices.';
}
function activateTab(tab) {
  document.querySelectorAll('.tab-content').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
  document.querySelectorAll('.nav-link').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
  if (tab === 'history') loadHistory();
  history.replaceState(null, '', `#${tab}`);
}
function downloadEstimate() {
  if (!state.last && !calculate()) return;
  const b = state.last;
  const lines = ['Nellai PowerCalc - Electricity estimate', `Location: ${b.state}`, `Category: ${b.category}`, `Period: ${b.period}`, `Units: ${b.units} kWh`, ...b.rows.map((r) => `${r.label}: ${r.detail} = ${money(r.amount)}`), `Energy: ${money(b.energy)}`, `Duty/tax: ${money(b.duty)}`, `Estimated total: ${money(b.total)}`, 'Estimate only; verify current local tariffs.'];
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'powercalc-estimate.txt'; a.click(); URL.revokeObjectURL(url);
}
async function askAI() {
  if (!state.last && !calculate()) return;
  const out = $('aiAdvice'); out.textContent = 'Preparing suggestions…'; $('getAdvice').disabled = true;
  try {
    const endpoint = window.POWERCALC_CONFIG?.aiEndpoint;
    if (!endpoint) throw new Error('AI endpoint is not configured.');
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: state.last.state, category: state.last.category, units: state.last.units, estimatedTotal: Math.round(state.last.total * 100) / 100 }) });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'AI service is unavailable.');
    out.textContent = body.advice || 'No advice was returned.';
  } catch (error) {
    const b = state.last;
    out.textContent = `AI service unavailable (${error.message}). Quick tips: check high-consumption appliances, use efficient lighting, and compare your actual tariff with the estimate. These general tips are not a tariff or engineering assessment.`;
  } finally { $('getAdvice').disabled = false; }
}
function setAuthUI() { $('authButton').textContent = state.user ? 'Sign out' : 'Sign in'; $('authButton').title = state.user?.email || 'Sign in to sync history'; }
async function initAuth() {
  const cfg = window.POWERCALC_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase?.createClient) return;
  state.supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const { data } = await state.supabase.auth.getSession(); state.user = data.session?.user || null; setAuthUI();
  state.supabase.auth.onAuthStateChange((_event, session) => { state.user = session?.user || null; setAuthUI(); loadHistory(); });
}
$('stateSelect').addEventListener('change', updateRateFields);
$('category').addEventListener('change', updateRateFields);
$('calculate').addEventListener('click', async () => { if (calculate()) await saveBill(); });
$('saveBill').addEventListener('click', saveBill);
$('download').addEventListener('click', downloadEstimate);
$('getAdvice').addEventListener('click', askAI);
document.querySelectorAll('.nav-link').forEach((link) => link.addEventListener('click', (event) => { event.preventDefault(); activateTab(link.dataset.tab); }));
$('exportData').addEventListener('click', () => { const items = localHistory(); const csv = ['Date,State,Category,Units,Energy,Duty,Total', ...items.map((b) => [b.createdAt,b.state,b.category,b.units,b.energy,b.duty,b.total].map((x) => `"${String(x ?? '').replaceAll('"','""')}"`).join(','))].join('\n'); const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); const a = document.createElement('a'); a.href = url; a.download = 'powercalc-history.csv'; a.click(); URL.revokeObjectURL(url); });
$('clearHistory').addEventListener('click', () => { if (!confirm('Clear locally saved calculations on this browser? Cloud-saved calculations are not deleted.')) return; saveLocal([]); loadHistory(); });
$('themeToggle').addEventListener('click', () => { document.body.classList.toggle('dark'); localStorage.setItem('tnebDarkMode', document.body.classList.contains('dark') ? '1' : '0'); });
$('authButton').addEventListener('click', async () => { if (state.user) { await state.supabase.auth.signOut(); return; } if (!state.supabase) { $('authError').textContent = 'Firebase Authentication is not ready. Check your Firebase project configuration and network connection.'; } $('authDialog').showModal(); });
$('authMode').addEventListener('click', () => { state.signup = !state.signup; $('authTitle').textContent = state.signup ? 'Create account' : 'Sign in'; $('authSubmit').textContent = state.signup ? 'Sign up' : 'Sign in'; $('authMode').textContent = state.signup ? 'Already have an account? Sign in' : 'Need an account? Sign up'; $('authError').textContent = ''; });
$('authForm').addEventListener('submit', async (event) => { event.preventDefault(); if (!state.supabase) { $('authError').textContent = 'Firebase Authentication is not ready. Check your Firebase project configuration and network connection.'; return; } $('authError').textContent = ''; const email = $('authEmail').value.trim(); const password = $('authPassword').value; const result = state.signup ? await state.supabase.auth.signUp({ email, password }) : await state.supabase.auth.signInWithPassword({ email, password }); if (result.error) { $('authError').textContent = result.error.message; return; } if (state.signup && !result.data.session) $('authError').textContent = 'Account created. Check your email to confirm, then sign in.'; else $('authDialog').close(); });
(async function start() { initLocations(); if (localStorage.getItem('tnebDarkMode') === '1') document.body.classList.add('dark'); calculate(); await initAuth(); await loadHistory(); if (['#dashboard','#history'].includes(location.hash)) activateTab(location.hash.slice(1)); })();
