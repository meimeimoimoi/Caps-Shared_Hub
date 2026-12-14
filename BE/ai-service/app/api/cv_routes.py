import logging

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
import httpx

from app.schemas.cv_dto import CvExtractResponse

router = APIRouter()
logger = logging.getLogger(__name__)


def _routes():
    from app.api import routes

    return routes


# API FLOW 1 (Step 3): Called by expert (.NET) to extract CV metadata only.
@router.post("/cv/extract", response_model=CvExtractResponse)
async def extract_cv_metadata(file: UploadFile = File(...), evidence_type: str = Form(...)):
    r = _routes()
    if evidence_type.strip().upper() != "CV":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only CV documents may be processed by AI.",
        )

    try:
        content = await file.read()
        return r.CvExtractor.extract(content=content, evidence_type=evidence_type)
    except HTTPException:
        raise
    except httpx.TimeoutException as e:
        logger.warning("Timed out extracting document for group %s", evidence_type)
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI extraction timed out.") from e
    except Exception as e:
        logger.warning("Extraction error for group %s: %s", evidence_type, type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI CV screening service is temporarily unavailable.",
        ) from e
