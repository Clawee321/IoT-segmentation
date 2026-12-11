// Generuje wyniki referencyjne z prototypu (prototype/prototyp-segmentacja-iot.html)
// do testu regresji silnika: tests/fixtures/prototype_dom7.json.
//
// Uruchomienie (z katalogu głównego repozytorium):
//   node tools/extract_prototype_reference.mjs
//
// Skrypt wycina <script> z prototypu, uruchamia go w piaskownicy vm z atrapą DOM
// i wystawia wewnętrzne funkcje (solve, exhaustive, kpis, csv, nft...). Prototypu nie modyfikuje.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "prototype", "prototyp-segmentacja-iot.html"), "utf8");
const m = html.match(/<script>([\s\S]*)<\/script>/);
if (!m) throw new Error("Nie znaleziono <script> w prototypie");
let code = m[1].trim();
if (!code.startsWith("{") || !code.endsWith("}")) throw new Error("Nieoczekiwany kształt skryptu prototypu");

// Wystawienie API z bloku przed jego zamknięciem.
const hook = `
globalThis.__P = {
  fresh, solve, exhaustive, kpis, exList, nft, csv, md, sensitivity, prep, evalA,
  getSt: () => st, setSt: (v) => { st = v; },
};
`;
code = code.slice(0, -1) + hook + "}";

const stubEl = () => ({
  innerHTML: "", textContent: "", value: "", disabled: false, hidden: false,
  addEventListener() {}, focus() {}, scrollIntoView() {},
});
const sandbox = {
  document: {
    querySelector: stubEl, getElementById: stubEl, addEventListener() {}, activeElement: null,
  },
  localStorage: { getItem: () => null, setItem() {} },
  window: { scrollTo() {} },
  navigator: {},
  setTimeout, clearTimeout, console,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const P = sandbox.__P;

const plain = (o) => JSON.parse(JSON.stringify(o));

function snapshot(R) {
  const st = P.getSt();
  const devices = {};
  for (const d of st.dev) {
    const mm = R.S.m[d.id];
    const p = R.e.per[d.id];
    const f = R.fl.per[d.id];
    devices[d.id] = {
      Z: mm.Z, K: mm.K, E: mm.E, R: mm.R, conf: mm.conf, core: mm.core, zigbee: mm.zb,
      zone: R.e.zo[d.id] ?? null,
      flows: plain(R.S.fl[d.id]),
      ...(p ? { I: p.I, r: p.r, n: p.n, core_reach: p.core, exceptions: plain(p.ex) } : {}),
      ...(f ? { flat: { I: f.I, r: f.r, n: f.n, core_reach: f.core } } : {}),
    };
  }
  return {
    assignment: plain(R.asg),
    candidates: plain(R.S.cand),
    movable: plain(R.S.mov),
    sr: R.e.sr, sf: R.e.sf, J: R.e.J,
    flat_sr: R.fl.sr,
    kpis: plain(P.kpis(R)),
    exception_list: P.exList(R).map((x) => ({ device: x.d.id, flow: x.f.lab, type: x.f.t, dir: x.dir, port: x.f.port, zone: x.z })),
    devices,
    csv: P.csv(R),
    nft: P.nft(R),
    md: P.md(R),
  };
}

function runCase(name, scenario, mutate) {
  const st = P.fresh();
  mutate(st);
  P.setSt(st);
  const R = P.solve();
  const out = { name, scenario, networks: st.k, lam: st.lam, ...snapshot(R) };
  out.sensitivity = plain(P.sensitivity(R));
  const x = P.exhaustive();
  out.exhaustive = x.skip ? { N: x.N, skipped: true } : { N: x.N, best_J: x.best, best_assignment: plain(x.ba) };
  return out;
}

const cases = [];
for (const k of [3, 2, 1]) {
  for (const lam of [0, 1, 2]) {
    cases.push(runCase(`dom7_k${k}_lam${lam}`, "dom7.yaml", (st) => { st.k = k; st.lam = lam; }));
  }
}
// Pokaz 1: kamera w gabinecie przez VPN, podgląd lokalny i zapis na NAS.
cases.push(runCase("demo_kamera_vpn", "dom7_kamera_vpn.yaml", (st) => {
  const d = st.dev.find((x) => x.id === "kamera_gabinet");
  Object.assign(d, { remote: "vpn", local: true, nas: true });
}));
// Pokaz 2: jedna sieć IoT.
cases.push(runCase("demo_jedna_siec", "dom7_jedna_siec.yaml", (st) => { st.k = 1; }));
// Pokaz 3: wymiana kamery niani na kamerę z RTSP.
cases.push(runCase("demo_niania_rtsp", "dom7_niania_rtsp.yaml", (st) => {
  const d = st.dev.find((x) => x.id === "niania");
  d.a = "local_cam"; d.ov = {};
}));

const outPath = join(root, "tests", "fixtures", "prototype_dom7.json");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify({
  source: "prototype/prototyp-segmentacja-iot.html",
  generator: "tools/extract_prototype_reference.mjs",
  cases,
}, null, 1) + "\n", "utf8");
console.log(`Zapisano ${cases.length} przypadków do ${outPath}`);
for (const c of cases) {
  console.log(`${c.name}: płasko ${c.flat_sr.toFixed(2)} → ${c.sr.toFixed(2)}, wyjątki ${c.sf}, J ${c.J.toFixed(3)}, optimum ${c.exhaustive.best_J?.toFixed(3)}`);
}
