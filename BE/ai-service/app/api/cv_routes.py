import logging

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
import httpx

from app.core.concurrency import run_with_total_timeout
from app.schemas.cv_dto import CvExtractResponse

router = APIRouter()
logger = logging.getLogger(__name__)

_CV_READ_CHUNK_SIZE = 64 * 1024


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

    max_bytes = int(r.settings.CV_MAX_BYTES)
    chunks: list[bytes] = []
    total_bytes = 0
    while True:
        chunk = await file.read(_CV_READ_CHUNK_SIZE)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_bytes:
            raise HTTPException(
                status_code=getattr(status, "HTTP_413_CONTENT_TOO_LARGE", 413),
                detail=f"CV file exceeds maximum size of {max_bytes} bytes.",
            )
        chunks.append(chunk)
    content = b"".join(chunks)

    try:
        return await run_in_threadpool(
            run_with_total_timeout,
            lambda: r.CvExtractor.extract(content=content, evidence_type=evidence_type),
            float(r.settings.CV_EXTRACTION_TIMEOUT_SECONDS),
        )
    except HTTPException:
        raise
    except (httpx.TimeoutException, TimeoutError) as e:
        logger.warning("Timed out extracting document for group %s", evidence_type)
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI extraction timed out.") from e
    except Exception as e:
        logger.warning("Extraction error for group %s: %s", evidence_type, type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI CV screening service is temporarily unavailable.",
        ) from e
