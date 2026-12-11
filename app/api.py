"""API HTTP frameworku segmentacji (FastAPI) – cienka warstwa nad silnikiem `engine`.

Uruchomienie: `python -m app` (domyślnie http://127.0.0.1:8000: interfejs /ui/, dokumentacja API /docs).
Opis punktów końcowych: docs/api.md; frontend (React, źródła w frontend/, zbudowany do app/static/): docs/frontend.md.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from engine import SchemaError, Scenario

from . import service as svc
from .models import (
    AnalysisFormat, AnalyzeRequest, ExperimentFormat, ExplainRequest, ScenarioOptions, SummaryRequest, SweepRequest,
)

API_VERSION = "0.1.0"
STATIC_DIR = Path(__file__).resolve().parent / "static"


def _text(text: str, fmt: str) -> Response:
    return Response(content=text, media_type=svc.MEDIA_TYPES[fmt])


def _loc(loc: tuple[Any, ...]) -> str:
    return ".".join(str(x) for x in loc)


def create_app(scenarios_dir: Path | None = None) -> FastAPI:
    """Tworzy aplikację; `scenarios_dir` – katalog scenariuszy wbudowanych (domyślnie scenarios/)."""
    store = svc.ScenarioStore(Path(scenarios_dir) if scenarios_dir else svc.SCENARIOS_DIR)
    app = FastAPI(
        title="Segmentacja sieci smart home – API",
        version=API_VERSION,
        description=(
            "Ocena urządzeń IoT, przydział stref sieci i dozwolone przepływy dla konfiguracji domu. "
            "Wyniki liczy silnik `engine` (deterministyczny). Współczynniki modelu oznaczone w rubryce jako "
            "ZAŁOŻENIE nie są skalibrowane. Strefy S1/S2/S3 to grupy izolacji, nie ranking zaufania "
            "(docs/model.md §9.4)."
        ),
    )

    # --- błędy -------------------------------------------------------------

    @app.exception_handler(SchemaError)
    async def _schema_error(_: Request, exc: SchemaError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": "Błędy w danych wejściowych", "errors": exc.errors})

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [f"{_loc(e['loc'])}: {e['msg']}" for e in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": "Niepoprawna struktura żądania", "errors": errors})

    @app.exception_handler(svc.NotFound)
    async def _not_found(_: Request, exc: svc.NotFound) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    def scenario_from(req: ScenarioOptions) -> Scenario:
        scn = store.build(req.scenario.to_raw())
        return svc.apply_options(scn, lam=req.lam, networks=req.networks, prototype_compat=req.prototype_compat)

    def analysis_response(an, fmt: str, explain: bool) -> Response:
        if fmt == "json":
            return JSONResponse(svc.analysis_payload(an, explain=explain))
        if explain:
            raise SchemaError(["explain: uzasadnienia są dostępne tylko w formacie json"])
        return _text(svc.render_analysis(an, fmt), fmt)

    def experiment_response(obj, fmt: str) -> Response:
        out = svc.render_experiment(obj, fmt)
        return JSONResponse(out) if fmt == "json" else _text(out, fmt)

    # --- informacje --------------------------------------------------------

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/api/health", tags=["informacje"], summary="Stan usługi")
    def health() -> dict[str, Any]:
        return {"status": "ok", "version": API_VERSION}

    @app.get("/api/rubric", tags=["informacje"], summary="Rubryka: kryteria osi Z, funkcje (K), strefy, współczynniki")
    def rubric() -> dict[str, Any]:
        return svc.rubric_to_dict(svc.default_data()[0])

    @app.get("/api/archetypes", tags=["informacje"], summary="Archetypy urządzeń z atrybutami i proweniencją")
    def archetypes() -> dict[str, Any]:
        return {k: svc.archetype_to_dict(a) for k, a in svc.default_data()[1].items()}

    # --- scenariusze wbudowane --------------------------------------------

    @app.get("/api/scenarios", tags=["scenariusze"], summary="Lista scenariuszy wbudowanych")
    def scenarios() -> list[dict[str, Any]]:
        return [svc.scenario_info(n, store.load(n)) for n in store.names()]

    @app.get("/api/scenarios/{name}", tags=["scenariusze"],
             summary="Definicja scenariusza (po rozwinięciu extends) – do edycji i odesłania do /api/analyze")
    def scenario(name: str) -> dict[str, Any]:
        scn = store.load(name)
        return {**svc.scenario_to_raw(scn), "warnings": list(scn.warnings)}

    @app.get("/api/scenarios/{name}/analysis", tags=["scenariusze"], summary="Analiza scenariusza wbudowanego")
    def scenario_analysis(
        name: str,
        format: AnalysisFormat = "json",
        lam: float | None = Query(None, description="λ – nadpisuje ustawienie scenariusza"),
        networks: int | None = Query(None, description="liczba sieci IoT"),
        verify: bool = False,
        sensitivity: bool = False,
        prototype_compat: bool = False,
        explain: bool = False,
    ) -> Response:
        scn = svc.apply_options(store.load(name), lam=lam, networks=networks, prototype_compat=prototype_compat)
        an = svc.run_analysis(scn, verify=verify, sensitivity=sensitivity)
        return analysis_response(an, format, explain)

    # --- analiza dowolnej konfiguracji ------------------------------------

    @app.post("/api/analyze", tags=["analiza"], summary="Analiza konfiguracji domu (wynik lub eksport)")
    def analyze(req: AnalyzeRequest, format: AnalysisFormat = "json") -> Response:
        """`format=json` – pełny wynik (`engine.to_dict`); `md` – raport; `csv` – tabela urządzeń;
        `nft` – szkic reguł nftables (do przeglądu, nietestowany na routerze)."""
        an = svc.run_analysis(scenario_from(req), verify=req.verify, sensitivity=req.sensitivity)
        return analysis_response(an, format, req.explain)

    @app.post("/api/explain/{device_id}", tags=["analiza"], summary="Uzasadnienie oceny i strefy urządzenia")
    def explain(device_id: str, req: ExplainRequest) -> dict[str, Any]:
        an = svc.run_analysis(scenario_from(req), sensitivity=req.sensitivity)
        return svc.explain_device(an, device_id)

    # --- wrażliwość (etap 2) ----------------------------------------------

    @app.get("/api/parameters", tags=["wrażliwość"], summary="Parametry modelu dostępne w eksperymentach")
    def parameters(scenario: str = Query("dom_rodzinny", description="scenariusz wbudowany (wartości bazowe)")) -> list[dict[str, Any]]:
        return svc.parameters_list(store.load(scenario))

    @app.post("/api/sweep", tags=["wrażliwość"], summary="Przemiatanie jednego parametru (jak --sweep PARAM)")
    def sweep(req: SweepRequest, format: ExperimentFormat = "json") -> Response:
        return experiment_response(svc.run_sweep(scenario_from(req), req.param, req.values, req.refine), format)

    @app.post("/api/sweep/summary", tags=["wrażliwość"],
              summary="Podsumowanie małych zaburzeń parametrów (jak --sweep all / a,b)")
    def sweep_summary(req: SummaryRequest, format: ExperimentFormat = "json") -> Response:
        return experiment_response(svc.run_summary(scenario_from(req), req.params), format)

    # --- frontend (zbudowany React z frontend/, bez logiki modelu – docs/frontend.md) ---

    app.mount("/ui", StaticFiles(directory=STATIC_DIR, html=True), name="ui")

    return app


app = create_app()
