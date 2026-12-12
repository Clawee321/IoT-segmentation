import { describe, expect, it } from "vitest";
import { HOMES } from "../src/data/homes.ts";
import { ALL_MET, NOTHING_KNOWN, analyse, markdown, measures, nftables, plan, unmet } from "../src/engine/index.ts";
import type { Device, Networks, Router } from "../src/engine/index.ts";

const R3: Router = { networks: 3, isolation: true };
const ROUTERS: Router[] = ([0, 1, 2, 3] as Networks[]).flatMap((networks) => [
  { networks, isolation: true },
  { networks, isolation: false },
]);

const laptop: Device = { id: "laptop", name: "Laptop", kind: "computer" };
const nas: Device = { id: "nas", name: "NAS", kind: "nas" };
const bulb: Device = { id: "bulb", name: "Żarówka", kind: "bulb", baseline: { ...ALL_MET, updates: false } };
const lock: Device = { id: "lock", name: "Zamek", kind: "lock", baseline: ALL_MET };
const camera: Device = {
  id: "cam", name: "Kamera", kind: "camera", baseline: ALL_MET,
  uses: [{ to: "nas", what: "zapis nagrań", port: "tcp/445" }],
};
const plug: Device = { id: "plug", name: "Gniazdko", kind: "plug", baseline: ALL_MET };
const hub: Device = { id: "hub", name: "Hub", kind: "hub", baseline: ALL_MET };
const sensor: Device = { id: "sensor", name: "Czujnik", kind: "zb_sensor", baseline: ALL_MET, hub: "hub" };

const place = (devices: Device[], router = R3) => analyse(devices, router).byId;

describe("minimum bezpieczeństwa", () => {
  it("„nie wiadomo” liczy się jak „nie”", () => {
    expect(unmet({ ...ALL_MET, encryption: null })).toEqual({ failed: ["encryption"], unknown: ["encryption"] });
    expect(unmet(ALL_MET).failed).toEqual([]);
  });

  it("urządzenie bez opisu trafia do strefy Niezaufane", () => {
    const d = place([{ id: "x", name: "X", kind: "plug" }]).get("x")!;
    expect(d.baseline).toEqual(NOTHING_KNOWN);
    expect(d.zone).toBe("untrusted");
  });
});

describe("reguły przydziału", () => {
  it("1 – urządzenia domowników, 4 – krytyczne, 5 – pozostałe", () => {
    const r = place([laptop, nas, lock, plug]);
    expect([r.get("laptop")!.rule, r.get("nas")!.zone]).toEqual([1, "household"]);
    expect([r.get("lock")!.rule, r.get("lock")!.zone]).toEqual([4, "critical"]);
    expect([r.get("plug")!.rule, r.get("plug")!.zone]).toEqual([5, "iot"]);
  });

  it("3 przed 4 – krytyczne bez minimum idzie do Niezaufane", () => {
    const weakLock = { ...lock, baseline: { ...ALL_MET, passwords: false } };
    const d = place([weakLock]).get("lock")!;
    expect([d.rule, d.zone]).toEqual([3, "untrusted"]);
    expect(d.reason).toContain("uniwersalne hasło domyślne");
  });

  it("2 – urządzenie Zigbee jest w strefie huba", () => {
    const r = place([hub, sensor]);
    expect([r.get("sensor")!.rule, r.get("sensor")!.zone]).toEqual([2, r.get("hub")!.zone]);
  });

  it("hub przejmuje brak minimum od swojego urządzenia Zigbee", () => {
    const old = { ...sensor, baseline: { ...ALL_MET, updates: false } };
    const r = place([hub, old]);
    expect(r.get("hub")!.zone).toBe("untrusted");
    expect(r.get("hub")!.assessment.untrustedVia).toEqual(["sensor"]);
    expect(r.get("hub")!.reason).toContain("„Czujnik”");
    expect(r.get("sensor")!.zone).toBe("untrusted");
  });

  it("hub sterujący zamkiem Zigbee jest krytyczny", () => {
    const zbLock: Device = { id: "zl", name: "Zamek Zigbee", kind: "zb_lock", baseline: ALL_MET, hub: "hub" };
    const r = place([hub, zbLock]);
    expect([r.get("hub")!.rule, r.get("hub")!.zone, r.get("zl")!.zone]).toEqual([4, "critical", "critical"]);
  });
});

