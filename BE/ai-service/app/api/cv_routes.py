import logging

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
import httpx

from app.api.upload_route import BoundedUploadRoute
from app.core import upload_limits
from app.core.concurrency import run_with_total_timeout
from app.core.isolated_document_extractor import FileScanError
from app.schemas.cv_dto import CvExtractResponse

router = APIRouter(route_class=BoundedUploadRoute)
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

    limit = min(int(r.settings.CV_MAX_BYTES), upload_limits.CV_UPLOAD_MAX_BYTES)
    try:
        content = await upload_limits.read_cv_upload(file, limit=limit)
        return await run_in_threadpool(
            run_with_total_timeout,
            lambda: r.CvExtractor.extract(content=content, evidence_type=evidence_type),
            float(r.settings.CV_EXTRACTION_TIMEOUT_SECONDS),
        )
    except upload_limits.AttachmentBudgetError:
        raise HTTPException(
            status_code=413,
            detail=f"CV file exceeds maximum size of {limit} bytes.",
        ) from None
    except FileScanError as error:
        raise HTTPException(
            status_code=400 if str(error) == "FILE_SCAN_REJECTED" else 503,
            detail=str(error),
        ) from None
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
