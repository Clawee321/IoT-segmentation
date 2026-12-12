import { KINDS } from "./catalog.ts";
import { NOTHING_KNOWN, describeUnmet, unmet } from "./requirements.ts";
import { fewNames, joinAnd, q } from "./text.ts";
import type {
  Analysis, Assessment, Device, DeviceResult, Exposure, Flow, FlowStatus, Router, Segment, Use, ZoneId,
} from "./types.ts";
import { ZONES, layout, segmentLevel } from "./zones.ts";

/** Umowne końce połączeń, które nie są urządzeniami. */
export const HOUSEHOLD = "@domownicy";
export const INTERNET = "@internet";

type Draft = Omit<DeviceResult, "assessment" | "zone" | "rule" | "reason" | "segment" | "reach">;
type Placement = Pick<DeviceResult, "zone" | "rule" | "reason">;

const isIp = (d: Draft) => d.role !== "radio";
const isIot = (d: Draft) => d.role === "iot" || d.role === "hub";

function resolve(input: Device[]): Draft[] {
  const seen = new Set<string>();
  const drafts: Draft[] = input.map((d) => {
    const kind = KINDS[d.kind];
    if (!kind) throw new Error(`Nieznany typ urządzenia ${q(String(d.kind))} (${d.id}).`);
    if (seen.has(d.id)) throw new Error(`Identyfikator ${q(d.id)} występuje dwa razy.`);
    seen.add(d.id);
    const radio = kind.role === "radio";
    return {
      id: d.id,
      name: d.name,
      kind: d.kind,
      role: kind.role,
      baseline: d.baseline ?? NOTHING_KNOWN,
      internet: radio ? "none" : (d.internet ?? kind.internet),
      control: radio ? false : (d.control ?? kind.control),
      ownCritical: kind.role !== "household" && (d.critical ?? kind.impact !== undefined),
      uses: d.uses ?? [],
      hub: d.hub,
    };
  });
  const byId = new Map(drafts.map((d) => [d.id, d]));
  for (const d of drafts) {
    if (d.role === "radio" && byId.get(d.hub ?? "")?.role !== "hub")
      throw new Error(`Urządzenie Zigbee ${q(d.name)} musi wskazywać hub.`);
    if (d.uses.length && !isIot(d))
      throw new Error(`${q(d.name)}: połączenia lokalne opisuje się tylko dla urządzeń IoT z adresem IP.`);
    for (const u of d.uses) {
      const t = byId.get(u.to);
      if (!t || !isIp(t) || t.id === d.id) throw new Error(`${q(d.name)}: nieprawidłowy cel połączenia ${q(u.to)}.`);
    }
  }
  return drafts;
}

function assess(d: Draft, all: Draft[]): Assessment {
  if (d.role === "household") return { failed: [], unknown: [], trusted: true, critical: false, untrustedVia: [], criticalVia: [] };
  const { failed, unknown } = unmet(d.baseline);
  const network = d.role === "hub" ? all.filter((r) => r.hub === d.id) : [];
  const untrustedVia = network.filter((r) => unmet(r.baseline).failed.length > 0).map((r) => r.id);
  const criticalVia = network.filter((r) => r.ownCritical).map((r) => r.id);
  return {
    failed,
    unknown,
    trusted: failed.length === 0 && untrustedVia.length === 0,
    critical: d.ownCritical || criticalVia.length > 0,
    impact: d.ownCritical ? (KINDS[d.kind].impact ?? "oznaczone jako krytyczne") : undefined,
    untrustedVia,
    criticalVia,
  };
}

/** Reguły 1 i 3–5; reguła 2 (urządzenia Zigbee) zależy od strefy huba. */
function place(d: Draft, a: Assessment, byId: Map<string, Draft>): Placement {
  const names = (ids: string[]) => joinAnd(ids.map((id) => q(byId.get(id)!.name)));
  if (d.role === "household") return { zone: "household", rule: 1, reason: "Urządzenie domowników – to je chroni podział sieci." };
  if (!a.trusted) {
    const own = a.failed.length ? `Nie spełnia minimum bezpieczeństwa: ${describeUnmet(d.baseline)}.` : "";
    const verb = a.untrustedVia.length > 1 ? "nie spełniają" : "nie spełnia";
    const via = a.untrustedVia.length
      ? `W jego sieci Zigbee minimum ${verb} ${names(a.untrustedVia)} – kto je przejmie, może przez radio zaatakować hub.`
      : "";
    return { zone: "untrusted", rule: 3, reason: [own, via].filter(Boolean).join(" ") };
  }
  if (a.critical) {
    const own = d.ownCritical ? `Urządzenie krytyczne: ${a.impact}.` : "";
    const first = byId.get(a.criticalVia[0] ?? "");
    const via =
      a.criticalVia.length === 1
        ? `Steruje krytycznym urządzeniem ${q(first!.name)}: ${KINDS[first!.kind].impact ?? "oznaczonym jako krytyczne"}.`
        : a.criticalVia.length > 1
          ? `Steruje krytycznymi urządzeniami ${names(a.criticalVia)}.`
          : "";
    return { zone: "critical", rule: 4, reason: [own, via].filter(Boolean).join(" ") };
  }
  return { zone: "iot", rule: 5, reason: "Spełnia minimum bezpieczeństwa i nie jest krytyczne." };
}

