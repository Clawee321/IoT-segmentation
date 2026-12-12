import type { Networks, Rule, ZoneId } from "./types.ts";

export interface Zone {
  label: string;
  /** Poziom ochrony: połączenia mogą inicjować tylko sieci o poziomie wyższym lub równym. */
  level: number;
  purpose: string;
}

export const ZONES: Record<ZoneId, Zone> = {
  household: { label: "Domownicy", level: 3, purpose: "komputery, telefony i dane domowników" },
  critical: { label: "Krytyczne", level: 2, purpose: "zaufane urządzenia, których przejęcie otwiera drzwi albo daje obraz lub mikrofon" },
  iot: { label: "IoT", level: 1, purpose: "pozostałe zaufane urządzenia" },
  untrusted: { label: "Niezaufane", level: 0, purpose: "urządzenia bez minimum bezpieczeństwa" },
};

export const ZONE_ORDER: ZoneId[] = ["household", "critical", "iot", "untrusted"];

export const RULES: Record<Rule, { when: string; zone: string }> = {
  1: { when: "urządzenie domowników", zone: "Domownicy" },
  2: { when: "urządzenie Zigbee", zone: "strefa jego huba" },
  3: { when: "brak minimum bezpieczeństwa", zone: "Niezaufane" },
  4: { when: "urządzenie krytyczne", zone: "Krytyczne" },
  5: { when: "pozostałe", zone: "IoT" },
};

// Strefy w sieciach routera. Przy mniejszej liczbie sieci strefy łączą się w kolejności odwrotnej
// do ważności rozdziałów: najpierw Krytyczne z IoT, na końcu Niezaufane z resztą. 0 = sieć płaska.
const LAYOUTS: Record<Networks, ZoneId[][]> = {
  0: [["household", "critical", "iot", "untrusted"]],
  1: [["household"], ["critical", "iot", "untrusted"]],
  2: [["household"], ["critical", "iot"], ["untrusted"]],
  3: [["household"], ["critical"], ["iot"], ["untrusted"]],
};

export const layout = (networks: Networks) => LAYOUTS[networks];

export const segmentLevel = (zones: ZoneId[]) => Math.min(...zones.map((z) => ZONES[z].level));
