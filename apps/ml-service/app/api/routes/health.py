from fastapi import APIRouter

router = APIRouter()

@router.get("/ping")
def ping():
    return {"status": "ok"}


@router.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "climate-intelligence-engine",
    }