describe("sieci routera", () => {
  it("łączy strefy: najpierw Krytyczne z IoT, potem Niezaufane z resztą", () => {
    const names = (networks: Networks) => analyse([laptop], { networks, isolation: true }).segments.map((s) => s.name);
    expect(names(3)).toEqual(["Domownicy", "Krytyczne", "IoT", "Niezaufane"]);
    expect(names(2)).toEqual(["Domownicy", "Krytyczne + IoT", "Niezaufane"]);
    expect(names(1)).toEqual(["Domownicy", "Krytyczne + IoT + Niezaufane"]);
    expect(names(0)).toEqual(["Sieć płaska"]);
  });

  it("izolacja klientów tylko w sieci IoT z urządzeniem niezaufanym", () => {
    const iso = (devices: Device[], router: Router) => analyse(devices, router).segments.map((s) => s.isolation);
    expect(iso([laptop, lock, plug, bulb], R3)).toEqual([false, false, false, true]);
    expect(iso([laptop, lock, plug], { networks: 1, isolation: true })).toEqual([false, false]);
    expect(iso([laptop, lock, bulb], { networks: 1, isolation: true })).toEqual([false, true]);
    expect(iso([laptop, lock, bulb], { networks: 1, isolation: false })).toEqual([false, false]);
    expect(iso([laptop, bulb], { networks: 0, isolation: true })).toEqual([false]);
  });
});

describe("połączenia", () => {
  const status = (devices: Device[], router: Router, from: string) =>
    analyse(devices, router).flows.find((f) => f.type === "local" && f.from === from)!.status;

  it("w stronę sieci bardziej chronionej: zaufane dostaje wąskie przejście, niezaufane nie", () => {
    expect(status([nas, camera], R3, "cam")).toBe("exception");
    const tv: Device = { id: "tv", name: "TV", kind: "tv", baseline: { ...ALL_MET, updates: false }, uses: [{ to: "nas", what: "filmy" }] };
    expect(status([nas, tv], R3, "tv")).toBe("blocked");
  });

  it("brak przejścia, gdy do urządzenia sięgają niezaufane z tej samej sieci", () => {
    const devices = [laptop, nas, camera, bulb];
    expect(status(devices, { networks: 1, isolation: false }, "cam")).toBe("blocked");
    expect(status(devices, { networks: 1, isolation: true }, "cam")).toBe("exception");
    expect(status(devices, { networks: 2, isolation: false }, "cam")).toBe("exception");
  });

  it("w tej samej sieci: izolacja klientów blokuje, bez niej dozwolone", () => {
    const speaker: Device = { id: "sp", name: "Głośnik", kind: "speaker", baseline: ALL_MET };
    const tv: Device = { id: "tv", name: "TV", kind: "tv", baseline: ALL_MET, uses: [{ to: "sp", what: "dźwięk" }] };
    expect(status([tv, speaker, bulb], { networks: 1, isolation: true }, "tv")).toBe("blocked");
    expect(status([tv, speaker, bulb], { networks: 1, isolation: false }, "tv")).toBe("allowed");
    expect(status([tv, speaker, bulb], { networks: 2, isolation: true }, "tv")).toBe("allowed");
  });

  it("w stronę sieci mniej chronionej: dozwolone", () => {
    const alarm: Device = { id: "al", name: "Alarm", kind: "alarm", baseline: ALL_MET, uses: [{ to: "plug", what: "syrena" }] };
    expect(status([alarm, plug], R3, "al")).toBe("allowed");
  });

  it("internet i sterowanie wynikają z potrzeb urządzenia", () => {
    const flows = analyse([{ ...camera, internet: "none", uses: [] }, plug], R3).flows;
    expect(flows.filter((f) => f.from === "cam" || f.to === "cam").map((f) => f.type)).toEqual(["control"]);
    expect(flows.filter((f) => f.from === "plug").map((f) => f.type)).toEqual(["internet"]);
  });
});

