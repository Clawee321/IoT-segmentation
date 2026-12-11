/* Typy odpowiedzi i żądań API (docs/api.md).
 *
 * To jest kontrakt frontendu z API: `tests/test_frontend.py` sprawdza, że każde pole wymagane (bez `?`)
 * każdego interfejsu poniżej występuje w prawdziwej odpowiedzi API. Zmiana struktury odpowiedzi API
 * wymaga zmiany tego pliku (i odwrotnie). Interfejsy nie mogą zawierać zagnieżdżonych typów obiektowych
 * zapisanych w miejscu (`{ ... }`) – tylko nazwy innych interfejsów, typy proste i `Record<...>`.
 */

// ---------------------------------------------------------------------------
// Scenariusz (konfiguracja domu) – format pliku scenarios/*.yaml i żądania /api/analyze
// ---------------------------------------------------------------------------

export type Remote = 'relay' | 'vpn' | 'none';

export interface DeviceConfig {
  id: string;
  archetype: string;
  room: string;
  remote?: Remote;
  local?: boolean;
  nas?: boolean;
  overrides?: Record<string, string>;
}

export interface ScenarioSettings {
  iot_networks?: number | null;
}

export interface ScenarioConfig {
  name?: string;
  settings?: ScenarioSettings;
  rooms: Record<string, string>;
  devices: DeviceConfig[];
}

/** GET /api/scenarios/{id} */
export interface ScenarioDefinition extends ScenarioConfig {
  warnings: string[];
}

/** GET /api/scenarios */
export interface ScenarioInfo {
  id: string;
  name: string;
  devices: number;
  iot_devices: number;
  rooms: number;
  settings: ScenarioSettings;
}

// ---------------------------------------------------------------------------
// Rubryka i archetypy
// ---------------------------------------------------------------------------

export interface Sourced {
  value: number;
  source: string;
  assumption: boolean;
}

export interface RubricLevel {
  label: string;
  points: number;
  source: string;
  note?: string | null;
  /** niespełnione provision obowiązkowe (M) EN 303 645 – poziom blokuje (reguła R3) */
  violates: string | null;
}

export interface Criterion {
  label: string;
  source: string;
  refs: string[];
  weight: Sourced;
  worst: string;
  levels: Record<string, RubricLevel>;
}

export interface Capability {
  label: string;
  points: number;
  source: string;
  /** kategoria danych wytwarzanych przez funkcję (klucz `data_categories`) */
  data: string | null;
}

export interface DataCategory {
  label: string;
  /** dane wrażliwe (osobowe) – raport pokazuje, czy opuszczają dom */
  sensitive: boolean;
  source: string;
}

export interface ZonePolicy {
  cloud: boolean;
  upd: boolean;
  cli: boolean;
}

export interface Zone {
  label: string;
  vlan: number;
  iot: boolean;
  description: string;
  allows: ZonePolicy;
}

/** GET /api/rubric */
export interface Rubric {
  criteria: Record<string, Criterion>;
  capabilities: Record<string, Capability>;
  s1_gate: Sourced;
  target_threshold: Sourced;
  near_gate_margin: Sourced;
  data_categories: Record<string, DataCategory>;
  /** Reguły przydziału R0–R7: kod → opis */
  rules: Record<string, string>;
  /** Reguły przepływów F1–F7: kod → opis */
  flow_rules: Record<string, string>;
  zones: Record<string, Zone>;
  zone_policy_source: string;
  zone_policy_refs: string[];
  networks: Record<string, string[]>;
  warnings: string[];
}

export type Provenance = 'declared' | 'tested' | 'assumed' | 'unknown';

export interface ArchetypeAttribute {
  value: string;
  provenance: Provenance;
  note?: string | null;
}

/** GET /api/archetypes (wartości słownika) */
export interface Archetype {
  key: string;
  name: string;
  connectivity: string;
  cloud: string | null;
  capabilities: string[];
  core: boolean;
  hub: boolean;
  local_control: boolean;
  nas_capable: boolean;
  core_client: boolean;
  core_client_label?: string | null;
  attributes: Record<string, ArchetypeAttribute>;
}

// ---------------------------------------------------------------------------
// Wynik analizy – POST /api/analyze (format=json, explain=true)
// ---------------------------------------------------------------------------

export type Rule = 'R0' | 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7';
export type FlowRule = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7';
export type FlowStatus = 'dozwolony' | 'warunkowy' | 'wyjątek' | 'odrzucony' | 'radio';

export interface Summary {
  iot_devices: number;
  weak_devices: number;
  valuable_targets: number;
  /** urządzenia z niespełnionym wymaganiem obowiązkowym EN 303 645 (reguła R3) */
  blocked_devices: number;
  exceptions: number;
  /** przepływy odrzucone (F4) – utrata funkcji */
  rejected: number;
  /** przepływy warunkowe (F5): dane wrażliwe do chmury przez słabo szyfrowany kanał */
  conditional: number;
  /** urządzenia wysyłające dane wrażliwe do chmury producenta */
  sensitive_out: number;
  sensitive_weak_channel: number;
  pairs_flat: number;
  pairs: number;
  core_reach_flat: number;
  core_reach: number;
}

