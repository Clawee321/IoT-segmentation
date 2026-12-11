// Typy odpowiedzi API (app/service.py: view_payload, scenario_to_raw, archetype_to_dict, rubric_to_dict).
// Frontend tylko wyświetla te dane – nie liczy modelu.

export type Remote = "relay" | "vpn" | "none";
export type FlowType = "cloud" | "upd" | "cli" | "nas" | "radio";
export type FlowStatus = "dozwolony" | "warunkowy" | "wyjątek" | "odrzucony" | "radio";

/** Konfiguracja domu w formacie pliku scenariusza (scenarios/*.yaml). */
export interface ScenarioDevice {
  id: string;
  archetype: string;
  room: string;
  remote?: Remote;
  local?: boolean;
  nas?: boolean;
  overrides?: Record<string, string>;
}

export interface ScenarioRaw {
  name: string;
  settings: { iot_networks: number };
  rooms: Record<string, string>;
  devices: ScenarioDevice[];
}

export interface ScenarioInfo {
  id: string;
  name: string;
  devices: number;
  iot_devices: number;
  rooms: number;
  settings: { iot_networks: number };
}

export interface DeviceFlow {
  type: FlowType;
  label: string;
  port: string;
  data: string[];
  status: FlowStatus;
  rule: string;
  reason: string;
}

export interface DeviceRow {
  id: string;
  label: string;
  archetype: string;
  archetype_label: string;
  room: string;
  room_label: string;
  zone: string;
  rule: string;
  reason: string;
  core: boolean;
  zigbee: boolean;
  Z: number | null;
  Z_used: number | null;
  weakest: string | null;
  K: number;
  weak: boolean;
  valuable: boolean;
  near_gate: boolean;
  intended: string | null;
  blocked: string[];
  profile: string;
  flows: DeviceFlow[];
  exceptions: string[];
  rejected: string[];
}

export interface FlowEntry {
  device: string;
  flow: string;
  type: FlowType;
  zone: string;
  direction: string;
  port: string;
  rule: string;
  reason: string;
}

export interface DataOut {
  device: string;
  zone: string;
  flow: string;
  data: string[];
  enc: string | null;
  weak_channel: boolean;
}

export interface Paths {
  pairs: [string, string][];
  core_reach: string[];
}

export interface Summary {
  iot_devices: number;
  weak_devices: number;
  valuable_targets: number;
  blocked_devices: number;
  exceptions: number;
  rejected: number;
  conditional: number;
  sensitive_out: number;
  sensitive_weak_channel: number;
  pairs_flat: number;
  pairs: number;
  core_reach_flat: number;
  core_reach: number;
}

export interface DataItem {
  key: string;
  label: string;
  sensitive: boolean;
}

export interface CriterionRow {
  criterion: string;
  value: string;
  effective: string;
  provenance: "declared" | "tested" | "assumed" | "unknown";
  provenance_label: string;
  points: number;
  weight: number;
  source: string;
  refs: string[];
  level_note: string | null;
  violates: string | null;
  attribute_note: string | null;
}

interface ExplanationBase {
  device: string;
  label: string;
  archetype: string;
  room: string;
  zone: string;
  zone_label: string;
  rule: string;
  rule_label: string;
  reason: string;
}

export interface CoreExplanation extends ExplanationBase {
  core: true;
  weak_with_core_reach: string[];
  rejected_to_core: string[];
}

export interface IotExplanation extends ExplanationBase {
  core: false;
  zigbee: boolean;
  profile: { internet: boolean; from_core: boolean; to_core: boolean; code: string };
  criteria: CriterionRow[];
  Z: number;
  Z_used: number | null;
  weakest: string | null;
  K: number;
  capabilities: string[];
  weak: boolean;
  valuable: boolean;
  s1_gate: number;
  near_gate: boolean;
  fallback: boolean;
  intended: string | null;
  blocked: string[];
  blocked_rule: string[];
  flows: (Omit<DeviceFlow, "data"> & { rule_label: string; data: DataItem[] })[];
  sensitive_out: { data: DataItem[]; enc: string | null; weak_channel: boolean } | null;
  attackers: string[];
  attackers_flat: number;
  targets: string[];
  core_reach: boolean;
  core_reach_flat: boolean;
}

export type Explanation = CoreExplanation | IotExplanation;

export interface ZoneInfo {
  code: string;
  label: string;
  iot: boolean;
  vlan: number | null;
  description: string | null;
  allows: Partial<Record<"cloud" | "upd" | "cli", boolean>>;
  members: string[];
}

export interface Palette {
  zones: Record<string, { color: string; tint: string }>;
  fallback: { color: string; tint: string };
  flows: Record<FlowStatus, { color: string; style: "solid" | "dashed" | "bold" | "dotted"; width: number; label: string }>;
  attack: string;
  flow_types: Record<"cloud" | "upd" | "cli" | "nas", string>;
}

/** POST /api/view – wynik silnika (engine.to_dict) z uzasadnieniami i opisami do wyświetlenia. */
export interface View {
  scenario: string;
  settings: { iot_networks: number };
  zones: string[];
  summary: Summary;
  devices: DeviceRow[];
  exceptions: FlowEntry[];
  rejected: FlowEntry[];
  data_out: DataOut[];
  paths: { flat: Paths; segmented: Paths };
  recommendations: string[];
  warnings: string[];
  explanations: Record<string, Explanation>;
  scenario_raw: ScenarioRaw;
  zone_order: string[];
  zone_info: Record<string, ZoneInfo>;
  rooms: Record<string, string>;
  /** id NAS w Rdzeniu (cel ścieżek ataku „do Rdzenia”), null – brak NAS */
  nas: string | null;
  headline: string;
  thresholds: { s1_gate: number; target_threshold: number; text: string };
  rules: Record<string, string>;
  flow_rules: Record<string, string>;
  data_categories: Record<string, { label: string; sensitive: boolean }>;
  palette: Palette;
}

export interface DiagramOptions {
  flow_types: ("cloud" | "upd" | "cli" | "nas")[];
  attacks: boolean;
  flat: boolean;
  focus: string | null;
  details: boolean;
}

export interface DiagramResult {
  dot: string;
  flows: Partial<Record<FlowStatus, number>>;
  attacks: number;
}

export interface Archetype {
  key: string;
  name: string;
  connectivity: string;
  cloud: string;
  capabilities: string[];
  core: boolean;
  hub: boolean;
  local_control: boolean;
  nas_capable: boolean;
}

export interface Rubric {
  criteria: Record<string, { label: string; levels: Record<string, { label: string; points: number }> }>;
  capabilities: Record<string, { label: string; points: number }>;
}