describe("zasięg i miary", () => {
  it("sieć płaska: każde urządzenie IoT sięga wszystkich urządzeń z adresem IP", () => {
    const a = analyse([laptop, nas, lock, plug, bulb, hub, sensor], { networks: 0, isolation: true });
    expect(a.byId.get("bulb")!.reach.sort()).toEqual(["hub", "laptop", "lock", "nas", "plug"]);
    expect(a.byId.get("sensor")!.reach).toEqual(["hub"]);
    expect(a.exposure.critical.sort()).toEqual(["bulb", "hub", "plug"]);
  });

  for (const home of HOMES) {
    describe(home.name, () => {
      for (const router of ROUTERS) {
        const label = `${router.networks} sieci, izolacja ${router.isolation ? "tak" : "nie"}`;
        it(`niezmienniki – ${label}`, () => {
          const p = plan(home, router);
          const m = measures(p);
          const f = measures(p.flat);
          // podział nie zwiększa dostępu
          expect(m.critical).toBeLessThanOrEqual(f.critical);
          expect(m.household).toBeLessThanOrEqual(f.household);
          if (router.networks > 0) {
            // żadne niezaufane urządzenie nie sięga sieci domowników
            expect(m.untrustedHousehold).toBe(0);
            // przejście nie dostaje urządzenie, do którego sięga niezaufane
            for (const x of p.flows.filter((x) => x.status === "exception"))
              for (const d of p.devices.filter((d) => !d.assessment.trusted)) expect(d.reach).not.toContain(x.from);
          }
          if (router.networks > 0 && router.isolation) expect(m.untrustedCritical).toBe(0);
          // urządzenie niezaufane z adresem IP zawsze w strefie Niezaufane
          for (const d of p.devices) if (d.role !== "radio" && !d.assessment.trusted) expect(d.zone).toBe("untrusted");
        });
      }
    });
  }
});

