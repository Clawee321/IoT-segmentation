import type { KindId } from "./catalog.ts";

/** Odpowiedź na pytanie o wymaganie: tak, nie albo nie wiadomo (null). */
export type Answer = boolean | null;

export type RequirementId = "passwords" | "reports" | "updates" | "encryption";
export type Baseline = Record<RequirementId, Answer>;

/** Czego urządzenie potrzebuje z internetu: nic, tylko usług producenta, dowolnych adresów. */
export type Internet = "none" | "vendor" | "open";

/** household – sprzęt domowników; hub – bramka sieci Zigbee; radio – urządzenie Zigbee bez adresu IP. */
export type Role = "household" | "iot" | "hub" | "radio";

export type ZoneId = "household" | "critical" | "iot" | "untrusted";
export type Networks = 0 | 1 | 2 | 3;
export type Rule = 1 | 2 | 3 | 4 | 5;

/** Połączenie, które urządzenie samo nawiązuje z innym urządzeniem w domu. */
export interface Use {
  to: string;
  what: string;
  /** Protokół i port, np. "tcp/445". */
  port?: string;
}

export interface Device {
  id: string;
  name: string;
  kind: KindId;
  /** Minimum bezpieczeństwa. Brak danych liczy się jak „nie wiadomo”. Sprzęt domowników nie jest oceniany. */
  baseline?: Baseline;
  /** Domyślne wartości trzech pól poniżej pochodzą z typu urządzenia. */
  internet?: Internet;
  /** Czy domownicy łączą się z urządzeniem w sieci lokalnej (aplikacja, przesyłanie obrazu). */
  control?: boolean;
  critical?: boolean;
  uses?: Use[];
  /** Urządzenie Zigbee: identyfikator huba. */
  hub?: string;
}

/** Możliwości routera: liczba sieci dla urządzeń IoT (0 = sieć płaska) i izolacja klientów w sieci. */
export interface Router {
  networks: Networks;
  isolation: boolean;
}

export interface Home {
  id: string;
  name: string;
  summary: string;
  router: Router;
  devices: Device[];
}

export interface Assessment {
  /** Niespełnione wymagania własne (odpowiedź „nie” albo „nie wiadomo”). */
  failed: RequirementId[];
  /** Te z niespełnionych, przy których odpowiedź brzmi „nie wiadomo”. */
  unknown: RequirementId[];
  /** Spełnia minimum; hub – razem z całą swoją siecią Zigbee. */
  trusted: boolean;
  /** Urządzenie krytyczne; hub – także gdy steruje krytycznym urządzeniem Zigbee. */
  critical: boolean;
  /** Skutek przejęcia urządzenia krytycznego. */
  impact?: string;
  /** Hub: urządzenia Zigbee bez minimum bezpieczeństwa. */
  untrustedVia: string[];
  /** Hub: krytyczne urządzenia Zigbee. */
  criticalVia: string[];
}

export interface DeviceResult {
  id: string;
  name: string;
  kind: KindId;
  role: Role;
  baseline: Baseline;
  internet: Internet;
  control: boolean;
  /** Krytyczność własna (bez dziedziczenia przez hub). */
  ownCritical: boolean;
  uses: Use[];
  hub?: string;
  assessment: Assessment;
  zone: ZoneId;
  rule: Rule;
  reason: string;
  segment: number;
  /** Urządzenia, z którymi może samo nawiązać połączenie – zasięg atakującego, który je przejmie. */
  reach: string[];
}

export interface Segment {
  index: number;
  vlan: number;
  name: string;
  zones: ZoneId[];
  isolation: boolean;
  devices: string[];
}

export type FlowStatus = "allowed" | "exception" | "blocked";

export interface Flow {
  type: "internet" | "control" | "local";
  from: string;
  to: string;
  what: string;
  port?: string;
  status: FlowStatus;
  reason: string;
}

/** Urządzenia IoT, które po przejęciu mogą nawiązać połączenie z innym urządzeniem krytycznym albo z siecią domowników. */
export interface Exposure {
  critical: string[];
  household: string[];
}

export interface Advice {
  text: string;
  devices: string[];
}

export interface Analysis {
  devices: DeviceResult[];
  byId: Map<string, DeviceResult>;
  segments: Segment[];
  flows: Flow[];
  exposure: Exposure;
}

export interface Plan extends Analysis {
  home: Home;
  router: Router;
  /** Ten sam dom bez podziału – punkt odniesienia. */
  flat: Analysis;
  advice: Advice[];
}
