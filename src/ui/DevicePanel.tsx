import { HOUSEHOLD, KINDS, REQUIREMENTS, devicesN } from "../engine/index.ts";
import type { Answer, Device, Internet, Plan } from "../engine/index.ts";
import { Choice, DeviceTile, Status, Zone, endpointName } from "./common.tsx";
import { IconTrash, IconX } from "./icons.tsx";

interface Props {
  plan: Plan;
  id: string;
  onChange: (patch: Partial<Device>) => void;
  onRemove: () => void;
  onSelect: (id: string | null) => void;
}

const ANSWERS = [[true, "tak"], [false, "nie"], [null, "?"]] as const satisfies readonly (readonly [Answer, string])[];
const INTERNET = [["none", "brak"], ["vendor", "producent"], ["open", "dowolny"]] as const satisfies readonly (readonly [Internet, string])[];

function names(plan: Plan, ids: string[], limit = 6): string {
  const all = ids.map((id) => endpointName(plan, id));
  return all.length <= limit ? all.join(", ") : `${all.slice(0, limit).join(", ")} i ${all.length - limit} innych`;
}

export function DevicePanel({ plan, id, onChange, onRemove, onSelect }: Props) {
  const d = plan.byId.get(id)!;
  const kind = KINDS[d.kind];
  const assessed = d.role !== "household";
  const flows = plan.flows.filter((f) => f.from === id || f.to === id);
  const network = plan.devices.filter((r) => r.hub === id);
  const flatReach = plan.flat.byId.get(id)!.reach;

  return (
    <div className="panel">
      <header className="panel-head">
        <DeviceTile kind={d.kind} zone={d.zone} size="lg" />
        <div className="panel-title">
          <p className="eyebrow">{kind.label}</p>
          <h2>{d.name}</h2>
        </div>
        <button type="button" className="icon-btn" aria-label="Zamknij" title="Zamknij" onClick={() => onSelect(null)}>
          <IconX />
        </button>
      </header>
      <p className="verdict">
        <Zone id={d.zone} /> <span className="rule">reguła {d.rule}</span>
      </p>
      <p className="reason">{d.reason}</p>

      {assessed && (
        <>
          <h3>Minimum bezpieczeństwa</h3>
          <dl className="answers">
            {REQUIREMENTS.map((r) => (
              <div key={r.id}>
                <dt>
                  {r.label}
                  <small>{r.source}</small>
                </dt>
                <dd>
                  <Choice
                    label={r.label}
                    value={d.baseline[r.id]}
                    options={ANSWERS}
                    onChange={(v) => onChange({ baseline: { ...d.baseline, [r.id]: v } })}
                  />
                </dd>
              </div>
            ))}
          </dl>

          <h3>Funkcja i potrzeby</h3>
          <dl className="answers">
            <div>
              <dt>
                Urządzenie krytyczne
                <small>{kind.impact ? "wg typu: tak (CRA, zał. III)" : "wg typu: nie"}</small>
              </dt>
              <dd>
                <Choice label="Urządzenie krytyczne" value={d.ownCritical} options={[[true, "tak"], [false, "nie"]]} onChange={(v) => onChange({ critical: v })} />
              </dd>
            </div>
            {d.role !== "radio" && (
              <>
                <div>
                  <dt>Internet</dt>
                  <dd>
                    <Choice label="Internet" value={d.internet} options={INTERNET} onChange={(v) => onChange({ internet: v })} />
                  </dd>
                </div>
                <div>
                  <dt>
                    Sterowanie z sieci domowników
                    <small>aplikacja w sieci lokalnej, przesyłanie obrazu</small>
                  </dt>
                  <dd>
                    <Choice label="Sterowanie z sieci domowników" value={d.control} options={[[true, "tak"], [false, "nie"]]} onChange={(v) => onChange({ control: v })} />
                  </dd>
                </div>
              </>
            )}
          </dl>
        </>
      )}

      {network.length > 0 && (
        <>
          <h3>Sieć Zigbee</h3>
          <ul className="zigbee">
            {network.map((r) => (
              <li key={r.id}>
                <button type="button" className="zigbee-item" onClick={() => onSelect(r.id)}>
                  <DeviceTile kind={r.kind} zone={r.zone} size="sm" />
                  <span className="name">{r.name}</span>
                  {r.assessment.failed.length > 0 && <span className="flag warn">bez minimum</span>}
                  {r.ownCritical && <span className="flag">krytyczne</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {flows.length > 0 && (
        <>
          <h3>Połączenia</h3>
          <ul className="flows">
            {flows.map((f) => {
              const inbound = f.to === id;
              const other = inbound ? f.from : f.to;
              return (
                <li key={`${f.type}-${f.from}-${f.to}-${f.what}`}>
                  <span>
                    <span className="flow-dir">{inbound ? "od: " : "do: "}</span>
                    {other === HOUSEHOLD ? "sieci domowników" : endpointName(plan, other)}
                    <span className="muted"> · {f.what}{f.port ? `, ${f.port}` : ""}</span>
                  </span>
                  <Status flow={f} />
                  {f.status !== "allowed" && <span className="flow-reason">{f.reason}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {assessed && (
        <>
          <h3>Po przejęciu</h3>
          {d.role === "radio" ? (
            <p className="reach">Łączy się tylko z hubem przez radio; dalej sięga tam, dokąd sięga hub.</p>
          ) : (
            <p className={d.reach.length ? "reach exposed" : "reach"}>
              {d.reach.length ? (
                <>
                  <span className="dot" aria-hidden /> Może nawiązać połączenie z: {names(plan, d.reach)}.
                </>
              ) : (
                "Nie może samo nawiązać połączenia z żadnym urządzeniem w domu."
              )}{" "}
              {network.length > 0 && <>Przez radio steruje też swoimi urządzeniami Zigbee ({network.length}). </>}
              <span className="muted">W sieci płaskiej: {devicesN(flatReach.length)}.</span>
            </p>
          )}
        </>
      )}

      <p className="actions">
        <button type="button" className="btn btn-danger" onClick={onRemove}>
          <IconTrash />
          {network.length ? `Usuń razem z siecią Zigbee (${network.length})` : "Usuń urządzenie"}
        </button>
      </p>
    </div>
  );
}
