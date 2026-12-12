import { HOUSEHOLD, INTERNET } from "./analyse.ts";
import { KINDS } from "./catalog.ts";
import { measures } from "./plan.ts";
import type { Flow, Plan } from "./types.ts";
import { RULES, ZONES } from "./zones.ts";

const STATUS: Record<Flow["status"], string> = { allowed: "dozwolone", exception: "przejście", blocked: "zablokowane" };
export const statusLabel = (f: Flow) => STATUS[f.status];

export function routerLabel(p: Plan): string {
  if (p.router.networks === 0) return "sieć płaska (bez podziału)";
  const n = p.router.networks === 1 ? "1 sieć IoT" : `${p.router.networks} sieci IoT`;
  return `${n}, izolacja klientów ${p.router.isolation ? "dostępna" : "niedostępna"}`;
}

const endpoint = (p: Plan, id: string) =>
  id === HOUSEHOLD ? "Domownicy" : id === INTERNET ? "Internet" : p.byId.get(id)!.name;

/** Szkic reguł nftables dla routera z siecią VLAN na każdą sieć planu. Adresy trzeba uzupełnić. */
export function nftables(p: Plan): string {
  if (p.router.networks === 0) return "# Sieć płaska: jedna sieć, router nie filtruje ruchu między urządzeniami.\n";
  const vlan = (id: string) => `vlan${p.segments[p.byId.get(id)!.segment].vlan}`;
  const set = (id: string) => `dev_${id}`;
  const name = (id: string) => p.byId.get(id)!.name.replaceAll('"', "'");
  const crossing = p.flows.filter(
    (f) => f.type === "local" && f.status !== "blocked" && p.byId.get(f.from)!.segment !== p.byId.get(f.to)!.segment,
  );
  const control = p.flows.filter((f) => f.type === "control");
  const internet = p.flows.filter((f) => f.type === "internet");
  const used = new Set([...crossing.flatMap((f) => [f.from, f.to]), ...control.map((f) => f.to), ...internet.map((f) => f.from)]);

  const port = (spec?: string) => {
    const m = spec?.match(/^(tcp|udp)\/(\d+)$/);
    return m ? ` ${m[1]} dport ${m[2]}` : "";
  };

  const out = [
    `# ${p.home.name}: ${routerLabel(p)}`,
    `# Sieci: ${p.segments.map((s) => `vlan${s.vlan} – ${s.name}`).join(", ")}; łącze internetowe: wan.`,
    "# Zbiory dev_* i vendor_* trzeba uzupełnić adresami (stałe dzierżawy DHCP, adresy usług producentów).",
    "table inet segmentacja {",
    ...[...used].map((id) => `  set ${set(id)} { type ipv4_addr; }  # ${name(id)}`),
    ...internet.filter((f) => p.byId.get(f.from)!.internet === "vendor").map((f) => `  set vendor_${f.from} { type ipv4_addr; flags interval; }  # usługi producenta: ${name(f.from)}`),
    "",
    "  chain forward {",
    "    type filter hook forward priority filter; policy drop;",
    "    ct state established,related accept",
    "    ct state invalid drop",
    "",
    "    # Domownicy: internet i sterowanie urządzeniami",
    `    iifname "vlan${p.segments[0].vlan}" oifname "wan" accept`,
    ...control.map((f) => `    iifname "vlan${p.segments[0].vlan}" ip daddr @${set(f.to)} accept comment "${name(f.to)}: ${f.what}"`),
  ];
  if (crossing.length) {
    out.push("", "    # Połączenia między sieciami");
    for (const f of crossing)
      out.push(`    iifname "${vlan(f.from)}" ip saddr @${set(f.from)} ip daddr @${set(f.to)}${port(f.port)} accept comment "${name(f.from)}: ${f.what}"`);
  }
  out.push("", "    # Internet urządzeń IoT");
  for (const f of internet)
    out.push(
      p.byId.get(f.from)!.internet === "vendor"
        ? `    ip saddr @${set(f.from)} oifname "wan" ip daddr @vendor_${f.from} accept`
        : `    ip saddr @${set(f.from)} oifname "wan" accept comment "${name(f.from)}: pełny internet"`,
    );
  out.push("  }", "}");
  for (const s of p.segments.filter((s) => s.isolation))
    out.push(`# Izolacja klientów w vlan${s.vlan} (${s.name}): włączyć w punkcie dostępowym i na przełączniku – nftables jej nie zapewnia.`);
  for (const f of p.flows.filter((f) => f.status === "blocked"))
    out.push(`# Zablokowane: ${name(f.from)} → ${endpoint(p, f.to)} (${f.what}).`);
  return out.join("\n") + "\n";
}

const cell = (s: string | number) => String(s).replaceAll("|", "\\|");
const row = (cells: (string | number)[]) => `| ${cells.map(cell).join(" | ")} |`;

export function markdown(p: Plan): string {
  const m = measures(p);
  const f = measures(p.flat);
  const out = [
    `# Plan segmentacji: ${p.home.name}`,
    "",
    p.home.summary,
    "",
    `Router: ${routerLabel(p)}.`,
    "",
    "## Sieci",
    "",
    row(["Sieć", "VLAN", "Urządzenia", "Izolacja klientów"]),
    row(["---", "---", "---", "---"]),
    ...p.segments.map((s) => row([s.name, p.router.networks ? s.vlan : "–", s.devices.map((id) => p.byId.get(id)!.name).join(", "), s.isolation ? "tak" : "nie"])),
    "",
    "## Urządzenia",
    "",
    row(["Urządzenie", "Typ", "Strefa", "Reguła", "Uzasadnienie"]),
    row(["---", "---", "---", "---", "---"]),
    ...p.devices.map((d) => row([d.name, KINDS[d.kind].label, ZONES[d.zone].label, `${d.rule}. ${RULES[d.rule].when}`, d.reason])),
    "",
    "## Połączenia między urządzeniami",
    "",
  ];
  const local = p.flows.filter((x) => x.type === "local");
  if (local.length) {
    out.push(row(["Połączenie", "Cel", "Wynik", "Uzasadnienie"]), row(["---", "---", "---", "---"]));
    for (const x of local)
      out.push(row([`${endpoint(p, x.from)} → ${endpoint(p, x.to)}`, x.port ? `${x.what}, ${x.port}` : x.what, statusLabel(x), x.reason]));
  } else out.push("Brak.");
  out.push(
    "",
    "## Efekt",
    "",
    row(["Miara", "Sieć płaska", "Plan"]),
    row(["---", "---", "---"]),
    row(["Dostęp do urządzeń krytycznych (w tym niezaufanych)", `${f.critical} (${f.untrustedCritical})`, `${m.critical} (${m.untrustedCritical})`]),
    row(["Dostęp do sieci domowników (w tym niezaufanych)", `${f.household} (${f.untrustedHousehold})`, `${m.household} (${m.untrustedHousehold})`]),
    row(["Utracone funkcje", f.lost, m.lost]),
    "",
    "## Zalecenia",
    "",
    ...(p.advice.length ? p.advice.map((a, i) => `${i + 1}. ${a.text}`) : ["Brak."]),
    "",
  );
  return out.join("\n");
}
