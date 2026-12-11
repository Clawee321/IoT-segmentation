"""Warstwa aplikacji: API HTTP (FastAPI) nad silnikiem `engine` i warstwa usług `app.service`.

`app.service` nie zależy od FastAPI (używa jej też interfejs Streamlit `ui/`); `app.api` wymaga dodatku
`pip install -e ".[api]"`.
"""
