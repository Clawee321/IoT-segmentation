"""Warstwa aplikacji: API HTTP (FastAPI) nad silnikiem `engine`, warstwa usług `app.service`, schemat sieci
`app.diagram` i zbudowany interfejs React (`app/static/`, źródła w `frontend/`).

`app.service` i `app.diagram` nie zależą od FastAPI; `app.api` wymaga dodatku `pip install -e ".[api]"`.
"""
