import { analyse } from "./analyse.ts";
import { ALL_MET } from "./requirements.ts";
import { devicesN, joinAnd, q } from "./text.ts";
import type { Advice, Analysis, Home, Plan, Router } from "./types.ts";
import { ZONES } from "./zones.ts";

export const FLAT: Router = { networks: 0, isolation: false };

export function plan(home: Home, router: Router = home.router): Plan {
  const result = analyse(home.devices, router);
  return { home, router, ...result, flat: analyse(home.devices, FLAT), advice: advise(home, router, result) };
}

export const lost = (a: Analysis) => a.flows.filter((f) => f.status === "blocked");

/** Miary wyniku: dostęp niezaufanych, dostęp wszystkich urządzeń IoT, utracone funkcje. */
export function measures(a: Analysis) {
  const untrusted = (ids: string[]) => ids.filter((id) => !a.byId.get(id)!.assessment.trusted).length;
  return {
    critical: a.exposure.critical.length,
    household: a.exposure.household.length,
    untrustedCritical: untrusted(a.exposure.critical),
    untrustedHousehold: untrusted(a.exposure.household),
    lost: lost(a).length,
  };
}

/**
 * Czy wariant b warto polecić zamiast a. Najważniejszy jest dostęp urządzeń niezaufanych – jego spadek
 * wystarcza, jak przy izolacji klientów w modelu. Bez niego b nie może być gorszy w żadnej mierze.
 */
function better(b: Analysis, a: Analysis): boolean {
  const x = measures(b);
  const y = measures(a);
  const ux = x.untrustedCritical + x.untrustedHousehold;
  const uy = y.untrustedCritical + y.untrustedHousehold;
  if (ux !== uy) return ux < uy;
  const pairs = [[x.lost, y.lost], [x.critical, y.critical], [x.household, y.household]];
  return pairs.every(([p, r]) => p <= r) && pairs.some(([p, r]) => p < r);
}

function compare(b: Analysis, a: Analysis): string {
  const x = measures(b);
  const y = measures(a);
  const parts: string[] = [];
  if (x.critical !== y.critical) parts.push(`dostęp do urządzeń krytycznych – ${x.critical} zamiast ${y.critical} urządzeń`);
  if (x.household !== y.household) parts.push(`dostęp do sieci domowników – ${x.household} zamiast ${y.household}`);
  if (x.lost !== y.lost) parts.push(`utracone funkcje – ${x.lost} zamiast ${y.lost}`);
  return parts.join(", ");
}

function advise(home: Home, router: Router, a: Analysis): Advice[] {
  const out: Advice[] = [];
  const name = (id: string) => q(a.byId.get(id)!.name);

  // Urządzenie krytyczne bez minimum: podział sieci chroni przed nim resztę domu, ale nie jego samego.
  for (const d of a.devices) {
    if (!d.ownCritical || !d.assessment.failed.length) continue;
    out.push({
      text: `${q(d.name)} to urządzenie krytyczne (${d.assessment.impact}) bez minimum bezpieczeństwa. Strefa ${ZONES[d.zone].label} chroni przed nim resztę domu, ale nie chroni jego samego – do wymiany albo sprawdzenia u producenta.`,
      devices: [d.id],
    });
  }

  // Najsłabsze ogniwo huba: co by się stało, gdyby jego urządzenia Zigbee spełniały minimum.
  for (const hub of a.devices) {
    const culprits = hub.assessment.untrustedVia;
    if (!culprits.length) continue;
    const fixed = home.devices.map((d) => (culprits.includes(d.id) ? { ...d, baseline: ALL_MET } : d));
    const after = analyse(fixed, router).byId.get(hub.id)!;
    const network = a.devices.filter((d) => d.hub === hub.id);
    const critical = network.filter((d) => d.ownCritical).map((d) => q(d.name));
    const verb = culprits.length > 1 ? "przenoszą" : "przenosi";
    out.push({
      text:
        `${joinAnd(culprits.map(name))} ${verb} ${q(hub.name)} i ${devicesN(network.length)} Zigbee` +
        `${critical.length ? `, w tym ${joinAnd(critical)},` : ""} do strefy ${ZONES[hub.zone].label}.` +
        (after.zone !== hub.zone ? ` Po wymianie trafiłyby do strefy ${ZONES[after.zone].label}.` : ""),
      devices: [...culprits, hub.id],
    });
  }

  // Utracone funkcje i to, co je przywróci.
  for (const f of lost(a)) {
    const src = a.byId.get(f.from)!;
    const culprits = src.assessment.failed.length ? [src.id] : src.assessment.untrustedVia;
    const remedy = !src.assessment.trusted
      ? `wróci, gdy ${joinAnd(culprits.map(name))} ${culprits.length > 1 ? "spełnią" : "spełni"} minimum bezpieczeństwa`
      : a.segments[src.segment].isolation
        ? "blokuje je izolacja klientów; wróci przy osobnej sieci dla urządzeń niezaufanych"
        : "wróci po włączeniu izolacji klientów albo przy osobnej sieci dla urządzeń niezaufanych";
    out.push({ text: `Utracone: ${q(src.name)} → ${name(f.to)} (${f.what}) – ${remedy}.`, devices: [f.from, f.to] });
  }

  // Inne ustawienia routera – tylko gdy dają lepszy wynik (sieć płaską porównujemy zawsze).
  const options: [Router, string][] = [];
  if (router.networks > 0 && !router.isolation) options.push([{ ...router, isolation: true }, "Z izolacją klientów"]);
  if (router.networks < 3) options.push([{ networks: 3, isolation: true }, "Przy trzech sieciach IoT i izolacji klientów"]);
  for (const [alt, label] of options) {
    const b = analyse(home.devices, alt);
    if (router.networks === 0 || better(b, a)) {
      out.push({ text: `${label}: ${compare(b, a)}.`, devices: [] });
      break;
    }
  }

  // Urządzenia niezaufane wyłącznie z braku informacji.
  const unknownOnly = a.devices.filter(
    (d) => d.assessment.failed.length > 0 && d.assessment.failed.length === d.assessment.unknown.length && d.role !== "radio",
  );
  if (unknownOnly.length)
    out.push({
      text: `Tylko z braku informacji w strefie Niezaufane: ${joinAnd(unknownOnly.map((d) => q(d.name)))}. Brakujące odpowiedzi podaje producent (deklaracja zgodności, polityka zgłaszania podatności, okres wsparcia).`,
      devices: unknownOnly.map((d) => d.id),
    });

  return out;
}
