"""FastAPI application entry point."""

from fastapi import FastAPI

app = FastAPI(
    title="data-learning-app API",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.get("/api/health")
def health() -> dict[str, str]:
    """Liveness probe. Returns no data about the user or the system."""
    return {"status": "ok"}
