import { describe, expect, it } from "vitest";
import { fromDraft, overridesText, parseOverrides, sameRaw, toDraft } from "./config";
import { f2, num, plural, zoneText } from "./format";
import type { ScenarioRaw } from "../types";

const RAW: ScenarioRaw = {
  name: "Dom",
  settings: { iot_networks: 3 },
  rooms: { sal: "Salon", gab: "Gabinet" },
  devices: [
    { id: "nas", archetype: "nas", room: "gab", remote: "relay" },
    { id: "kamera", archetype: "local_cam", room: "sal", remote: "vpn", local: true, nas: true, overrides: { upd: "auto", enc: "tls" } },
  ],
};

describe("edytor konfiguracji", () => {
  it("wiersze edytora ↔ scenariusz bez zmian", () => {
    const { raw, errors } = fromDraft(toDraft(RAW), RAW);
    expect(errors).toEqual([]);
    expect(raw).toEqual(RAW);
    expect(sameRaw(raw, RAW)).toBe(true);
  });

  it("pomija puste wiersze i zgłasza błędne nadpisania", () => {
    const d = toDraft(RAW);
    d.rooms.push({ key: -1, id: " ", name: "" });
    d.devices.push({ key: -2, id: "", archetype: "", room: "", remote: "relay", local: false, nas: false, overrides: "" });
    d.devices[1].overrides = "upd=auto, zle";
    const { raw, errors } = fromDraft(d, RAW);
    expect(Object.keys(raw.rooms)).toEqual(["sal", "gab"]);
    expect(raw.devices).toHaveLength(2);
    expect(raw.devices[1].overrides).toEqual({ upd: "auto" });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("zle");
  });

  it("nadpisania – tekst w obie strony", () => {
    const errors: string[] = [];
    expect(parseOverrides(overridesText({ upd: "auto", enc: "tls" }), "x", errors)).toEqual({ upd: "auto", enc: "tls" });
    expect(errors).toEqual([]);
  });

  it("porównanie ignoruje kolejność kluczy", () => {
    expect(sameRaw({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 })).toBe(true);
    expect(sameRaw({ a: 1 }, { a: 2 })).toBe(false);
  });
});

describe("formatowanie", () => {
  it("liczby po polsku", () => {
    expect(f2(9)).toBe("9,00");
    expect(num(6)).toBe("6");
    expect(num(0.5)).toBe("0,5");
  });
  it("odmiana", () => {
    expect(plural(1, "a", "b", "c")).toBe("a");
    expect(plural(3, "a", "b", "c")).toBe("b");
    expect(plural(12, "a", "b", "c")).toBe("c");
    expect(plural(22, "a", "b", "c")).toBe("b");
  });
  it("strefa: kod i nazwa", () => {
    expect(zoneText("S1", "S1 · zaufane")).toBe("S1 · zaufane");
    expect(zoneText("C", "Rdzeń")).toBe("C · Rdzeń");
  });
});
