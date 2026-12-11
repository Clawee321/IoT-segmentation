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
  lambda?: number | null;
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

export interface Exposure {
  cloud: Sourced;
  vpn: Sourced;
  none: Sourced;
  zigbee: Sourced;
}

export interface ModelCoefficients {
  risk_base: Sourced;
  risk_k_slope: Sourced;
  exposure: Exposure;
  impact_k_divisor: Sourced;
  impact_cap: Sourced;
  impact_core_bonus: Sourced;
  options: Record<string, boolean | number | string>;
}

/** GET /api/rubric */
export interface Rubric {
  criteria: Record<string, Criterion>;
  capabilities: Record<string, Capability>;
  s1_gate: Sourced;
  model: ModelCoefficients;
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

export interface Kpis {
  flat_risk: number;
  risk: number;
  exceptions: number;
  reduction_pct: number;
  blast_flat: number;
  blast: number;
  core_reach_flat: number;
  core_reach: number;
  iot_devices: number;
  J: number;
}

export interface Flow {
  type: string;
  label: string;
  port: string;
}

export interface FlatResult {
  I: number;
  r: number;
}

/** Urządzenie w wyniku. Dla zasobów Rdzenia (`core`) pola ryzyka (I, r, flat, exceptions) nie występują. */
export interface DeviceResult {
  id: string;
  archetype: string;
  room: string;
  zone: string;
  core: boolean;
  zigbee: boolean;
  Z: number;
  K: number;
  E: number;
  R: number;
  confidence: number;
  flows: Flow[];
  I?: number;
  r?: number;
  exceptions?: string[];
  flat?: FlatResult;
  sensitivity?: string | null;
}

export interface FlowException {
  device: string;
  flow: string;
  zone: string;
  direction: string;
  port: string;
}

export interface Verification {
  combinations: number;
  skipped: boolean;
  optimum_J: number | null;
  solution_J: number | null;
  differing: string[];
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
  points: number;
  weight: number;
  source: string;
  refs: string[];
  level_note?: string | null;
  attribute_note?: string | null;
}

export interface ZoneAlternative {
  zone: string;
  risk: number;
  exceptions: number;
  J: number;
  chosen: boolean;
}

/** Uzasadnienie zasobu Rdzenia. */
export interface CoreExplanation {
  label: string;
  archetype: string;
  room: string;
  zone: string;
  core: true;
  iot_with_core_reach: number;
}

/** Uzasadnienie urządzenia IoT. */
export interface DeviceExplanation {
  label: string;
  archetype: string;
  room: string;
  zone: string;
  core: false;
  zigbee: boolean;
  confidence_label: string;
  criteria: CriterionExplained[];
  Z: number;
  K: number;
  capabilities: string[];
  R: number;
  E: number;
  E_reason: string;
  I: number;
  reachable: string[];
  core_paths: Record<string, string>;
  r: number;
  flows: FlowExplained[];
  alternatives: ZoneAlternative[];
  s1_gate: number;
  s1_blocked_by: string[];
  sensitivity?: string | null;
  zone_inherited_from_hub: boolean;
}

export type Explanation = CoreExplanation | DeviceExplanation;

export interface AnalysisResult {
  scenario: string;
  method: string;
  combinations: number | null;
  heuristic_J?: number | null;
  assignment: Record<string, string>;
  kpis: Kpis;
  exceptions: FlowException[];
  devices: DeviceResult[];
  warnings: string[];
  explanations: Record<string, Explanation>;
  verification?: Verification;
}

// ---------------------------------------------------------------------------
// Wrażliwość – GET /api/parameters, POST /api/sweep, POST /api/sweep/summary
// ---------------------------------------------------------------------------

export interface Parameter {
  name: string;
  label: string;
  group: string;
  value: number;
  mode: string;
  lo: number | null;
  hi: number | null;
}

/** [urządzenie, strefa w punkcie bazowym, strefa w tym punkcie] */
export type Move = [string, string, string];

export interface SweepParam {
  name: string;
  label: string;
  base: number;
}

export interface SweepPoint {
  value: number;
  J: number;
  risk: number;
  exceptions: number;
  reduction_pct: number;
  method: string;
  moved: Move[];
}

export interface SweepThreshold {
  lo: number;
  hi: number;
  moved: Move[];
}

export interface SweepResult {
  param: SweepParam;
  stable_interval: [number, number] | null;
  points: SweepPoint[];
  thresholds: SweepThreshold[];
  monotonicity_violations: unknown[];
}

export interface SummaryRow {
  param: string;
  label: string;
  group: string;
  base: number;
  first_step: number | null;
  max_moved: number;
  dJ_pct: [number, number];
  violations: number;
}

export interface SummaryResult {
  rows: SummaryRow[];
}

// ---------------------------------------------------------------------------
// Błędy (422 / 404)
// ---------------------------------------------------------------------------

export interface ApiErrorBody {
  detail: string;
  errors?: string[];
}
