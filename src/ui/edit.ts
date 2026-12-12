import { NOTHING_KNOWN } from "../engine/index.ts";
import type { Device, KindId } from "../engine/index.ts";

/** Usuwa urządzenie razem z jego siecią Zigbee (gdy to hub) i połączeniami, które do niego prowadzą. */
export function removeDevice(devices: Device[], id: string): Device[] {
  const gone = new Set([id, ...devices.filter((d) => d.hub === id).map((d) => d.id)]);
  return devices
    .filter((d) => !gone.has(d.id))
    .map((d) => (d.uses?.some((u) => gone.has(u.to)) ? { ...d, uses: d.uses.filter((u) => !gone.has(u.to)) } : d));
}

export function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replaceAll("ł", "l")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "urzadzenie"
  );
}

/** Nowe urządzenie nie ma potwierdzonych wymagań, więc zaczyna w strefie Niezaufane. */
export function newDevice(devices: Device[], name: string, kind: KindId, hub?: string): Device {
  const base = slug(name);
  let id = base;
  for (let i = 2; devices.some((d) => d.id === id); i++) id = `${base}_${i}`;
  return { id, name, kind, baseline: { ...NOTHING_KNOWN }, ...(hub ? { hub } : {}) };
}

export function download(fileName: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
  a.click();
  URL.revokeObjectURL(url);
}
