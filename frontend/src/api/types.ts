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
  /** Reguły przydziału R0–R4: kod → opis */
  rules: Record<string, string>;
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

export type Rule = 'R0' | 'R1' | 'R2' | 'R3' | 'R4';

export interface Summary {
  iot_devices: number;
  weak_devices: number;
  valuable_targets: number;
  exceptions: number;
  pairs_flat: number;
  pairs: number;
  core_reach_flat: number;
  core_reach: number;
}

export interface Flow {
  type: string;
  label: string;
  port: string;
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
  flows: Flow[];
  exceptions: string[];
}

export interface FlowException {
  device: string;
  flow: string;
  type: string;
  zone: string;
  direction: string;
  port: string;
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

export type FlowStatus = 'dozwolony' | 'wyjątek' | 'radio';

export interface FlowExplained {
  type: string;
  label: string;
  port: string;
  status: FlowStatus;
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
}

export interface DeviceExplanation extends ExplanationBase {
  core: false;
  zigbee: boolean;
  /** null dla urządzeń Zigbee */
  needs_cloud: boolean | null;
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
  flows: FlowExplained[];
  /** słabe urządzenia, które osiągają to urządzenie po segmentacji */
  attackers: string[];
  attackers_flat: number;
  /** cenne cele osiągalne z tego urządzenia (gdy jest słabe) */
  targets: string[];
  core_reach: boolean;
}

export type Explanation = CoreExplanation | DeviceExplanation;

export interface AnalysisResult {
  scenario: string;
  settings: ScenarioSettings;
  zones: string[];
  summary: Summary;
  devices: DeviceResult[];
  exceptions: FlowException[];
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
