import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, ApiError } from "../api";
import { useApp } from "../state";
import { Callout, Card, Segmented } from "../components/ui";
import { download } from "../lib/download";

export function Export() {
  const { raw, scenarioId } = useApp();
  const [md, setMd] = useState<string | null>(null);
  const [nft, setNft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<"md" | "nft">("md");

  useEffect(() => {
    let cancelled = false;
    setMd(null);
    setNft(null);
    Promise.all([api.exportText(raw, "md"), api.exportText(raw, "nft")])
      .then(([m, n]) => { if (!cancelled) { setMd(m); setNft(n); setError(null); } })
      .catch((e: unknown) => !cancelled && setError(e instanceof ApiError ? e.message : String(e)));
    return () => { cancelled = true; };
  }, [raw]);

  const exportJson = () => api.exportText(raw, "json")
    .then((js) => download(`${scenarioId}_wynik.json`, js, "application/json"))
    .catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)));

  return (
    <div className="stack">
      <div className="export-grid">
        <button type="button" className="export-tile" disabled={!md} onClick={() => md && download(`${scenarioId}_raport.md`, md, "text/markdown")}>
          <strong>Raport</strong><span>Markdown – wyniki, uzasadnienia, rekomendacje</span>
        </button>
        <button type="button" className="export-tile" disabled={!nft} onClick={() => nft && download(`${scenarioId}.nft`, nft, "text/plain")}>
          <strong>Reguły nftables</strong><span>szkic do przeglądu – nietestowany na routerze</span>
        </button>
        <button type="button" className="export-tile" onClick={exportJson}>
          <strong>Wynik (JSON)</strong><span>pełny wynik silnika (engine.to_dict)</span>
        </button>
      </div>
      {error && <Callout kind="error">{error}</Callout>}
      <Card title="Podgląd" actions={
        <Segmented label="Podgląd" value={preview} onChange={setPreview}
          options={[{ value: "md", label: "Raport" }, { value: "nft", label: "nftables" }]} />
      }>
        {preview === "md"
          ? (md === null ? <p className="muted">Ładowanie…</p> : <article className="prose"><Markdown remarkPlugins={[remarkGfm]}>{md}</Markdown></article>)
          : (nft === null ? <p className="muted">Ładowanie…</p> : <pre className="code">{nft}</pre>)}
      </Card>
    </div>
  );
}
