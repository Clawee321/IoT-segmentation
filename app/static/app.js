/* Frontend frameworku segmentacji sieci smart home.
 *
 * Cienki klient API (docs/api.md, docs/frontend.md): przeglądarka przechowuje tylko konfigurację domu
 * (scenariusz w formacie pliku YAML) i ją edytuje. Każda liczba, strefa, przepływ i uzasadnienie pochodzi
 * z odpowiedzi API – frontend nie zawiera wzorów ani współczynników modelu.
 */
'use strict';
(() => {
// ---------------------------------------------------------------------------
// Narzędzia
// ---------------------------------------------------------------------------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (x, d) => (x == null || !Number.isFinite(+x)) ? '–' : (+x).toFixed(d).replace('.', ',');
const f0 = x => fmt(x, 0), f1 = x => fmt(x, 1), f2 = x => fmt(x, 2), fi = x => (x == null ? '–' : String(x));
const fv = x => (x == null || !Number.isFinite(+x)) ? '–' : String(+(+x).toPrecision(5)).replace('.', ',');
const sgn = (x, f) => (x > 1e-9 ? '+' : x < -1e-9 ? '−' : '±') + f(Math.abs(x));
const pl = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? b : c;
const lab = id => String(id).replace(/_/g, ' ');
const isAssumption = src => /ZAŁOŻENIE/.test(String(src || ''));
const opts = (pairs, val) => pairs.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(t)}</option>`).join('');
const slug = s => String(s || 'scenariusz').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
  .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'scenariusz';

const PROV = { declared: 'deklarowane', tested: 'sprawdzone', assumed: 'założone', unknown: 'nieznane' };
const CONN = { wifi: 'Wi‑Fi', eth: 'Ethernet', zigbee: 'Zigbee' };
const CLOUD = { only: 'tylko chmura', hybrid: 'chmura lub lokalnie', none: 'bez chmury' };
const REMOTE = [['relay', 'przez chmurę producenta'], ['vpn', 'tylko przez VPN domowy'], ['none', 'wyłączony']];
// status przepływu z API → [klasa, opis pełny, opis krótki]
const FLOW_ST = {
  'dozwolony': ['st-ok', 'dozwolony przez politykę strefy', 'dozwolony'],
  'wyjątek': ['st-ex', 'wymaga wyjątku', 'wyjątek'],
  'radio': ['st-radio', 'radio, poza siecią IP', 'radio'],
};
const TABS = [['plan', 'Plan domu'], ['wyniki', 'Wyniki'], ['przeplywy', 'Przepływy i reguły'], ['wrazliwosc', 'Wrażliwość'], ['rubryka', 'Rubryka'], ['archetypy', 'Archetypy']];
const STORE_KEY = 'iot-seg-gui-v1';
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    const err = new Error('Brak połączenia z API – czy serwer działa (python -m app)?');
    err.errors = [];
    throw err;
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error((data && data.detail) || `Błąd ${res.status}`);
    err.errors = (data && data.errors) || [];
    err.status = res.status;
    throw err;
  }
  return data;
}
const errList = e => (e.errors && e.errors.length ? e.errors : [e.message]);

// ---------------------------------------------------------------------------
// Stan
// ---------------------------------------------------------------------------
const S = {
  rubric: null, archetypes: {}, scenarios: [], params: null, paramsFor: null,
  baseId: 'dom7', scn: null, compat: false, dirty: false,
  res: null, deep: false, errors: null, busy: null,
  snap: null, hist: [], tab: 'plan', sel: null, openD: {},
  newArch: '', newRoom: '', newId: '', newRoomKey: '', newRoomName: '',
  nft: null,
  sweep: { param: '', values: '', refine: true, res: null, busy: false, err: null },
  summary: { res: null, busy: false, err: null },
};

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      baseId: S.baseId, scn: S.scn, compat: S.compat, dirty: S.dirty, snap: S.snap, tab: S.tab, sel: S.sel,
      sweepParam: S.sweep.param,
    }));
  } catch (_) { /* brak dostępu do localStorage – stan tylko w pamięci */ }
}
function restore() {
  try {
    const o = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (o && o.scn && o.scn.rooms && Array.isArray(o.scn.devices)) return o;
  } catch (_) { /* uszkodzony zapis – start od scenariusza wbudowanego */ }
  return null;
}

const reqBody = extra => ({ scenario: S.scn, prototype_compat: S.compat, ...extra });

// zmiana konfiguracji: historia do „Cofnij”, unieważnienie wyników zależnych od konfiguracji
function edit(fn) {
  S.hist.push(JSON.stringify({ scn: S.scn, dirty: S.dirty, baseId: S.baseId }));
  if (S.hist.length > 50) S.hist.shift();
  fn(S.scn);
  S.dirty = true;
  afterChange();
}
function afterChange() {
  S.sweep.res = null; S.sweep.err = null; S.summary.res = null; S.summary.err = null; S.nft = null;
  if (S.sel && !S.scn.devices.some(d => d.id === S.sel)) S.sel = null;
  save(); render(); schedule();
}

// ---------------------------------------------------------------------------
// Analiza (zawsze przez API)
// ---------------------------------------------------------------------------
let seq = 0, timer = null;
function schedule(deep = false) {
  clearTimeout(timer);
  timer = setTimeout(() => runAnalysis(deep), deep ? 0 : 180);
}
async function runAnalysis(deep) {
  const my = ++seq;
  S.busy = deep ? 'deep' : 'calc';
  syncStatus();
  try {
    const r = await api('POST', '/api/analyze', reqBody({ explain: true, verify: deep, sensitivity: deep }));
    if (my !== seq) return;
    S.res = r; S.deep = deep; S.errors = null;
  } catch (e) {
    if (my !== seq) return;
    S.errors = errList(e);
  }
  S.busy = null;
  render();
}

const devRes = id => (S.res ? S.res.devices.find(d => d.id === id) : null);
const expl = id => (S.res && S.res.explanations ? S.res.explanations[id] : null);
const arch = d => S.archetypes[d.archetype] || {};
const nets = () => String((S.scn.settings || {}).iot_networks ?? 3);
const lambda = () => (S.scn.settings || {}).lambda ?? 1;

// ---------------------------------------------------------------------------
// Strefy
// ---------------------------------------------------------------------------
const zcls = z => (/^(C|S1|S2|S3|X)$/.test(z) ? z : 'N');
const zLabel = z => (z == null ? 'nieprzeliczone' : (S.rubric.zones[z] ? S.rubric.zones[z].label : ({ X: 'brak huba' })[z] || z));
const zTag = z => `<span class="zt z-${zcls(z)}"><i></i>${esc(zLabel(z))}</span>`;
function zonesShown() {
  const zs = ['C', ...(S.rubric.networks[nets()] || [])];
  if (S.res && S.res.devices.some(d => d.zone === 'X')) zs.push('X');
  return zs;
}
const POLICY = [['cloud', 'chmura producenta'], ['upd', 'aktualizacje'], ['cli', 'ruch z Rdzenia']];
const policy = al => `<div class="pol">${POLICY.map(([k, t]) => `<span class="${al[k] ? 'y' : 'n'}">${al[k] ? '✓' : '✕'} ${t}</span>`).join('')}</div>`;
const prov = p => `<span class="pv pv-${esc(p)}">${esc(PROV[p] || p)}</span>`;
const srcBadge = src => (isAssumption(src) ? `<span class="as" data-tip="${esc(src)}">ZAŁOŻENIE</span>` : `<span class="sm mu">${esc(src)}</span>`);

// ---------------------------------------------------------------------------
// Renderowanie
// ---------------------------------------------------------------------------
const main = $('#main');

function render() {
  if (!S.scn) return;
  const active = document.activeElement && document.activeElement.id;
  syncHeader();
  $('#tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === S.tab)));
  const view = { plan: vPlan, wyniki: vResults, przeplywy: vFlows, wrazliwosc: vSweep, rubryka: vRubric, archetypy: vArchetypes }[S.tab];
  main.innerHTML = vErrors() + view();
  main.querySelectorAll('details[id]').forEach(d => { if (d.id in S.openD) d.open = S.openD[d.id]; });
  if (active) {
    const el = document.getElementById(active);
    if (el && main.contains(el)) el.focus({ preventScroll: true });
  }
}

function syncHeader() {
  $('#scn-base').value = S.baseId;
  $('#lam').value = lambda();
  $('#lam-out').textContent = f1(lambda());
  $('#nets').value = nets();
  $('#compat').checked = S.compat;
  $('#b-undo').disabled = !S.hist.length;
  $('#b-clrsnap').disabled = !S.snap;
  $('#b-snap').disabled = !S.res || !!S.busy || !!S.errors;
  syncStatus();
}
function syncStatus() {
  const el = $('#status');
  el.className = 'status';
  if (S.busy) {
    el.classList.add('busy');
    el.textContent = S.busy === 'deep' ? 'Weryfikacja pełnym przeszukaniem i wrażliwość ±1…' : 'Przeliczanie…';
  } else if (S.errors) {
    el.classList.add('err');
    el.textContent = 'Błędy w danych – wynik nieaktualny';
  } else if (S.res) {
    const base = S.scenarios.find(s => s.id === S.baseId);
    el.textContent = `${S.scn.name || 'Scenariusz'}${S.dirty ? ` · zmieniony względem „${base ? base.id : S.baseId}”` : ''} · ${S.res.method}`
      + (S.snap ? ' · porównanie z wariantem A' : '');
  } else el.textContent = '';
  const st = !!S.busy || !!S.errors;
  main.querySelectorAll('[data-res]').forEach(n => n.classList.toggle('stale', st));
}

function vErrors() {
  if (!S.errors) return '';
  return `<div class="card err" style="margin-bottom:20px"><h3>Silnik odrzucił konfigurację</h3>
    <ul>${S.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>
    <p class="sm mu">Wyświetlany wynik dotyczy ostatniej poprawnej konfiguracji.</p>
    ${S.hist.length ? '<button data-act="undo">Cofnij ostatnią zmianę</button>' : ''}</div>`;
}
const noRes = () => `<div class="card mu">${S.errors ? 'Brak wyniku – popraw błędy w konfiguracji.' : 'Liczenie wyniku…'}</div>`;
const staleCls = () => (S.busy || S.errors ? ' stale' : '');

// --- plan domu --------------------------------------------------------------

function vPlan() {
  const rooms = Object.entries(S.scn.rooms).map(([k, name]) => {
    const ds = S.scn.devices.filter(d => d.room === k);
    return `<section class="room"><h3>${esc(name)}</h3><div class="chips">${ds.map(chip).join('') || '<span class="mu sm">brak urządzeń</span>'}</div></section>`;
  }).join('');
  return `<div class="split"><div>
    <div class="plan" data-res>${rooms}</div>
    <p class="cap">Kolor i kod na etykiecie = przydzielona strefa sieci. Ramka przerywana: urządzenie Zigbee bez adresu IP,
      dziedziczy strefę huba. Kliknij urządzenie, aby je edytować.</p>
    ${vAdd()}${vRooms()}
  </div><aside class="side">${vKpiSide()}${vEditor()}${vLegend()}${vWarnings()}${vHint()}</aside></div>`;
}

function chip(d) {
  const r = devRes(d.id), z = r ? r.zone : null, zb = arch(d).connectivity === 'zigbee', on = S.sel === d.id;
  return `<button class="chip z-${zcls(z)}${zb ? ' zb' : ''}${on ? ' on' : ''}" data-act="sel" data-id="${esc(d.id)}" aria-pressed="${on}">`
    + `<span>${esc(lab(d.id))}</span><small>${zb ? '↳ hub · ' : ''}${esc(z ?? '…')}</small></button>`;
}

const archOpts = sel => opts(Object.values(S.archetypes).map(a => [a.key, a.name]), sel);
const roomOpts = sel => opts(Object.entries(S.scn.rooms), sel);

function vAdd() {
  const room = S.scn.rooms[S.newRoom] ? S.newRoom : Object.keys(S.scn.rooms)[0];
  return `<div class="card add"><label for="new-arch">Nowe urządzenie<select id="new-arch">${archOpts(S.newArch || Object.keys(S.archetypes)[0])}</select></label>
    <label for="new-room">Pomieszczenie<select id="new-room">${roomOpts(room)}</select></label>
    <label for="new-id">Identyfikator<input type="text" id="new-id" maxlength="40" placeholder="np. zarowka_balkon" value="${esc(S.newId)}"></label>
    <button class="pri" data-act="add">Dodaj</button></div>`;
}

function vRooms() {
  const rows = Object.entries(S.scn.rooms).map(([k, name]) => {
    const n = S.scn.devices.filter(d => d.room === k).length;
    return `<div class="rr"><input type="text" id="room-${esc(k)}" data-f="roomname" data-room="${esc(k)}" value="${esc(name)}" aria-label="Nazwa pomieszczenia ${esc(k)}">
      <code>${esc(k)}</code><button data-act="delroom" data-room="${esc(k)}" ${n ? `disabled title="W pomieszczeniu są urządzenia (${n})"` : ''}>Usuń</button></div>`;
  }).join('');
  return `<details class="card" id="d-rooms"><summary>Pomieszczenia (${Object.keys(S.scn.rooms).length})</summary>
    <div class="rooms-list">${rows}</div>
    <div class="add"><label for="new-room-key">Klucz<input type="text" id="new-room-key" maxlength="40" placeholder="np. balkon" value="${esc(S.newRoomKey)}"></label>
    <label for="new-room-name">Nazwa<input type="text" id="new-room-name" maxlength="60" placeholder="np. Balkon" value="${esc(S.newRoomName)}"></label>
    <span></span><button data-act="addroom">Dodaj pomieszczenie</button></div></details>`;
}

function vKpiSide() {
  const k = S.res && S.res.kpis;
  if (!k) return noRes();
  return `<div class="kpi${staleCls()}" data-res><div class="big"><span>Ryzyko łączne: płaska sieć → po segmentacji</span>
    <b>${f0(k.flat_risk)} → ${f0(k.risk)}</b>
    <span>−${f0(k.reduction_pct)}% przy ${k.exceptions} ${pl(k.exceptions, 'wyjątku', 'wyjątkach', 'wyjątkach')} przepływów · J = ${f1(k.J)}</span></div>
    <div><b>${f1(k.blast_flat)} → ${f1(k.blast)}</b><span>śr. promień rażenia (urządzeń)</span></div>
    <div><b>${k.core_reach_flat} → ${k.core_reach}</b><span>urządzeń IoT z drogą do Rdzenia</span></div>
    <div><b>${k.iot_devices}</b><span>urządzeń IoT ocenionych</span></div></div>`;
}

function vEditor() {
  const d = S.scn.devices.find(x => x.id === S.sel);
  if (!d) return '<div class="card mu sm">Wybierz urządzenie na planie, aby zmienić archetyp, pomieszczenie, konfigurację dostępu albo stan egzemplarza.</div>';
  const a = arch(d), r = devRes(d.id), zb = a.connectivity === 'zigbee';
  let remote;
  if (a.core || zb) remote = '<span class="sm">nie dotyczy</span>';
  else if (a.cloud === 'only') remote = '<span class="sm">zawsze przez chmurę producenta</span>';
  else remote = `<select id="f-remote" data-f="remote">${opts(REMOTE, d.remote || 'relay')}</select>`;
  const ov = d.overrides || {};
  const crit = Object.entries(S.rubric.criteria).map(([k, c]) => {
    const at = (a.attributes || {})[k];
    const base = at ? (at.provenance === 'unknown' ? `nieznane → ${c.levels[c.worst].label}` : `${(c.levels[at.value] || {}).label || at.value} (${PROV[at.provenance]})`) : '?';
    return `<label for="f-ov-${k}">${esc(c.label)}<select id="f-ov-${k}" data-f="ov:${k}"><option value="">jak archetyp: ${esc(base)}</option>`
      + Object.entries(c.levels).map(([lk, lv]) => `<option value="${esc(lk)}"${ov[k] === lk ? ' selected' : ''}>${esc(lv.label)} – sprawdzone</option>`).join('')
      + '</select></label>';
  }).join('');
  const nOv = Object.keys(ov).length;
  return `<div class="card"><div class="edh"><h3>${esc(lab(d.id))}</h3>${zTag(r ? r.zone : null)}</div>
    <div class="fg">
      <label for="f-arch">Archetyp<select id="f-arch" data-f="archetype">${archOpts(d.archetype)}</select></label>
      <label for="f-room">Pomieszczenie<select id="f-room" data-f="room">${roomOpts(d.room)}</select></label>
      <label${a.core || zb || a.cloud === 'only' ? '' : ' for="f-remote"'}>Dostęp zdalny${remote}</label>
    </div>
    ${a.local_control ? `<label class="ck" for="f-local"><input type="checkbox" id="f-local" data-f="local"${d.local ? ' checked' : ''}> Sterowanie i podgląd lokalny w LAN</label>` : ''}
    ${a.nas_capable ? `<label class="ck" for="f-nas"><input type="checkbox" id="f-nas" data-f="nas"${d.nas ? ' checked' : ''}> ${(a.capabilities || []).includes('video') ? 'Zapis nagrań na NAS' : 'Odtwarzanie z NAS'}</label>` : ''}
    ${a.core ? '<p class="mu sm">Zasób Rdzenia: nie jest oceniany ani przenoszony – to cel ochrony.</p>'
      : `<details id="d-ov"${nOv ? ' open' : ''}><summary>Stan tego egzemplarza${nOv ? ` (${nOv} ${pl(nOv, 'nadpisanie', 'nadpisania', 'nadpisań')})` : ''}</summary>
         <p class="sm mu">Poziom sprawdzony pomiarem egzemplarza zastępuje wartość archetypu (proweniencja „sprawdzone”, TS 103 701).</p>
         <div class="fg">${crit}</div></details>`}
    <div class="row"><span class="sm metrics">${r && !r.core ? `Z ${f1(r.Z)} · K ${r.K} · E ${f2(r.E)} · R efekt. ${f1(r.r)}` : ''}</span>
      <span class="btns">${a.core ? '' : '<button data-act="why">Uzasadnienie</button>'}<button data-act="del">Usuń</button></span></div></div>`;
}

function vLegend() {
  const zs = zonesShown();
  return `<div class="card"><h3>Strefy</h3>
    <p class="mu sm">Strefy to grupy izolacji z różną polityką ruchu, a nie stopnie zaufania urządzeń (docs/model.md §9.4).</p>
    ${zs.map(z => {
      const zd = S.rubric.zones[z], n = S.res ? S.res.devices.filter(d => d.zone === z).length : 0;
      return `<div class="lg z-${zcls(z)}"><i></i><div><b>${esc(zLabel(z))}</b> <span class="mu sm">${zd ? `VLAN ${zd.vlan} · ` : ''}${n} urz.</span>
        <div class="mu sm">${esc(zd ? zd.description : 'Urządzenia Zigbee bez huba w scenariuszu – nie mają strefy sieci.')}</div>
        ${zd && zd.iot ? policy(zd.allows) : ''}</div></div>`;
    }).join('')}</div>`;
}

function vWarnings() {
  const w = S.res ? S.res.warnings : [];
  return w.length ? `<div class="card"><h3>Ostrzeżenia silnika</h3><ul class="sm">${w.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
}

function vHint() {
  return `<div class="card soft sm"><h3>Porównanie wariantów</h3>
    <p>„Zapisz jako wariant A” zapamiętuje bieżący wynik. Potem zmień urządzenie, λ, liczbę sieci albo wczytaj inny scenariusz –
    widok „Wyniki” pokaże różnice względem A. „Cofnij” przywraca poprzednią konfigurację.</p></div>`;
}

// --- wyniki ----------------------------------------------------------------

function vResults() {
  const res = S.res;
  if (!res) return noRes();
  const k = res.kpis, A = S.snap;
  const dl = (key, f) => (A && A.kpis[key] != null ? `<em class="dl">A: ${f(A.kpis[key])} (${sgn(k[key] - A.kpis[key], f)})</em>` : '');
  const iot = res.devices.filter(d => !d.core).sort((a, b) => b.r - a.r);
  const mx = Math.max(1, ...iot.map(d => d.flat.r));
  const fig = iot.map(d => {
    const fr = d.flat.r, sr = d.r, fp = 100 * fr / mx, sp = 100 * sr / mx, z = d.zone;
    const tip = `${lab(d.id)} · ${zLabel(z)}\npłaska sieć: R efekt. ${f1(fr)} (I ${f2(d.flat.I)})\npo segmentacji: R efekt. ${f1(sr)} (I ${f2(d.I)})`;
    return `<button class="db${S.sel === d.id ? ' on' : ''}" data-act="sel" data-id="${esc(d.id)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">`
      + `<span class="dn">${esc(lab(d.id))}</span><span class="trk"><i class="ln z-${zcls(z)}" style="left:${Math.min(sp, fp)}%;width:${Math.abs(fp - sp)}%"></i>`
      + `<i class="dot fl" style="left:${fp}%"></i><i class="dot z-${zcls(z)}" style="left:${sp}%"></i></span><span class="dv">${f0(fr)} → ${f0(sr)}</span></button>`;
  }).join('');
  const rows = iot.map(d => {
    const x = expl(d.id) || {}, sa = A && A.per[d.id];
    const dA = A ? `<td class="n">${sa ? (sa.zone !== d.zone ? `${esc(sa.zone)} → ${esc(d.zone)}, ` : '') + sgn(d.r - sa.r, f1) : 'nowe'}</td>` : '';
    const sens = d.sensitivity ?? (d.zigbee ? 'jak hub' : (S.deep ? '' : '—'));
    return `<tr class="r${S.sel === d.id ? ' on' : ''}" data-act="sel" data-id="${esc(d.id)}"><td>${esc(lab(d.id))}</td><td>${zTag(d.zone)}${d.zigbee ? ' <span class="mu sm">hub</span>' : ''}</td>`
      + `<td class="n">${f1(d.Z)}</td><td class="n">${d.K}</td><td class="n">${f2(d.E)}</td><td class="n">${f1(d.R)}</td><td class="n">${f2(d.I)}</td>`
      + `<td class="n"><b>${f1(d.r)}</b></td><td class="n">${d.exceptions.length}</td><td>${esc(x.confidence_label || f2(d.confidence))}</td><td class="sm">${esc(sens)}</td>${dA}</tr>`;
  }).join('');
  return `<div data-res class="${staleCls()}">
    <h2>Segmentacja obniża ryzyko łączne o ${f0(k.reduction_pct)}% przy ${k.exceptions} ${pl(k.exceptions, 'wyjątku', 'wyjątkach', 'wyjątkach')} przepływów</h2>
    ${A ? `<p class="mu">Porównanie z wariantem A: ${esc(A.label)}.</p>` : ''}
    <div class="kpi wide">
      <div><b>${f1(k.risk)}</b><span>ryzyko łączne po segmentacji</span>${dl('risk', f1)}</div>
      <div><b>${f1(k.flat_risk)}</b><span>ryzyko w płaskiej sieci</span>${dl('flat_risk', f1)}</div>
      <div><b>${k.exceptions}</b><span>wyjątki przepływów</span>${dl('exceptions', fi)}</div>
      <div><b>${f1(k.blast)}</b><span>śr. promień rażenia (płasko ${f1(k.blast_flat)})</span>${dl('blast', f1)}</div>
      <div><b>${k.core_reach}</b><span>z drogą do Rdzenia (płasko ${k.core_reach_flat})</span>${dl('core_reach', fi)}</div>
      <div><b>${f1(k.J)}</b><span>funkcja celu J (λ = ${f1(lambda())})</span>${dl('J', f1)}</div>
    </div>
    <div class="grid2">
      <div class="card"><h3>Ryzyko efektywne urządzeń: płaska sieć → po segmentacji</h3>
        <div class="key"><span><i style="border:2px solid var(--mu)"></i>płaska sieć</span><span><i style="background:var(--mu)"></i>po segmentacji (kolor strefy)</span></div>
        <div class="fig">${fig}</div></div>
      <div>${vWhy()}</div>
    </div>
    <h3 style="margin-top:24px">Tabela wygenerowana przez framework</h3>
    <div class="card sc"><table><thead><tr><th>Urządzenie</th><th>Strefa</th><th class="n">Z</th><th class="n">K</th><th class="n">E</th><th class="n">R</th><th class="n">I</th>
      <th class="n">R efekt.</th><th class="n">Wyjątki</th><th>Pewność</th><th>Wrażliwość ±1</th>${A ? '<th class="n">Δ wzgl. A</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
      ${vFormula()}</div>
    ${vDeep()}
  </div>`;
}

function vFormula() {
  const m = S.rubric.model, v = x => fv(x.value);
  return `<div class="formula sm mu" style="margin-top:10px">
    <p>Z – zaufanie z rubryki (Σ wᵢ·pᵢ / Σ wᵢ), K – konsekwencje funkcji (max punktów), E – ekspozycja z konfiguracji
    (chmura ${v(m.exposure.cloud)} / VPN ${v(m.exposure.vpn)} / brak ${v(m.exposure.none)} / Zigbee ${v(m.exposure.zigbee)}),
    R = (10 − Z)·(${v(m.risk_base)} + ${v(m.risk_k_slope)}·K), I = min(${v(m.impact_cap)}; ΣK osiągalnych / ${v(m.impact_k_divisor)} + ${v(m.impact_core_bonus)}, jeśli osiągalny Rdzeń),
    R efekt. = R·E·(1 + I). Współczynniki: <span class="as">ZAŁOŻENIE</span> – do kalibracji (docs/model.md §9). Zasoby Rdzenia nie są oceniane.</p></div>`;
}

function vDeep() {
  const res = S.res, v = res.verification;
  let ver = '';
  if (v) {
    if (v.skipped) ver = `<p>Weryfikacja pełnym przeszukaniem pominięta: ${v.combinations.toLocaleString('pl-PL')} kombinacji przekracza limit.</p>`;
    else {
      const gap = v.solution_J - v.optimum_J;
      ver = gap < 1e-6
        ? `<p>Weryfikacja: przydział optymalny (sprawdzono ${v.combinations.toLocaleString('pl-PL')} kombinacji).${v.differing.length ? ` Remis przy innym przydziale: ${v.differing.map(lab).join(', ')}.` : ''}</p>`
        : `<p>Weryfikacja: optimum J = ${f2(v.optimum_J)}, różnica ${f2(gap)}; inaczej przydzielone: ${v.differing.map(lab).join(', ')}.</p>`;
    }
  }
  return `<div class="card" style="margin-top:20px"><h3>Metoda i weryfikacja</h3>
    <p>Przydział: <b>${esc(res.method)}</b>${res.combinations ? ` (${res.combinations.toLocaleString('pl-PL')} kombinacji stref)` : ''}; J = ${f2(res.kpis.J)}${res.heuristic_J != null ? ` (heurystyka: ${f2(res.heuristic_J)})` : ''}.</p>
    ${ver}
    ${S.deep ? '<p class="sm mu">Weryfikacja i wrażliwość ±1 policzone dla bieżącej konfiguracji.</p>'
      : `<p class="sm mu">Wrażliwość ±1 sprawdza, czy przydział zmienia się, gdy Z urządzenia wzrośnie lub spadnie o 1 – trwa kilka sekund (dla dużych domów dłużej).</p>`}
    <button data-act="deep" ${S.busy || S.errors ? 'disabled' : ''}>${S.deep ? 'Policz ponownie' : 'Weryfikacja i wrażliwość ±1'}</button></div>`;
}

function vWhy() {
  const id = S.sel, x = id && expl(id);
  if (!x) return '<div class="card mu">Wybierz urządzenie na wykresie lub w tabeli, aby zobaczyć uzasadnienie oceny i strefy.</div>';
  if (x.core) {
    const n = x.iot_with_core_reach;
    return `<div class="card"><div class="edh"><h3>${esc(x.label)}</h3>${zTag('C')}</div>
      <p>Zasób Rdzenia (${esc(x.archetype)}, ${esc(x.room)}). Nie jest oceniany ani przenoszony – to cel, który segmentacja chroni.
      Drogę do Rdzenia ma teraz ${n} ${pl(n, 'urządzenie', 'urządzenia', 'urządzeń')} IoT.</p></div>`;
  }
  const crit = x.criteria.map(c => `<tr><td>${esc(c.criterion)}</td><td>${esc(c.effective)}${c.effective !== c.value ? ` <span class="sm mu">(archetyp: ${esc(c.value)})</span>` : ''} ${prov(c.provenance)}</td>`
    + `<td class="n">${f1(c.points)}</td><td class="n">${f2(c.weight)}</td></tr>`).join('');
  const notes = x.criteria.map(c => `<li><b>${esc(c.criterion)}</b>: ${esc(c.source)}${c.level_note ? `<br>Poziom: ${esc(c.level_note)}` : ''}`
    + `${c.attribute_note ? `<br>Atrybut: ${esc(c.attribute_note)}` : ''}${c.refs && c.refs.length ? `<br>Zob. też: ${c.refs.map(esc).join('; ')}` : ''}</li>`).join('');
  const flows = x.flows.map(f => {
    const [cls, txt] = FLOW_ST[f.status] || ['', f.status];
    return `<li>${esc(f.label)} <span class="mu sm">(${esc(f.port)})</span> – <span class="st ${cls}">${esc(txt)}</span></li>`;
  }).join('') || '<li class="mu">brak</li>';
  const paths = Object.entries(x.core_paths || {});
  const alt = x.alternatives.length ? `<h4>Strefy możliwe dla ${x.zone_inherited_from_hub ? 'huba (urządzenie dziedziczy jego strefę)' : 'urządzenia'}</h4>
    <table><thead><tr><th>Strefa</th><th class="n">Ryzyko łączne</th><th class="n">Wyjątki</th><th class="n">J</th></tr></thead><tbody>
    ${x.alternatives.map(a => `<tr${a.chosen ? ' class="on"' : ''}><td>${zTag(a.zone)}${a.chosen ? ' <span class="sm">wybrana</span>' : ''}</td><td class="n">${f1(a.risk)}</td><td class="n">${a.exceptions}</td><td class="n"><b>${f2(a.J)}</b></td></tr>`).join('')}
    </tbody></table>` : '';
  const blocked = x.s1_blocked_by && x.s1_blocked_by.length
    ? `<p class="sm">Strefa S1 niedostępna: próg Z ≥ ${fv(x.s1_gate)} nie jest spełniony przez: ${x.s1_blocked_by.map(lab).join(', ')}.</p>` : '';
  return `<div class="card"><div class="edh"><h3>${esc(x.label)}</h3>${zTag(x.zone)}</div>
    <p class="sm mu">${esc(x.archetype)} · ${esc(x.room)}</p>
    <h4>Zaufanie Z = ${f2(x.Z)} <span class="mu sm">(pewność ${esc(x.confidence_label)})</span></h4>
    <div class="sc"><table><thead><tr><th>Kryterium</th><th>Stan</th><th class="n">Pkt</th><th class="n">Waga</th></tr></thead><tbody>${crit}</tbody></table></div>
    <details id="d-notes"><summary>Źródła i notatki kryteriów</summary><ul class="notes">${notes}</ul></details>
    <h4>Ryzyko</h4>
    <ul class="sm">
      <li>K = ${x.K} – ${esc(x.capabilities.join(', '))}</li>
      <li>E = ${f2(x.E)} – ${esc(x.E_reason)}</li>
      <li>R = ${f2(x.R)}</li>
      <li>I = ${f2(x.I)} – osiągalne w strefie: ${x.reachable.length ? x.reachable.map(lab).map(esc).join(', ') : 'brak'}</li>
      ${paths.length ? `<li>Droga do Rdzenia: ${paths.map(([k, v]) => `${esc(lab(k))} (${esc(v)})`).join('; ')}</li>` : ''}
      <li><b>R efekt. = ${f2(x.r)}</b></li>
    </ul>
    <h4>Przepływy</h4><ul class="sm">${flows}</ul>
    ${alt}${blocked}
    ${x.sensitivity ? `<p class="sm">Wrażliwość na Z ± 1: ${esc(x.sensitivity)}.</p>` : ''}
  </div>`;
}

// --- przepływy i reguły -------------------------------------------------------

function vFlows() {
  const res = S.res;
  if (!res) return noRes();
  const ex = res.exceptions;
  const exTable = ex.length ? `<div class="sc"><table><thead><tr><th>Urządzenie</th><th>Przepływ</th><th>Kierunek</th><th>Port</th></tr></thead><tbody>
    ${ex.map(e => `<tr class="r" data-act="sel" data-id="${esc(e.device)}"><td>${esc(lab(e.device))}</td><td>${esc(e.flow)}</td><td>${esc(e.direction)}</td><td>${esc(e.port)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mu">Brak wyjątków – wszystkie przepływy mieszczą się w politykach stref.</p>';
  const zcards = zonesShown().map(z => {
    const zd = S.rubric.zones[z], ds = res.devices.filter(d => d.zone === z);
    const items = ds.map(d => {
      const fl = (expl(d.id) || {}).flows || d.flows.map(f => ({ ...f, status: '' }));
      const li = fl.map(f => {
        const [cls, , txt] = FLOW_ST[f.status] || ['', '', f.status];
        return `<li>${esc(f.label)} <span class="mu">(${esc(f.port)})</span>${txt ? ` – <span class="st ${cls}">${esc(txt)}</span>` : ''}</li>`;
      }).join('');
      return `<li><b>${esc(lab(d.id))}</b>${d.core ? ' <span class="mu">(zasób Rdzenia)</span>' : ''}${li ? `<ul>${li}</ul>` : ''}</li>`;
    }).join('');
    return `<div class="card"><div class="edh"><h3>${zTag(z)}</h3><span class="mu sm">${zd ? `VLAN ${zd.vlan}` : ''}</span></div>
      ${zd ? `<p class="sm mu">${esc(zd.description)}</p>${zd.iot ? policy(zd.allows) : ''}` : ''}
      <ul class="sm" style="margin-top:10px">${items || '<li class="mu">pusta</li>'}</ul></div>`;
  }).join('');
  const pol = Object.entries(S.rubric.zones).map(([z, zd]) => `<tr><td>${zTag(z)}</td><td class="n">${zd.vlan}</td>${POLICY.map(([k]) => `<td>${zd.iot ? (zd.allows[k] ? '✓ tak' : '✕ nie') : '–'}</td>`).join('')}<td class="sm">${esc(zd.description)}</td></tr>`).join('');
  return `<div data-res class="${staleCls()}">
    <h2>${ex.length} ${pl(ex.length, 'wyjątek', 'wyjątki', 'wyjątków')} od polityk stref</h2>
    <div class="card">${exTable}</div>
    <h3 style="margin-top:24px">Przepływy według stref</h3>
    <div class="cards">${zcards}</div>
    <h3 style="margin-top:24px">Polityka stref</h3>
    <div class="card sc"><table><thead><tr><th>Strefa</th><th class="n">VLAN</th>${POLICY.map(([, t]) => `<th>${t}</th>`).join('')}<th>Opis</th></tr></thead><tbody>${pol}</tbody></table>
      <p class="sm mu" style="margin-top:8px">Źródło polityki: ${esc(S.rubric.zone_policy_source)}${S.rubric.zone_policy_refs.length ? ` · ${S.rubric.zone_policy_refs.map(esc).join('; ')}` : ''}</p></div>
    <h3 style="margin-top:24px">Eksport</h3>
    <div class="card"><div class="btns">
      <button data-act="dl" data-fmt="md">Raport (Markdown)</button><button data-act="dl" data-fmt="csv">Tabela urządzeń (CSV)</button>
      <button data-act="dl" data-fmt="nft">Reguły nftables</button><button data-act="dl" data-fmt="json">Wynik (JSON)</button>
      <button data-act="nft">${S.nft ? 'Odśwież' : 'Pokaż'} szkic nftables</button></div>
      <p class="sm mu" style="margin-top:8px">Reguły nftables to szkic do przeglądu – nie były testowane na routerze.</p>
      ${S.nft ? `<pre>${esc(S.nft)}</pre>` : ''}</div>
  </div>`;
}

// --- wrażliwość -----------------------------------------------------------------

function vSweep() {
  const sw = S.sweep, P = S.params;
  if (!P) return '<div class="card mu">Wczytywanie listy parametrów…</div>';
  const groups = [...new Set(P.map(p => p.group))];
  const cur = P.find(p => p.name === sw.param) || P[0];
  const sel = groups.map(g => `<optgroup label="${esc(g)}">${P.filter(p => p.group === g).map(p => `<option value="${esc(p.name)}"${p.name === cur.name ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</optgroup>`).join('');
  const form = `<div class="card"><div class="sw-form">
      <label for="sw-param">Parametr<select id="sw-param">${sel}</select></label>
      <label for="sw-values">Wartości (puste = domyślna siatka)<input type="text" id="sw-values" value="${esc(sw.values)}" placeholder="od:do:krok, np. 0,02:0,12:0,01 albo 0,5 1 2"></label>
      <label class="ck" for="sw-refine"><input type="checkbox" id="sw-refine"${sw.refine ? ' checked' : ''}> zawężaj progi</label>
      <button class="pri" data-act="sweep" ${sw.busy ? 'disabled' : ''}>${sw.busy ? 'Liczenie…' : 'Przemiataj'}</button></div>
    <p class="sm mu" style="margin-top:8px">Wartość w scenariuszu bazowym „${esc(S.paramsFor)}”: ${fv(cur.value)}${cur.mode === 'rel' ? ' · zaburzenia względne' : ''}${cur.lo != null || cur.hi != null ? ` · zakres ${fv(cur.lo)} … ${cur.hi == null ? '∞' : fv(cur.hi)}` : ''}.
    Przemiatanie liczy się na bieżącej konfiguracji (z Twoimi zmianami). Jeden parametr naraz; reszta bez zmian.</p>
    ${sw.err ? `<div class="card err"><ul>${sw.err.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}</div>`;
  return `<h2>Jak przydział reaguje na zmianę jednego parametru</h2>
    <p class="mu" style="max-width:75ch">Współczynniki oznaczone jako ZAŁOŻENIE nie są skalibrowane (docs/model.md §9). Przemiatanie pokazuje, w jakim przedziale
    przydział stref się nie zmienia i przy jakich wartościach urządzenia zmieniają strefę.</p>
    ${form}${sw.res ? vSweepResult(sw.res) : ''}${vSummary()}`;
}

function vSweepResult(r) {
  const thr = r.thresholds.length ? `<ul class="sm">${r.thresholds.map(t => `<li>między ${fv(t.lo)} a ${fv(t.hi)}: ${t.moved.map(([d, a, b]) => `${esc(lab(d))} ${esc(a)} → ${esc(b)}`).join(', ')}</li>`).join('')}</ul>`
    : '<p class="sm mu">Brak zmian przydziału w badanym zakresie.</p>';
  const rows = r.points.map(p => `<tr><td class="n">${fv(p.value)}</td><td class="n">${f2(p.J)}</td><td class="n">${f1(p.risk)}</td><td class="n">${p.exceptions}</td>`
    + `<td class="n">${f0(p.reduction_pct)}%</td><td class="sm">${esc(p.method)}</td><td class="sm">${p.moved.length ? p.moved.map(([d, a, b]) => `${esc(lab(d))} ${esc(a)}→${esc(b)}`).join(', ') : '–'}</td></tr>`).join('');
  const si = r.stable_interval;
  return `<div class="card" style="margin-top:16px"><h3>${esc(r.param.label)} – funkcja celu J</h3>
    <p class="sm mu">Wartość bazowa ${fv(r.param.base)}${si ? `; przydział bez zmian w przedziale ${fv(si[0])} … ${fv(si[1])}` : ''}.
    ${r.monotonicity_violations.length ? `<b>Naruszenia monotoniczności: ${r.monotonicity_violations.length}</b>.` : ''}</p>
    <div class="key"><span><i style="background:var(--series)"></i>przydział jak w punkcie bazowym</span><span><i style="border:2px solid var(--series)"></i>inny przydział</span>
      <span><i style="background:var(--band);border-radius:2px"></i>przedział stabilny</span><span><i style="background:var(--mu);opacity:.35;border-radius:2px"></i>próg zmiany przydziału</span></div>
    <div class="chart">${sweepChart(r)}</div>
    <h4>Progi zmiany przydziału</h4>${thr}
    <details id="d-sweep-tab"><summary>Tabela punktów (${r.points.length})</summary><div class="sc"><table><thead><tr><th class="n">Wartość</th><th class="n">J</th><th class="n">Ryzyko</th>
      <th class="n">Wyjątki</th><th class="n">Redukcja</th><th>Metoda</th><th>Zmiany wzgl. bazowego</th></tr></thead><tbody>${rows}</tbody></table></div></details></div>`;
}

function niceTicks(a, b, n = 5) {
  const span = b - a;
  if (!(span > 0)) return [a];
  const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), e = raw / mag;
  const step = (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}

function sweepChart(r) {
  const pts = r.points.filter(p => Number.isFinite(p.J)).sort((a, b) => a.value - b.value);
  if (!pts.length) return '';
  const W = 1080, H = 340, m = { l: 56, r: 20, t: 28, b: 44 };
  let x0 = Math.min(...pts.map(p => p.value), r.param.base), x1 = Math.max(...pts.map(p => p.value), r.param.base);
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  let y0 = Math.min(...pts.map(p => p.J)), y1 = Math.max(...pts.map(p => p.J));
  const pad = (y1 - y0) * 0.12 || Math.abs(y1) * 0.1 || 1;
  y0 = Math.max(0, y0 - pad); y1 += pad;
  const X = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r), Y = v => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
  const xt = niceTicks(x0, x1, 6), yt = niceTicks(y0, y1, 4);
  const grid = yt.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('');
  const ax = yt.map(v => `<text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${fv(v)}</text>`).join('')
    + xt.map(v => `<text x="${X(v)}" y="${H - m.b + 18}" text-anchor="middle">${fv(v)}</text>`).join('');
  const si = r.stable_interval;
  const stable = si ? `<rect class="stable" x="${X(Math.max(si[0], x0))}" y="${m.t}" width="${Math.max(0, X(Math.min(si[1], x1)) - X(Math.max(si[0], x0)))}" height="${H - m.t - m.b}"/>` : '';
  const thr = r.thresholds.map(t => {
    const a = X(t.lo), b = X(t.hi), w = Math.max(2, b - a);
    const tip = `próg między ${fv(t.lo)} a ${fv(t.hi)}\n${t.moved.map(([d, p, q]) => `${lab(d)}: ${p} → ${q}`).join('\n')}`;
    return `<rect class="thr" x="${(a + b) / 2 - w / 2}" y="${m.t}" width="${w}" height="${H - m.t - m.b}" data-tip="${esc(tip)}"/>`;
  }).join('');
  const bx = X(r.param.base);
  const base = `<line class="ref" x1="${bx}" x2="${bx}" y1="${m.t}" y2="${H - m.b}"/><text class="reflbl" x="${bx + 4}" y="${m.t + 12}">bazowa ${fv(r.param.base)}</text>`;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.value).toFixed(1)},${Y(p.J).toFixed(1)}`).join('');
  const dots = pts.map(p => {
    const tip = `${r.param.label} = ${fv(p.value)}\nJ = ${f2(p.J)} · ryzyko ${f1(p.risk)} · wyjątki ${p.exceptions}`
      + (p.moved.length ? `\nzmiany: ${p.moved.map(([d, a, b]) => `${lab(d)} ${a}→${b}`).join(', ')}` : '\nprzydział jak bazowy');
    return `<circle class="pt${p.moved.length ? ' mv' : ''}" cx="${X(p.value)}" cy="${Y(p.J)}" r="4.5"/>`
      + `<circle class="hit" cx="${X(p.value)}" cy="${Y(p.J)}" r="12" data-tip="${esc(tip)}"/>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Funkcja celu J w zależności od parametru ${r.param.label}`)}">
    ${stable}<g class="grid">${grid}</g>${thr}${base}<path class="line" d="${path}"/>${dots}
    <g class="axis">${ax}</g><text class="ttl" x="${(W + m.l - m.r) / 2}" y="${H - 6}" text-anchor="middle">${esc(r.param.name)}</text>
    <text class="ttl" x="${m.l - 8}" y="${m.t - 12}" text-anchor="end">J</text></svg>`;
}

function vSummary() {
  const sm = S.summary;
  const head = `<div class="card" style="margin-top:20px"><h3>Podsumowanie wszystkich parametrów</h3>
    <p class="sm mu">Małe zaburzenia każdego parametru po kolei (kroki 1–3: dla wag i współczynników ±10%, ±25%, ±50%). Dla domu z ok. 20 urządzeniami
    trwa ok. 30 s, dla dużych domów dłużej. Kliknij wiersz, aby przemieść parametr.</p>
    <button data-act="summary" ${sm.busy ? 'disabled' : ''}>${sm.busy ? 'Liczenie… (to potrwa)' : sm.res ? 'Policz ponownie' : 'Policz podsumowanie'}</button>
    ${sm.err ? `<ul class="sm">${sm.err.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}`;
  if (!sm.res) return head + '</div>';
  const rows = sm.res.rows.map(r => `<tr class="r" data-act="sweep-param" data-param="${esc(r.param)}"><td>${esc(r.label)}</td><td class="sm mu">${esc(r.group)}</td>`
    + `<td class="n">${fv(r.base)}</td><td>${r.first_step ? `krok ${r.first_step}` : '<span class="mu">stabilny</span>'}</td><td class="n">${r.max_moved || '–'}</td>`
    + `<td class="n">${sgn(r.dJ_pct[0], f1)}% … ${sgn(r.dJ_pct[1], f1)}%</td><td class="n">${r.violations || '–'}</td></tr>`).join('');
  return `${head}<div class="sc" style="margin-top:12px"><table><thead><tr><th>Parametr</th><th>Grupa</th><th class="n">Bazowa</th><th>Pierwsza zmiana przydziału</th>
    <th class="n">Maks. przeniesionych</th><th class="n">ΔJ</th><th class="n">Naruszenia monot.</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

function parseValues(s) {
  s = s.trim();
  if (!s) return null;
  const num = t => {
    const v = parseFloat(t.replace(',', '.'));
    if (!Number.isFinite(v)) throw new Error(`„${t}” nie jest liczbą`);
    return v;
  };
  const parts = s.split(':');
  if (parts.length === 3) {
    const [a, b, st] = parts.map(x => num(x.trim()));
    if (!(st > 0) || b < a) throw new Error('zakres od:do:krok wymaga od ≤ do i kroku > 0');
    const out = [];
    for (let i = 0; ; i++) {
      const v = +(a + i * st).toPrecision(12);
      if (v > b + st * 1e-9) break;
      out.push(v);
      if (out.length > 200) throw new Error('maksymalnie 200 wartości');
    }
    return out;
  }
  if (parts.length !== 1) throw new Error('zakres zapisz jako od:do:krok');
  return s.split(/[\s;]+/).filter(Boolean).map(num);
}

// --- rubryka i archetypy ---------------------------------------------------------

function vRubric() {
  const r = S.rubric, m = r.model, sv = s => `${fv(s.value)} ${srcBadge(s.source)}`;
  const crit = Object.entries(r.criteria).map(([k, c]) => `<div class="card"><h3>${esc(c.label)} <code class="sm mu">${esc(k)}</code></h3>
    <p class="sm">Waga: ${sv(c.weight)}</p>
    <p class="sm mu">${esc(c.source)}</p>
    ${c.refs.length ? `<ul class="sm mu">${c.refs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <table><thead><tr><th>Poziom</th><th class="n">Pkt</th><th>Znaczenie</th></tr></thead><tbody>
    ${Object.entries(c.levels).map(([lk, lv]) => `<tr><td>${esc(lv.label)}${lk === c.worst ? ' <span class="mu sm">(najgorszy – dla „nieznane”)</span>' : ''}</td>`
      + `<td class="n">${fv(lv.points)} ${isAssumption(lv.source) ? '<span class="as">Z</span>' : ''}</td><td class="sm">${esc(lv.note || '')}</td></tr>`).join('')}
    </tbody></table></div>`).join('');
  const caps = Object.entries(r.capabilities).map(([k, c]) => `<tr><td>${esc(c.label)} <code class="sm mu">${esc(k)}</code></td><td class="n">${c.points}</td><td>${srcBadge(c.source)}</td></tr>`).join('');
  const optsList = Object.entries(m.options).map(([k, v]) => `<li><code>${esc(k)}</code> = ${esc(String(v))}</li>`).join('');
  return `<h2>Rubryka: kryteria, funkcje, współczynniki i strefy</h2>
    <p class="mu" style="max-width:75ch">Dane z <code>data/rubric.yaml</code>. Każda waga i wartość punktowa ma źródło; bez źródła oznaczona jako
    <span class="as">ZAŁOŻENIE</span> (w tabelach poziomów skrót <span class="as">Z</span>). Zestawienie źródeł: <code>docs/sources.md</code>.</p>
    <h3>Kryteria osi Z (zaufanie)</h3><div class="cards">${crit}</div>
    <div class="grid2" style="margin-top:20px">
      <div class="card"><h3>Funkcje urządzeń – punkty K</h3><table><thead><tr><th>Funkcja</th><th class="n">Pkt</th><th>Źródło</th></tr></thead><tbody>${caps}</tbody></table></div>
      <div class="card formula"><h3>Współczynniki modelu</h3>
        <p>R = (10 − Z)·(a + b·K): a = ${sv(m.risk_base)}, b = ${sv(m.risk_k_slope)}</p>
        <p>E – chmura ${sv(m.exposure.cloud)}, VPN ${sv(m.exposure.vpn)}, brak ${sv(m.exposure.none)}, Zigbee ${sv(m.exposure.zigbee)}</p>
        <p>I = min(cap; ΣK osiągalnych / d + bonus): d = ${sv(m.impact_k_divisor)}, cap = ${sv(m.impact_cap)}, bonus za Rdzeń = ${sv(m.impact_core_bonus)}</p>
        <p>Próg S1: Z ≥ ${sv(r.s1_gate)}</p>
        <p>R efekt. = R·E·(1 + I); J = Σ R efekt. + λ·liczba wyjątków</p>
        <h4>Opcje silnika (poprawki P1–P5, przeszukiwanie)</h4><ul class="sm">${optsList}</ul>
        <p class="sm mu">„Zgodność z prototypem” w nagłówku wyłącza poprawki P1–P5 (docs/model.md, „Różnice względem prototypu”).</p></div>
    </div>
    ${r.warnings.length ? `<div class="card" style="margin-top:20px"><h3>Ostrzeżenia rubryki</h3><ul class="sm">${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}`;
}

function vArchetypes() {
  const crit = S.rubric.criteria, caps = S.rubric.capabilities;
  const cards = Object.values(S.archetypes).map(a => {
    const flags = [a.core && 'zasób Rdzenia', a.hub && 'hub', a.local_control && 'sterowanie lokalne', a.nas_capable && 'współpraca z NAS',
      a.core_client && `klient Rdzenia: ${a.core_client_label || 'tak'}`].filter(Boolean);
    const rows = Object.entries(a.attributes).map(([k, at]) => {
      const c = crit[k] || { label: k, levels: {} };
      return `<tr${at.note ? ` data-tip="${esc(at.note)}"` : ''}><td>${esc(c.label)}</td><td>${esc((c.levels[at.value] || {}).label || at.value)}</td><td>${prov(at.provenance)}</td></tr>`;
    }).join('');
    const notes = Object.entries(a.attributes).filter(([, at]) => at.note).map(([k, at]) => `<li><b>${esc((crit[k] || {}).label || k)}</b>: ${esc(at.note)}</li>`).join('');
    return `<div class="card"><h3>${esc(a.name)} <code class="sm mu">${esc(a.key)}</code></h3>
      <p class="sm">${[CONN[a.connectivity] || a.connectivity, a.cloud && (CLOUD[a.cloud] || a.cloud)].filter(Boolean).map(esc).join(' · ')}
        · funkcje: ${a.capabilities.map(c => `${esc((caps[c] || {}).label || c)} (${(caps[c] || {}).points ?? '?'})`).join(', ')}</p>
      ${flags.length ? `<p class="sm mu">${flags.map(esc).join(' · ')}</p>` : ''}
      <table><tbody>${rows}</tbody></table>
      ${notes ? `<details id="d-arch-${esc(a.key)}"><summary>Uzasadnienia atrybutów</summary><ul class="notes">${notes}</ul></details>` : ''}</div>`;
  }).join('');
  return `<h2>Archetypy urządzeń</h2>
    <p class="mu" style="max-width:75ch">Dane z <code>data/archetypes.yaml</code> – klasy urządzeń, nie konkretne produkty. Proweniencja atrybutu:
    ${Object.keys(PROV).map(prov).join(' ')}; wartość „nieznane” liczy się jako najgorszy poziom skali. Stan konkretnego egzemplarza
    ustawisz w edytorze urządzenia (nadpisanie = „sprawdzone”).</p>
    <div class="cards">${cards}</div>`;
}

// ---------------------------------------------------------------------------
// Akcje
// ---------------------------------------------------------------------------
async function loadBase(id) {
  const d = await api('GET', '/api/scenarios/' + encodeURIComponent(id));
  const { warnings, ...scn } = d;
  S.baseId = id; S.scn = scn; S.dirty = false;
}

function addDevice() {
  const archKey = $('#new-arch').value, room = $('#new-room').value;
  let id = ($('#new-id').value || '').trim().replace(/\s+/g, '_');
  if (!id) {
    let i = 1;
    while (S.scn.devices.some(d => d.id === `${archKey}_${i}`)) i++;
    id = `${archKey}_${i}`;
  }
  if (!ID_RE.test(id)) return toast('Identyfikator: litery, cyfry, „_” lub „-” (do 40 znaków).');
  if (S.scn.devices.some(d => d.id === id)) return toast(`Urządzenie „${id}” już istnieje.`);
  S.newId = '';
  edit(s => { s.devices.push({ id, archetype: archKey, room, remote: 'relay' }); });
  S.sel = id; render();
}

function addRoom() {
  const key = S.newRoomKey.trim(), name = S.newRoomName.trim() || key;
  if (!ID_RE.test(key)) return toast('Klucz pomieszczenia: litery, cyfry, „_” lub „-”.');
  if (S.scn.rooms[key]) return toast(`Pomieszczenie „${key}” już istnieje.`);
  S.newRoomKey = ''; S.newRoomName = '';
  edit(s => { s.rooms[key] = name; });
}

function onField(t, f) {
  const v = t.type === 'checkbox' ? t.checked : t.value;
  if (f === 'roomname') { edit(s => { s.rooms[t.dataset.room] = String(v).trim() || t.dataset.room; }); return; }
  const id = S.sel;
  edit(s => {
    const d = s.devices.find(x => x.id === id);
    if (!d) return;
    if (f === 'archetype') {
      d.archetype = v;
      delete d.overrides;
      const a = S.archetypes[v] || {};
      if (!a.local_control) delete d.local;
      if (!a.nas_capable) delete d.nas;
    } else if (f === 'room') d.room = v;
    else if (f === 'remote') d.remote = v;
    else if (f === 'local' || f === 'nas') { if (v) d[f] = true; else delete d[f]; }
    else if (f.startsWith('ov:')) {
      const k = f.slice(3);
      d.overrides = { ...(d.overrides || {}) };
      if (v) d.overrides[k] = v; else delete d.overrides[k];
      if (!Object.keys(d.overrides).length) delete d.overrides;
    }
  });
}

function saveFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const DL = { md: ['md', 'text/markdown'], csv: ['csv', 'text/csv'], nft: ['nft', 'text/plain'], json: ['json', 'application/json'] };
async function download(fmt) {
  try {
    const out = await api('POST', `/api/analyze?format=${fmt}`, reqBody({ explain: fmt === 'json' }));
    const [ext, type] = DL[fmt];
    saveFile(`${slug(S.scn.name)}.${ext}`, typeof out === 'string' ? out : JSON.stringify(out, null, 2), `${type};charset=utf-8`);
  } catch (e) { toast(errList(e).join(' · ')); }
}

async function importFile(file) {
  let obj;
  try { obj = JSON.parse(await file.text()); } catch (_) { return toast('Plik nie jest poprawnym JSON-em (eksport scenariusza z tej strony).'); }
  if (!obj || typeof obj !== 'object') return toast('Oczekiwano obiektu scenariusza.');
  if (obj.extends) return toast('Plik z „extends” (wariant) – wczytaj go w CLI albo zapisz jako pełny scenariusz (rooms + devices).');
  if (!obj.rooms || !Array.isArray(obj.devices)) return toast('Scenariusz musi mieć pola rooms i devices.');
  const scn = { name: obj.name || file.name.replace(/\.json$/i, ''), settings: obj.settings || {}, rooms: obj.rooms, devices: obj.devices };
  try {
    await api('POST', '/api/analyze', { scenario: scn, prototype_compat: S.compat });
  } catch (e) { return toast('Silnik odrzucił scenariusz: ' + errList(e).join(' · ')); }
  S.hist.push(JSON.stringify({ scn: S.scn, dirty: S.dirty, baseId: S.baseId }));
  S.scn = scn; S.dirty = true; S.sel = null;
  afterChange();
  toast(`Wczytano scenariusz „${scn.name}”.`);
}

// adres widoku: #zakładka albo #zakładka/urządzenie (np. #wyniki/kamera_wejscie)
const syncHash = () => history.replaceState(null, '', '#' + S.tab + (S.sel ? '/' + encodeURIComponent(S.sel) : ''));
function parseHash() {
  const [tab, dev] = location.hash.slice(1).split('/');
  return { tab: TABS.some(([k]) => k === tab) ? tab : null, dev: dev ? decodeURIComponent(dev) : null };
}
function setTab(tab) {
  if (!TABS.some(([k]) => k === tab)) return;
  S.tab = tab;
  syncHash(); save(); render();
  if (tab === 'wrazliwosc') ensureParams();
}
window.addEventListener('hashchange', () => {
  const h = parseHash();
  if (h.dev && S.scn.devices.some(d => d.id === h.dev)) S.sel = h.dev;
  if (h.tab) setTab(h.tab);
});

async function ensureParams() {
  if (S.params && S.paramsFor === S.baseId) return;
  try {
    S.params = await api('GET', '/api/parameters?scenario=' + encodeURIComponent(S.baseId));
    S.paramsFor = S.baseId;
    if (!S.params.some(p => p.name === S.sweep.param)) S.sweep.param = S.params[0] ? S.params[0].name : '';
  } catch (e) { S.params = []; S.sweep.err = errList(e); }
  if (S.tab === 'wrazliwosc') render();
}

async function runSweep() {
  const sw = S.sweep;
  let values;
  try { values = parseValues(sw.values); } catch (e) { sw.err = [e.message]; return render(); }
  sw.busy = true; sw.err = null; render();
  try {
    sw.res = await api('POST', '/api/sweep', reqBody({ param: sw.param, values, refine: sw.refine }));
  } catch (e) { sw.err = errList(e); sw.res = null; }
  sw.busy = false; render();
}

async function runSummary() {
  const sm = S.summary;
  sm.busy = true; sm.err = null; render();
  try { sm.res = await api('POST', '/api/sweep/summary', reqBody({})); } catch (e) { sm.err = errList(e); }
  sm.busy = false; render();
}

function snapLabel() {
  return `${S.scn.name || 'scenariusz'}${S.dirty ? ' (zmieniony)' : ''} · λ ${f1(lambda())} · sieci IoT: ${nets()}${S.compat ? ' · zgodność z prototypem' : ''}`;
}

let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, 4200);
}

// ---------------------------------------------------------------------------
// Zdarzenia
// ---------------------------------------------------------------------------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (!t || t.disabled) return;
  const act = t.dataset.act;
  switch (act) {
    case 'tab': setTab(t.dataset.tab); break;
    case 'sel': S.sel = t.dataset.id; syncHash(); save(); render(); break;
    case 'why': setTab('wyniki'); window.scrollTo({ top: 0 }); break;
    case 'del': { const id = S.sel; S.sel = null; edit(s => { s.devices = s.devices.filter(d => d.id !== id); }); break; }
    case 'add': addDevice(); break;
    case 'addroom': addRoom(); break;
    case 'delroom': { const k = t.dataset.room; edit(s => { delete s.rooms[k]; }); break; }
    case 'undo': {
      if (!S.hist.length) break;
      const h = JSON.parse(S.hist.pop());
      S.scn = h.scn; S.dirty = h.dirty; S.baseId = h.baseId;
      afterChange(); break;
    }
    case 'snap':
      if (!S.res) break;
      S.snap = { label: snapLabel(), kpis: S.res.kpis, per: Object.fromEntries(S.res.devices.filter(d => !d.core).map(d => [d.id, { zone: d.zone, r: d.r }])) };
      save(); render(); toast('Zapisano bieżący wynik jako wariant A. Zmień konfigurację, aby porównać.'); break;
    case 'clrsnap': S.snap = null; save(); render(); break;
    case 'deep': schedule(true); break;
    case 'dl': download(t.dataset.fmt); break;
    case 'nft':
      api('POST', '/api/analyze?format=nft', reqBody({})).then(txt => { S.nft = txt; render(); }, err => toast(errList(err).join(' · ')));
      break;
    case 'export-scn':
      saveFile(`${slug(S.scn.name)}.json`, JSON.stringify(S.scn, null, 2) + '\n', 'application/json;charset=utf-8');
      toast('Zapisano scenariusz w JSON – to też poprawny YAML, więc działa w CLI: python -m engine plik.json');
      break;
    case 'import': $('#imp').click(); break;
    case 'sweep': runSweep(); break;
    case 'summary': runSummary(); break;
    case 'sweep-param': S.sweep.param = t.dataset.param; S.sweep.values = ''; runSweep(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    default: break;
  }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.f) return onField(t, t.dataset.f);
  switch (t.id) {
    case 'scn-base': {
      const prev = JSON.stringify({ scn: S.scn, dirty: S.dirty, baseId: S.baseId });
      try {
        await loadBase(t.value);
        S.hist.push(prev); S.sel = null; afterChange();
        if (S.tab === 'wrazliwosc') ensureParams();
      } catch (err) { toast(errList(err).join(' · ')); syncHeader(); }
      break;
    }
    case 'lam': edit(s => { s.settings = { ...(s.settings || {}), lambda: +t.value }; }); break;
    case 'nets': edit(s => { s.settings = { ...(s.settings || {}), iot_networks: +t.value }; }); break;
    case 'compat': S.compat = t.checked; afterChange(); break;
    case 'imp': if (t.files[0]) importFile(t.files[0]); t.value = ''; break;
    case 'new-arch': S.newArch = t.value; break;
    case 'new-room': S.newRoom = t.value; break;
    case 'sw-param': S.sweep.param = t.value; S.sweep.values = ''; render(); break;
    case 'sw-refine': S.sweep.refine = t.checked; break;
    default: break;
  }
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'lam') $('#lam-out').textContent = f1(+t.value);
  else if (t.id === 'new-id') S.newId = t.value;
  else if (t.id === 'new-room-key') S.newRoomKey = t.value;
  else if (t.id === 'new-room-name') S.newRoomName = t.value;
  else if (t.id === 'sw-values') S.sweep.values = t.value;
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'new-id') addDevice();
  else if (e.target.id === 'new-room-key' || e.target.id === 'new-room-name') addRoom();
  else if (e.target.id === 'sw-values') runSweep();
});

document.addEventListener('toggle', e => { if (e.target.id) S.openD[e.target.id] = e.target.open; }, true);

// podpowiedzi (wykresy, notatki atrybutów)
const tip = $('#tip');
function placeTip(e) {
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > window.innerHeight - 8) y = e.clientY - h - pad;
  tip.style.left = `${Math.max(8, x)}px`; tip.style.top = `${Math.max(8, y)}px`;
}
document.addEventListener('pointerover', e => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip; tip.hidden = false; placeTip(e);
});
document.addEventListener('pointermove', e => { if (!tip.hidden) placeTip(e); });
document.addEventListener('scroll', () => { tip.hidden = true; }, true);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
async function init() {
  $('#tabs').innerHTML = TABS.map(([k, t]) => `<button role="tab" data-act="tab" data-tab="${k}" aria-selected="false">${t}</button>`).join('');
  try {
    const [rubric, archetypes, scenarios] = await Promise.all([api('GET', '/api/rubric'), api('GET', '/api/archetypes'), api('GET', '/api/scenarios')]);
    Object.assign(S, { rubric, archetypes, scenarios });
  } catch (e) {
    main.innerHTML = `<div class="card err"><h3>Nie udało się wczytać danych frameworku</h3><p>${esc(e.message)}</p>
      <p class="sm mu">Uruchom serwer: <code>.venv\\Scripts\\python.exe -m app</code> i otwórz http://127.0.0.1:8000/</p></div>`;
    return;
  }
  $('#scn-base').innerHTML = opts(S.scenarios.map(s => [s.id, `${s.name} (${s.devices} urz.)`]), S.baseId);
  $('#nets').innerHTML = opts(Object.entries(S.rubric.networks).sort((a, b) => b[0] - a[0]).map(([n, zs]) => [n, `${n} (${zs.join(', ')})`]), '3');
  const saved = restore();
  if (saved && S.scenarios.some(s => s.id === saved.baseId)) {
    Object.assign(S, {
      baseId: saved.baseId, scn: saved.scn, compat: !!saved.compat, dirty: !!saved.dirty, snap: saved.snap || null,
      tab: TABS.some(([k]) => k === saved.tab) ? saved.tab : 'plan', sel: saved.sel || null,
    });
    S.sweep.param = saved.sweepParam || '';
  } else {
    try {
      await loadBase(S.scenarios.some(s => s.id === 'dom7') ? 'dom7' : S.scenarios[0].id);
    } catch (e) {
      main.innerHTML = `<div class="card err"><h3>Nie udało się wczytać scenariusza</h3><p>${esc(e.message)}</p></div>`;
      return;
    }
  }
  const h = parseHash();
  if (h.tab) S.tab = h.tab;
  if (h.dev && S.scn.devices.some(d => d.id === h.dev)) S.sel = h.dev;
  render();
  runAnalysis(false);
  if (S.tab === 'wrazliwosc') ensureParams();
}
init();
})();