export interface Flow {
  type: string;
  label: string;
  port: string;
  /** klucze kategorii danych */
  data: string[];
  status: FlowStatus;
  rule: FlowRule;
  reason: string;
}

export interface DeviceResult {
  id: string;
  archetype: string;
  room: string;
  zone: string;
  rule: Rule;
  reason: string;
  core: boolean;
  zigbee: boolean;
  /** null dla zasobów Rdzenia (nieoceniane) */
  Z: number | null;
  K: number;
  weak: boolean;
  valuable: boolean;
  near_gate: boolean;
  /** R7: strefa wskazana przez R5/R6, niedostępna przy danej liczbie sieci */
  intended: string | null;
  /** niespełnione wymagania obowiązkowe (opis z numerem provision) */
  blocked: string[];
  /** profil przepływów: I – chmura, L – z Rdzenia, N – do NAS („–” gdy brak) */
  profile: string;
  flows: Flow[];
  exceptions: string[];
  rejected: string[];
}

export interface FlowException {
  device: string;
  flow: string;
  type: string;
  zone: string;
  direction: string;
  port: string;
  rule: FlowRule;
  reason: string;
}

/** Dane wrażliwe wysyłane do chmury producenta. */
export interface DataOut {
  device: string;
  zone: string;
  flow: string;
  data: string[];
  /** efektywny poziom szyfrowania (null – brak kryterium w rubryce) */
  enc: string | null;
  weak_channel: boolean;
}

/** Ścieżki ataku: pary [słabe urządzenie, cenny cel] i słabe urządzenia z drogą do Rdzenia. */
export interface AttackPaths {
  pairs: [string, string][];
  core_reach: string[];
}

export interface PathsComparison {
  flat: AttackPaths;
  segmented: AttackPaths;
}

export interface DataExplained {
  key: string;
  label: string;
  sensitive: boolean;
}

export interface FlowExplained {
  type: string;
  label: string;
  port: string;
  status: FlowStatus;
  rule: FlowRule;
  rule_label: string;
  reason: string;
  data: DataExplained[];
}

export interface FlowProfile {
  internet: boolean;
  from_core: boolean;
  to_core: boolean;
  code: string;
}

export interface SensitiveOut {
  data: DataExplained[];
  enc: string | null;
  weak_channel: boolean;
}

export interface CriterionExplained {
  criterion: string;
  value: string;
  effective: string;
  provenance: Provenance;
  provenance_label: string;
  points: number;
  weight: number;
  source: string;
  refs: string[];
  level_note?: string | null;
  attribute_note?: string | null;
  /** provision obowiązkowe niespełnione przez poziom efektywny (blokada, R3) */
  violates: string | null;
}

export interface ExplanationBase {
  device: string;
  label: string;
  archetype: string;
  room: string;
  zone: string;
  zone_label: string;
  rule: Rule;
  rule_label: string;
  reason: string;
}

export interface CoreExplanation extends ExplanationBase {
  core: true;
  weak_with_core_reach: string[];
  /** urządzenia, którym odrzucono przepływ do NAS (F4) */
  rejected_to_core: string[];
}

export interface DeviceExplanation extends ExplanationBase {
  core: false;
  zigbee: boolean;
  profile: FlowProfile;
  criteria: CriterionExplained[];
  Z: number;
  /** Z, które zdecydowało o strefie (hub: najsłabsze ogniwo); null, gdy nie decydowało Z */
  Z_used: number | null;
  weakest: string | null;
  K: number;
  capabilities: string[];
  weak: boolean;
  valuable: boolean;
  s1_gate: number;
  near_gate: boolean;
  fallback: boolean;
  /** R7: strefa wskazana przez R5/R6 */
  intended: string | null;
  /** własne niespełnione wymagania obowiązkowe */
  blocked: string[];
  /** wymagania, które zdecydowały o R3 (dla huba także z jego sieci Zigbee) */
  blocked_rule: string[];
  flows: FlowExplained[];
  /** dane wrażliwe wysyłane do chmury (null – brak) */
  sensitive_out: SensitiveOut | null;
  /** słabe urządzenia, które osiągają to urządzenie po segmentacji */
  attackers: string[];
  attackers_flat: number;
  /** cenne cele osiągalne z tego urządzenia (gdy jest słabe) */
  targets: string[];
  core_reach: boolean;
  core_reach_flat: boolean;
}

export type Explanation = CoreExplanation | DeviceExplanation;

export interface AnalysisResult {
  scenario: string;
  settings: ScenarioSettings;
  zones: string[];
  summary: Summary;
  devices: DeviceResult[];
  exceptions: FlowException[];
  rejected: FlowException[];
  data_out: DataOut[];
  paths: PathsComparison;
  recommendations: string[];
  warnings: string[];
  explanations: Record<string, Explanation>;
}

// ---------------------------------------------------------------------------
// Błędy (422 / 404)
// ---------------------------------------------------------------------------

export interface ApiErrorBody {
  detail: string;
  errors?: string[];
}
