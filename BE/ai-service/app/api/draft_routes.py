from datetime import date
import logging

from fastapi import APIRouter, Depends, Header, HTTPException, status
import httpx

from app.api.dependencies import is_debug_trace_requested
from app.config import parse_supported_tax_years
from app.core.concurrency import run_with_total_timeout
from app.core.debug_trace import record_chunks, request_trace, stage
from app.schemas.drafting_dto import DraftIssueSeverity, GenerateDraftRequest, GenerateDraftResponse, TemplateContext
from app.schemas.statuses import OperationStatus

router = APIRouter()
logger = logging.getLogger(__name__)


def _routes():
    from app.api import routes

    return routes


def _validate_draft_period(period_start: str, period_end: str) -> tuple[str, str]:
    """Validate ISO YYYY-MM-DD bounds and chronological order for drafting requests."""
    r = _routes()
    try:
        start_date = date.fromisoformat((period_start or "").strip())
        end_date = date.fromisoformat((period_end or "").strip())
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid tax period format (expected YYYY-MM-DD).",
        ) from e

    if not (1900 <= start_date.year <= 2100 and 1900 <= end_date.year <= 2100):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tax period year must be between 1900 and 2100.",
        )
    if start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="period_start must be on or before period_end.",
        )
    supported = parse_supported_tax_years(r.settings.DRAFT_SUPPORTED_TAX_YEARS)
    if supported and not {str(start_date.year), str(end_date.year)} <= supported:
        # Workflow already limits drafts to the template's tax year; a direct call must not bypass it.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"No drafting template for tax period {start_date.year}; supported years: {', '.join(sorted(supported))}.",
        )
    return start_date.isoformat(), end_date.isoformat()


def _check_template_year(template_context: TemplateContext | None, period_start: str, period_end: str) -> None:
    """Refuse a template made for another tax year: its fields and legal basis belong to that year's law."""
    template_year = template_context.tax_year if template_context else None
    if not template_year:
        return
    period_years = {date.fromisoformat(period_start).year, date.fromisoformat(period_end).year}
    if period_years != {template_year}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"The template is for tax year {template_year}; the tax period "
                f"{period_start}..{period_end} is not. Use the template of that year."
            ),
        )


# API FLOW 4: Called by workflow (.NET)
@router.post("/drafting/generate", response_model=GenerateDraftResponse)
def draft_document(
    req: GenerateDraftRequest,
    debug_requested: bool = Depends(is_debug_trace_requested),
    x_run_id: str | None = Header(default=None, alias="X-Run-Id"),
):
    r = _routes()
    with request_trace("drafting/generate", enabled=debug_requested, run_id=x_run_id) as trace:
        with stage("total"):
            response = _draft_document(req)
        return r._with_debug(response, trace)


def _draft_document(req: GenerateDraftRequest) -> GenerateDraftResponse:
    r = _routes()

    def _execute() -> GenerateDraftResponse:
        valid_start, valid_end = _validate_draft_period(req.period_start, req.period_end)
        _check_template_year(req.template_context, valid_start, valid_end)
        retrieval_query = r.build_draft_retrieval_query(req.snapshot_data, req.template_schema, req.template_context)
        with stage("retrieval"):
            retrieved = r.TemporalRetriever.retrieve(
                query=retrieval_query, period_start=valid_start, period_end=valid_end, limit=r.DRAFT_RETRIEVAL_LIMIT
            )
            # A tax return needs the rate clause for its revenue, or the tax amount cannot be computed.
            retrieved = r.TemporalRetriever.add_applicable_rate_clause(
                retrieved, r.draft_rate_revenue(req.snapshot_data, req.template_schema), valid_start, valid_end
            )
            retrieved = r.prioritize_draft_hits(
                retrieved,
                req.snapshot_data,
                req.template_schema,
                req.template_context.anchor_documents if req.template_context else None,
            )
        record_chunks(retrieved)
        context = r.format_context_chunks(retrieved)
        citations = r.build_citations(retrieved, include_text=False)

        with stage("generation"):
            result = r.DocumentDrafter.generate_draft(
                req.snapshot_data,
                req.template_schema,
                context,
                citations=citations,
                retrieved_hits=retrieved,
                template_context=req.template_context,
            )
        issues = result.get("issues", [])
        blocked = result["has_unauthorized_numbers"] or any(
            issue.severity == DraftIssueSeverity.BLOCKING for issue in issues
        )
        return GenerateDraftResponse(
            status=OperationStatus.NEEDS_REVIEW if blocked else OperationStatus.SUCCESS,
            content=result["content"],
            content_hash=result["content_hash"],
            has_unauthorized_numbers=result["has_unauthorized_numbers"],
            unauthorized_numbers=result["unauthorized_numbers"],
            citations=citations,
            has_grounding_issues=result.get("has_grounding_issues", False),
            issues=issues,
        )

    try:
        return run_with_total_timeout(_execute, float(r.settings.DRAFT_REQUEST_TIMEOUT_SECONDS))
    except HTTPException:
        raise
    except (httpx.TimeoutException, TimeoutError) as e:
        logger.warning("Timed out processing draft_document for document %s", req.document_id)
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI drafting service timed out.") from e
    except Exception as e:
        logger.exception("Unhandled error in draft_document for document %s", req.document_id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI drafting service is temporarily unavailable.",
        ) from e
