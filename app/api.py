"""API HTTP frameworku segmentacji (FastAPI) – cienka warstwa nad silnikiem `engine`.

Uruchomienie: `python -m app` (domyślnie http://127.0.0.1:8000: dokumentacja API /docs).
Opis punktów końcowych: docs/api.md. Interfejs graficzny (React, źródła w frontend/, zbudowany do app/static/) jest
serwowany pod `/` – docs/frontend.md; korzysta z punktów końcowych /api/view, /api/diagram i /api/normalize.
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
from .diagram import DiagramOptions, network_dot
from .models import AnalysisFormat, AnalyzeRequest, DiagramRequest, NormalizeRequest, ScenarioOptions

API_VERSION = "0.3.0"
STATIC_DIR = Path(__file__).resolve().parent / "static"


def _text(text: str, fmt: str) -> Response:
    return Response(content=text, media_type=svc.MEDIA_TYPES[fmt])


def _loc(loc: tuple[Any, ...]) -> str:
    return ".".join(str(x) for x in loc)


def create_app(scenarios_dir: Path | None = None, static_dir: Path | None = STATIC_DIR) -> FastAPI:
    """Tworzy aplikację; `scenarios_dir` – katalog scenariuszy wbudowanych (domyślnie scenarios/),
    `static_dir` – zbudowany frontend (jeśli zawiera index.html, jest serwowany pod `/`)."""
    store = svc.ScenarioStore(Path(scenarios_dir) if scenarios_dir else svc.SCENARIOS_DIR)
    app = FastAPI(
        title="Segmentacja sieci smart home – API",
        version=API_VERSION,
        description=(
            "Ocena urządzeń IoT, przydział stref sieci regułami decyzyjnymi (R0–R7), dozwolone przepływy i ścieżki "
            "ataku dla konfiguracji domu. Wyniki liczy silnik `engine` (deterministyczny). Wartości oznaczone "
            "w rubryce jako ZAŁOŻENIE nie są skalibrowane (docs/model.md)."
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
        return svc.apply_options(store.build(req.scenario.to_raw()), networks=req.networks)

    def analysis_response(an, fmt: str, explain: bool) -> Response:
        if fmt == "json":
            return JSONResponse(svc.analysis_payload(an, explain=explain))
        if explain:
            raise SchemaError(["explain: uzasadnienia są dostępne tylko w formacie json"])
        return _text(svc.render_analysis(an, fmt), fmt)

    # --- informacje --------------------------------------------------------

    has_ui = static_dir is not None and (Path(static_dir) / "index.html").is_file()
    if not has_ui:
        @app.get("/", include_in_schema=False)
        def root() -> RedirectResponse:
            return RedirectResponse("/docs")

    @app.get("/api/health", tags=["informacje"], summary="Stan usługi")
    def health() -> dict[str, Any]:
        return {"status": "ok", "version": API_VERSION}

    @app.get("/api/rubric", tags=["informacje"], summary="Rubryka: kryteria osi Z, funkcje (K), progi, reguły, strefy")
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
        networks: int | None = Query(None, description="liczba sieci IoT"),
        explain: bool = False,
    ) -> Response:
        an = svc.run_analysis(svc.apply_options(store.load(name), networks=networks))
        return analysis_response(an, format, explain)

    # --- analiza dowolnej konfiguracji ------------------------------------

    @app.post("/api/analyze", tags=["analiza"], summary="Analiza konfiguracji domu (wynik lub eksport)")
    def analyze(req: AnalyzeRequest, format: AnalysisFormat = "json") -> Response:
        """`format=json` – pełny wynik (`engine.to_dict`); `md` – raport;
        `nft` – szkic reguł nftables (do przeglądu, nietestowany na routerze)."""
        an = svc.run_analysis(scenario_from(req))
        return analysis_response(an, format, req.explain)

    @app.post("/api/explain/{device_id}", tags=["analiza"], summary="Uzasadnienie oceny i strefy urządzenia")
    def explain(device_id: str, req: ScenarioOptions) -> dict[str, Any]:
        an = svc.run_analysis(scenario_from(req))
        return svc.explain_device(an, device_id)

    # --- interfejs graficzny ----------------------------------------------

    @app.post("/api/view", tags=["interfejs"],
              summary="Wynik do wyświetlenia: to_dict + uzasadnienia wszystkich urządzeń + opisy stref i kolory")
    def view(req: ScenarioOptions) -> dict[str, Any]:
        return svc.view_payload(svc.run_analysis(scenario_from(req)))

    @app.post("/api/diagram", tags=["interfejs"], summary="Schemat sieci w języku DOT (Graphviz)")
    def diagram(req: DiagramRequest) -> dict[str, Any]:
        an = svc.run_analysis(scenario_from(req))
        o = req.diagram
        if o.focus is not None and o.focus not in an.devices:
            raise svc.NotFound(f"Brak urządzenia „{o.focus}” w scenariuszu „{an.scenario.name}”")
        d = network_dot(an, DiagramOptions(flow_types=frozenset(o.flow_types), attacks=o.attacks, flat=o.flat,
                                           focus=o.focus, details=o.details))
        return {"dot": d.dot, "flows": d.flows, "attacks": d.attacks}

    @app.post("/api/normalize", tags=["interfejs"],
              summary="Sprawdzenie konfiguracji i rozwinięcie extends – scenariusz w formacie do edycji")
    def normalize(req: NormalizeRequest) -> dict[str, Any]:
        scn = store.build(req.scenario.to_raw())
        return {**svc.scenario_to_raw(scn), "warnings": list(scn.warnings)}

    if has_ui:
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="ui")

    return app


app = create_app()