export function analyse(input: Device[], router: Router): Analysis {
  const drafts = resolve(input);
  const byDraft = new Map(drafts.map((d) => [d.id, d]));
  const assessment = new Map(drafts.map((d) => [d.id, assess(d, drafts)]));

  const placement = new Map<string, Placement>();
  for (const d of drafts) if (d.role !== "radio") placement.set(d.id, place(d, assessment.get(d.id)!, byDraft));
  for (const d of drafts) {
    if (d.role !== "radio") continue;
    const hub = byDraft.get(d.hub!)!;
    placement.set(d.id, {
      zone: placement.get(hub.id)!.zone,
      rule: 2,
      reason: `Łączy się przez Zigbee tylko z hubem ${q(hub.name)}, więc należy do jego strefy.`,
    });
  }

  const trusted = (d: Draft) => assessment.get(d.id)!.trusted;
  const segments: Segment[] = layout(router.networks).map((zones, index) => {
    const members = drafts.filter((d) => zones.includes(placement.get(d.id)!.zone));
    return {
      index,
      vlan: 10 * (index + 1),
      name: router.networks === 0 ? "Sieć płaska" : zones.map((z: ZoneId) => ZONES[z].label).join(" + "),
      zones,
      // Izolacja klientów w każdej sieci IoT, w której jest urządzenie niezaufane (EN 303 645, def. „isolable”).
      isolation: router.isolation && index > 0 && members.some((d) => isIp(d) && !trusted(d)),
      devices: members.map((d) => d.id),
    };
  });
  const segmentOf = (id: string) => segments.find((s) => s.devices.includes(id))!;

  const local = (d: Draft, u: Use): Flow => {
    const target = byDraft.get(u.to)!;
    const from = segmentOf(d.id);
    const to = segmentOf(target.id);
    const flow = (status: FlowStatus, reason: string): Flow => ({ type: "local", from: d.id, to: target.id, what: u.what, port: u.port, status, reason });
    if (from === to) {
      return from.isolation
        ? flow("blocked", `Izolacja klientów w sieci ${q(from.name)} nie przepuszcza ruchu między urządzeniami.`)
        : flow("allowed", "W tej samej sieci.");
    }
    if (segmentLevel(to.zones) < segmentLevel(from.zones)) return flow("allowed", "W stronę sieci mniej chronionej.");
    if (!trusted(d)) return flow("blocked", "Urządzenie niezaufane nie dostaje przejścia do sieci bardziej chronionej.");
    const neighbours = from.isolation ? [] : drafts.filter((n) => n !== d && from.devices.includes(n.id) && isIp(n) && !trusted(n));
    if (neighbours.length)
      return flow(
        "blocked",
        `W tej samej sieci są urządzenia niezaufane bez izolacji klientów (${fewNames(neighbours.map((n) => n.name))}); przejście otworzyłoby drogę także im.`,
      );
    return flow("exception", `Wąskie przejście: tylko ${q(d.name)} → ${q(target.name)}${u.port ? `, ${u.port}` : ""}.`);
  };

  const flows: Flow[] = [];
  for (const d of drafts) {
    if (!isIot(d)) continue;
    if (d.internet !== "none")
      flows.push({
        type: "internet",
        from: d.id,
        to: INTERNET,
        what: d.internet === "vendor" ? "usługi producenta" : "dowolne usługi",
        status: "allowed",
        reason: d.internet === "vendor" ? "Tylko adresy usług producenta." : "Pełny dostęp do internetu.",
      });
    if (d.control)
      flows.push({
        type: "control",
        from: HOUSEHOLD,
        to: d.id,
        what: "sterowanie z aplikacji",
        status: "allowed",
        reason: segmentOf(d.id).index === 0 ? "W tej samej sieci." : "Połączenie inicjuje sieć domowników, bardziej chroniona.",
      });
    for (const u of d.uses) flows.push(local(d, u));
  }

  // Zasięg: z kim urządzenie może samo nawiązać połączenie. Router nie filtruje ruchu wewnątrz sieci,
  // chyba że działa izolacja klientów; między sieciami przechodzi tylko to, co dopuszczają połączenia.
  const reach = (d: Draft): string[] => {
    if (d.role === "radio") return [d.hub!];
    if (d.role === "household") return [];
    const s = segmentOf(d.id);
    const out = new Set<string>();
    if (!s.isolation) for (const id of s.devices) if (id !== d.id && isIp(byDraft.get(id)!)) out.add(id);
    for (const f of flows) if (f.type === "local" && f.from === d.id && f.status !== "blocked") out.add(f.to);
    return [...out];
  };

  const devices: DeviceResult[] = drafts.map((d) => ({
    ...d,
    assessment: assessment.get(d.id)!,
    ...placement.get(d.id)!,
    segment: segmentOf(d.id).index,
    reach: reach(d),
  }));
  const byId = new Map(devices.map((d) => [d.id, d]));
  return { devices, byId, segments, flows, exposure: exposure(devices, byId) };
}

function exposure(devices: DeviceResult[], byId: Map<string, DeviceResult>): Exposure {
  const attackers = devices.filter((d) => d.role === "iot" || d.role === "hub");
  const criticalTarget = (id: string) => {
    const t = byId.get(id)!;
    return t.role !== "radio" && t.assessment.critical;
  };
  return {
    critical: attackers.filter((a) => a.reach.some(criticalTarget)).map((a) => a.id),
    household: attackers.filter((a) => a.reach.some((id) => byId.get(id)!.role === "household")).map((a) => a.id),
  };
}
