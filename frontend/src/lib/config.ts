// Edycja konfiguracji: wiersze edytora ↔ scenariusz (format pliku YAML). Walidację merytoryczną robi silnik (API).
import type { Remote, ScenarioRaw } from "../types";

export interface RoomRow { key: number; id: string; name: string }
export interface DeviceEditRow {
  key: number;
  id: string;
  archetype: string;
  room: string;
  remote: Remote;
  local: boolean;
  nas: boolean;
  overrides: string;
}
export interface Draft { name: string; rooms: RoomRow[]; devices: DeviceEditRow[] }

let nextKey = 1;
export const newKey = () => nextKey++;

/** Nadpisania egzemplarza w jednym polu: „upd=auto, enc=tls”. */
export const overridesText = (o?: Record<string, string>): string =>
  Object.entries(o ?? {}).map(([k, v]) => `${k}=${v}`).join(", ");

export function parseOverrides(text: string, where: string, errors: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of text.split(",").map((x) => x.trim()).filter(Boolean)) {
    const i = part.indexOf("=");
    const k = i < 0 ? "" : part.slice(0, i).trim();
    const v = i < 0 ? "" : part.slice(i + 1).trim();
    if (!k || !v) {
      errors.push(`${where}: nadpisania w formacie „kryterium=wartość, …”, otrzymano „${part}”`);
      continue;
    }
    out[k] = v;
  }
  return out;
}

export function toDraft(raw: ScenarioRaw): Draft {
  return {
    name: raw.name,
    rooms: Object.entries(raw.rooms).map(([id, name]) => ({ key: newKey(), id, name })),
    devices: raw.devices.map((d) => ({
      key: newKey(),
      id: d.id,
      archetype: d.archetype,
      room: d.room,
      remote: d.remote ?? "relay",
      local: !!d.local,
      nas: !!d.nas,
      overrides: overridesText(d.overrides),
    })),
  };
}

/** Scenariusz z edytora; puste wiersze (bez id) są pomijane. Zwraca też błędy formatu nadpisań. */
export function fromDraft(draft: Draft, base: ScenarioRaw): { raw: ScenarioRaw; errors: string[] } {
  const errors: string[] = [];
  const rooms: Record<string, string> = {};
  for (const r of draft.rooms) {
    const id = r.id.trim();
    if (id) rooms[id] = r.name.trim() || id;
  }
  const devices = [];
  for (const d of draft.devices) {
    const id = d.id.trim();
    if (!id) continue;
    const item: ScenarioRaw["devices"][number] = {
      id, archetype: d.archetype.trim(), room: d.room.trim(), remote: d.remote || "relay",
    };
    if (d.local) item.local = true;
    if (d.nas) item.nas = true;
    const ov = parseOverrides(d.overrides, `urządzenie „${id}”`, errors);
    if (Object.keys(ov).length) item.overrides = ov;
    devices.push(item);
  }
  return {
    raw: { name: draft.name.trim() || base.name, settings: { ...base.settings }, rooms, devices },
    errors,
  };
}

/** Porównanie konfiguracji (kolejność kluczy bez znaczenia). */
export function sameRaw(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(",")}]`;
  if (x && typeof x === "object") {
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(x);
}
