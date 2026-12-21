using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.Features.Documents.DTOs.DocumentDtos;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Use case for retrieving full details of a specific document version.</summary>
public static class GetDocumentVersionDetail
{
    /// <summary>Query to retrieve a specific version of a document.</summary>
    public sealed record GetDocumentVersionDetailQuery(
        Guid DocumentId,
        Guid VersionId,
        Guid UserId
    );

    /// <summary>Handles verifying document ownership and returning full version details.</summary>
    public sealed class GetDocumentVersionDetailHandler(
        IDocumentRepository documentRepository,
        IDocumentVersionRepository versionRepository,
        ILocalRetention? retention = null,
        IEnumerable<IBusinessErasure>? erasureRequests = null
    ) : IQueryHandler<GetDocumentVersionDetailQuery, DocumentVersionDetailDto>
    {
        public async Task<DocumentVersionDetailDto> HandleAsync(
            GetDocumentVersionDetailQuery query,
            CancellationToken ct
        )
        {
            var document = await documentRepository.GetByIdAsync(query.DocumentId, ct);
            if (document is null)
            {
                throw WorkflowErrors.DocumentNotFound(query.DocumentId);
            }

            if (document.OwnerUserId != query.UserId)
            {
                throw WorkflowErrors.DocumentAccessDenied();
            }

            var version = await versionRepository.GetByIdAsync(query.VersionId, ct);
            if (version is null || version.DocumentId != document.Id)
            {
                throw WorkflowErrors.DocumentVersionNotFound(query.VersionId);
            }

            await DocumentExportHelper.EnsureArchiveAccessAsync(version, retention, ct);
            if (retention is not null && version.IsImmutable)
            {
                if (
                    erasureRequests?.SingleOrDefault() is { } erasure
                    && await erasure.IsExportBlockedAsync(document.Id, version.Id, ct)
                )
                {
                    throw WorkflowErrors.DocumentVersionNotFound(version.Id);
                }
                await retention.LoadSnapshotAsync(version, query.UserId, false, ct);
            }
            var draftIssues = version.DraftIssues is not null
                ? DraftReadinessEvaluator
                    .DeserializeIssues(version.DraftIssues)
                    .Select(i => new DraftIssueDto(
                        i.Code,
                        i.Type,
                        i.Severity,
                        i.Description,
                        i.FieldId,
                        i.CitationId
                    ))
                    .ToList()
                : null;

            return new DocumentVersionDetailDto(
                version.Id,
                version.DocumentId,
                version.VersionNo,
                version.VersionType,
                version.InputSnapshotId,
                version.TemplateVersionId,
                version.Citations,
                version.DraftAssessment,
                version.Content,
                version.ContentHash,
                version.IsImmutable,
                version.CreatedBy,
                version.CreatedAt,
                draftIssues
            );
        }
    }
}
