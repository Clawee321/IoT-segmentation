import { useEffect, useMemo, useRef, useState } from "react";
import { dump, load } from "js-yaml";
import { api, ApiError } from "../api";
import { useApp } from "../state";
import type { Remote } from "../types";
import { fromDraft, newKey, sameRaw, toDraft, type Draft, type DeviceEditRow } from "../lib/config";
import { download } from "../lib/download";
import { Callout, Card, ErrorList, ZoneBadge } from "../components/ui";

const REMOTE: { value: Remote; label: string }[] = [
  { value: "relay", label: "chmura producenta" },
  { value: "vpn", label: "VPN domowy" },
  { value: "none", label: "brak" },
];

export function Config() {
  const { view, raw, apply, archetypes, rubric, scenarioId, busy } = useApp();
  const [draft, setDraft] = useState<Draft>(() => toDraft(raw));
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // Nowa konfiguracja z zewnątrz (zmiana scenariusza, liczby sieci, wczytany plik) → nowy szkic.
  useEffect(() => { setDraft(toDraft(raw)); }, [raw]);

  const parsed = useMemo(() => fromDraft(draft, raw), [draft, raw]);
  const dirty = !sameRaw(parsed.raw, raw);
  const archList = useMemo(() => Object.values(archetypes).sort((a, b) => a.name.localeCompare(b.name, "pl")), [archetypes]);
  const zoneOf = (id: string) => view.devices.find((d) => d.id === id)?.zone;

  const setDev = (key: number, patch: Partial<DeviceEditRow>) =>
    setDraft((d) => ({ ...d, devices: d.devices.map((x) => x.key === key ? { ...x, ...patch } : x) }));

  const submit = async () => {
    setNotice(null);
    if (parsed.errors.length) return setErrors(parsed.errors);
    const ok = await apply(parsed.raw);
    if (ok) { setErrors([]); setNotice("Przeliczono – wyniki we wszystkich zakładkach są aktualne."); }
  };

  // Błędy walidacji z silnika (apply) – pokazywane w nagłówku aplikacji; tu tylko błędy formatu i pliku.
  const onFile = async (f: File) => {
    setNotice(null);
    try {
      const data = load(await f.text());
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new ApiError("Plik musi zawierać słownik scenariusza (name, rooms, devices).");
      }
      const { rubric: _r, archetypes: _a, ...scn } = data as Record<string, unknown>;
      const normalized = await api.normalize(scn);
      if (await apply(normalized)) { setErrors([]); setNotice(`Wczytano „${f.name}”.`); }
    } catch (e) {
      setErrors(e instanceof ApiError && e.errors.length ? e.errors : [`Nie można wczytać pliku: ${e instanceof Error ? e.message : String(e)}`]);
    } finally {
      if (file.current) file.current.value = "";
    }
  };

  const roomIds = draft.rooms.map((r) => r.id.trim()).filter(Boolean);

  return (
    <div className="stack">
      <p className="caption">
        Edytuj konfigurację domu i kliknij „Przelicz”. Silnik sprawdza konfigurację przed analizą – błędne dane nie
        zastępują ostatniego poprawnego wyniku.
      </p>
      <div className="config-bar">
        <label className="field grow">
          <span className="field-label">Nazwa domu</span>
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <div className="config-actions">
          {dirty && <span className="dirty">● niezapisane zmiany</span>}
          <button type="button" className="btn btn-ghost" disabled={!dirty} onClick={() => { setDraft(toDraft(raw)); setErrors([]); }}>Cofnij zmiany</button>
          <button type="button" className="btn btn-primary" disabled={!dirty || busy} onClick={submit}>Przelicz</button>
        </div>
      </div>
      {errors.length > 0 && <ErrorList title="Konfiguracja nie przeszła walidacji:" errors={errors} />}
      {notice && <Callout kind="ok">{notice}</Callout>}

      <div className="config-grid">
        <Card title={`Pomieszczenia (${draft.rooms.length})`}>
          <table className="edit">
            <thead><tr><th>id</th><th>nazwa</th><th aria-label="usuń" /></tr></thead>
            <tbody>
              {draft.rooms.map((r) => (
                <tr key={r.key}>
                  <td><input value={r.id} aria-label="id pomieszczenia" onChange={(e) => setDraft({ ...draft, rooms: draft.rooms.map((x) => x.key === r.key ? { ...x, id: e.target.value } : x) })} /></td>
                  <td><input value={r.name} aria-label="nazwa pomieszczenia" onChange={(e) => setDraft({ ...draft, rooms: draft.rooms.map((x) => x.key === r.key ? { ...x, name: e.target.value } : x) })} /></td>
                  <td><button type="button" className="icon-btn" title="Usuń pomieszczenie" onClick={() => setDraft({ ...draft, rooms: draft.rooms.filter((x) => x.key !== r.key) })}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn btn-ghost add" onClick={() => setDraft({ ...draft, rooms: [...draft.rooms, { key: newKey(), id: "", name: "" }] })}>+ Dodaj pomieszczenie</button>
        </Card>

        <Card title={`Urządzenia (${draft.devices.length})`}>
          <div className="table-wrap">
            <table className="edit">
              <thead>
                <tr>
                  <th>id</th><th>archetyp</th><th>pomieszczenie</th><th>dostęp zdalny</th>
                  <th title="sterowanie/podgląd lokalny z Rdzenia (archetypy ze sterowaniem lokalnym)">lokalnie</th>
                  <th title="zapis/odtwarzanie z NAS (archetypy obsługujące NAS)">NAS</th>
                  <th title="Stan egzemplarza sprawdzony pomiarem (proweniencja tested), np. „upd=auto, enc=tls”">nadpisania (tested)</th>
                  <th title="strefa z ostatniego poprawnego wyniku">strefa</th><th aria-label="usuń" />
                </tr>
              </thead>
              <tbody>
                {draft.devices.map((d) => {
                  const a = archetypes[d.archetype];
                  const zone = zoneOf(d.id.trim());
                  return (
                    <tr key={d.key}>
                      <td><input value={d.id} aria-label="id urządzenia" onChange={(e) => setDev(d.key, { id: e.target.value })} /></td>
                      <td>
                        <select value={d.archetype} aria-label="archetyp" onChange={(e) => {
                          const na = archetypes[e.target.value];
                          setDev(d.key, { archetype: e.target.value, local: d.local && !!na?.local_control, nas: d.nas && !!na?.nas_capable });
                        }}>
                          {!a && <option value={d.archetype}>{d.archetype || "— wybierz —"}</option>}
                          {archList.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
                        </select>
                      </td>
                      <td>
                        <select value={d.room} aria-label="pomieszczenie" onChange={(e) => setDev(d.key, { room: e.target.value })}>
                          {!roomIds.includes(d.room) && <option value={d.room}>{d.room || "— wybierz —"}</option>}
                          {draft.rooms.filter((r) => r.id.trim()).map((r) => <option key={r.key} value={r.id.trim()}>{r.name || r.id}</option>)}
                        </select>
                      </td>
                      <td>
                        <select value={d.remote} aria-label="dostęp zdalny" onChange={(e) => setDev(d.key, { remote: e.target.value as Remote })}>
                          {REMOTE.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                      </td>
                      <td className="center">
                        <input type="checkbox" checked={d.local} aria-label="sterowanie lokalne" disabled={!a?.local_control && !d.local}
                          title={a?.local_control ? "" : "archetyp bez sterowania lokalnego"} onChange={(e) => setDev(d.key, { local: e.target.checked })} />
                      </td>
                      <td className="center">
                        <input type="checkbox" checked={d.nas} aria-label="NAS" disabled={!a?.nas_capable && !d.nas}
                          title={a?.nas_capable ? "" : "archetyp bez zapisu na NAS"} onChange={(e) => setDev(d.key, { nas: e.target.checked })} />
                      </td>
                      <td><input value={d.overrides} placeholder="np. upd=auto" aria-label="nadpisania" onChange={(e) => setDev(d.key, { overrides: e.target.value })} /></td>
                      <td>{zone ? <ZoneBadge code={zone} short /> : <span className="muted">—</span>}</td>
                      <td><button type="button" className="icon-btn" title="Usuń urządzenie" onClick={() => setDraft({ ...draft, devices: draft.devices.filter((x) => x.key !== d.key) })}>✕</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-ghost add" onClick={() => setDraft({
            ...draft,
            devices: [...draft.devices, { key: newKey(), id: "", archetype: archList[0]?.key ?? "", room: roomIds[0] ?? "", remote: "relay", local: false, nas: false, overrides: "" }],
          })}>+ Dodaj urządzenie</button>
        </Card>
      </div>

      {rubric && (
        <details className="card details">
          <summary>Kryteria i poziomy do nadpisań (kryterium=poziom)</summary>
          <dl className="rules">
            {Object.entries(rubric.criteria).map(([k, c]) => (
              <div key={k}><dt><code>{k}</code></dt><dd>{c.label}: {Object.entries(c.levels).map(([lk, lv]) => <span key={lk} className="data-tag" title={lv.label}><code>{lk}</code> {lv.label}</span>)}</dd></div>
            ))}
          </dl>
        </details>
      )}
      <details className="card details">
        <summary>Archetypy urządzeń ({archList.length})</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>klucz</th><th>nazwa</th><th>łączność</th><th>chmura</th><th>funkcje</th><th>lokalnie</th><th>NAS</th></tr></thead>
            <tbody>
              {archList.map((a) => (
                <tr key={a.key}>
                  <td><code>{a.key}</code></td><td>{a.name}</td><td>{a.connectivity}</td><td>{a.cloud}</td>
                  <td className="small">{a.capabilities.map((c) => rubric?.capabilities[c]?.label ?? c).join(", ")}</td>
                  <td className="center">{a.local_control ? "✓" : ""}</td><td className="center">{a.nas_capable ? "✓" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <Card title="Plik scenariusza">
        <div className="row-actions">
          <button type="button" className="btn" title="Działa też w CLI: python -m engine plik.yaml"
            onClick={() => download(`${scenarioId}_edycja.yaml`, dump(raw, { sortKeys: false, lineWidth: 120 }), "application/x-yaml")}>
            Pobierz scenariusz (YAML)
          </button>
          <button type="button" className="btn" onClick={() => file.current?.click()}>Wczytaj scenariusz (YAML lub JSON)…</button>
          <input ref={file} type="file" accept=".yaml,.yml,.json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </div>
        <p className="caption">Pobierany jest ostatni przeliczony scenariusz. Wczytany plik może używać <code>extends</code> (scenariusz wbudowany) – zostanie rozwinięty.</p>
      </Card>
    </div>
  );
}