describe("scenariusze", () => {
  const home = (id: string) => HOMES.find((h) => h.id === id)!;

  it("dom rodzinny: kamery z przejściem do NAS, telewizor traci odtwarzanie", () => {
    const p = plan(home("dom_rodzinny"));
    const zones = Object.fromEntries(p.devices.map((d) => [d.id, d.zone]));
    expect(zones).toMatchObject({
      kamera_wejscie: "critical", zamek: "critical", glosnik_salon: "critical",
      niania: "untrusted", tv: "untrusted", zarowka_ogrod: "untrusted",
      pralka: "iot", hub: "iot", czujnik_drzwi: "iot",
    });
    const local = p.flows.filter((f) => f.type === "local").map((f) => `${f.from}>${f.to}:${f.status}`);
    expect(local).toEqual([
      "kamera_wejscie>nas:exception", "kamera_ogrod>nas:exception",
      "glosnik_salon>glosnik_kuchnia:allowed", "tv>nas:blocked",
    ]);
    expect(measures(p)).toEqual({ critical: 5, household: 2, untrustedCritical: 0, untrustedHousehold: 0, lost: 1 });
    expect(measures(p.flat)).toMatchObject({ critical: 13, household: 13, untrustedCritical: 5, untrustedHousehold: 5 });
    expect(p.advice[0].devices).toEqual(["niania"]);
  });

  it("dom rodzinny, jedna sieć IoT: izolacja chroni, ale blokuje wspólne odtwarzanie", () => {
    const withIsolation = measures(plan(home("dom_rodzinny"), { networks: 1, isolation: true }));
    expect(withIsolation).toMatchObject({ critical: 0, household: 2, lost: 2 });
    const without = plan(home("dom_rodzinny"), { networks: 1, isolation: false });
    expect(measures(without)).toMatchObject({ untrustedCritical: 5, household: 0, lost: 3 });
    expect(without.advice.at(-1)!.text).toMatch(/^Z izolacją klientów/);
  });

  it("kawalerka: jedna sieć z izolacją – zamek poza zasięgiem, telewizor bez głośnika", () => {
    const p = plan(home("kawalerka"));
    expect(p.segments.map((s) => s.isolation)).toEqual([false, true]);
    expect(measures(p)).toMatchObject({ critical: 0, household: 0, lost: 1 });
    expect(p.flows.find((f) => f.status === "blocked")!.reason).toContain("Izolacja klientów");
    expect(p.advice.map((a) => a.devices[0])).toEqual(["kamera", "tv", "pralka"]);
  });

  it("mieszkanie z Zigbee: stary czujnik przenosi hub z zamkiem do Niezaufane", () => {
    const p = plan(home("mieszkanie_zigbee"));
    expect(p.byId.get("hub")!.zone).toBe("untrusted");
    expect(p.byId.get("zamek")!.zone).toBe("untrusted");
    expect(p.advice[0].text).toContain("Po wymianie trafiłyby do strefy Krytyczne");
    expect(p.flows.find((f) => f.from === "hub" && f.type === "local")!.status).toBe("blocked");
    expect(p.advice.at(-1)!.text).toMatch(/^Przy trzech sieciach IoT/);
  });

  // Tabele w docs/model.md §10: [krytyczne, w tym niezaufane, domownicy, w tym niezaufane, utracone].
  it("liczby z opisu modelu", () => {
    const row = (id: string, networks: Networks, isolation: boolean) => {
      const m = measures(analyse(home(id).devices, { networks, isolation }));
      return [m.critical, m.untrustedCritical, m.household, m.untrustedHousehold, m.lost];
    };
    expect(row("dom_rodzinny", 0, false)).toEqual([13, 5, 13, 5, 0]);
    expect(row("dom_rodzinny", 1, false)).toEqual([13, 5, 0, 0, 3]);
    expect(row("dom_rodzinny", 1, true)).toEqual([0, 0, 2, 0, 2]);
    expect(row("dom_rodzinny", 2, true)).toEqual([8, 0, 2, 0, 1]);
    expect(row("dom_rodzinny", 3, false)).toEqual([9, 4, 2, 0, 1]);
    expect(row("dom_rodzinny", 3, true)).toEqual([5, 0, 2, 0, 1]);
    expect(row("kawalerka", 0, false)).toEqual([7, 4, 7, 4, 0]);
    expect(row("kawalerka", 1, true)).toEqual([0, 0, 0, 0, 1]);
    expect(row("mieszkanie_zigbee", 0, false)).toEqual([6, 1, 6, 1, 0]);
    expect(row("mieszkanie_zigbee", 2, true)).toEqual([5, 0, 0, 0, 1]);
  });
});

describe("eksport", () => {
  const p = plan(HOMES[0]);

  it("nftables: polityka drop, przejścia tylko dla dozwolonych połączeń", () => {
    const nft = nftables(p);
    expect(nft).toContain("policy drop;");
    expect(nft).toContain('ip saddr @dev_kamera_wejscie ip daddr @dev_nas tcp dport 445 accept');
    expect(nft).not.toContain("ip saddr @dev_tv ip daddr @dev_nas");
    expect(nft).toContain("# Zablokowane: Telewizor → NAS (odtwarzanie filmów).");
    expect(nft).toContain("# Izolacja klientów w vlan40 (Niezaufane)");
    expect(nftables(plan(HOMES[0], { networks: 0, isolation: false }))).toMatch(/^# Sieć płaska/);
  });

  it("markdown: wszystkie urządzenia i zalecenia", () => {
    const md = markdown(p);
    for (const d of p.devices) expect(md).toContain(`| ${d.name} |`);
    expect(md).toContain("## Zalecenia");
  });
});

describe("walidacja danych", () => {
  it("zgłasza błędy po polsku", () => {
    expect(() => analyse([{ id: "a", name: "A", kind: "toster" as never }], R3)).toThrow("Nieznany typ");
    expect(() => analyse([laptop, laptop], R3)).toThrow("dwa razy");
    expect(() => analyse([sensor], R3)).toThrow("musi wskazywać hub");
    expect(() => analyse([{ ...camera, uses: [{ to: "nic", what: "x" }] }], R3)).toThrow("nieprawidłowy cel");
  });
});
