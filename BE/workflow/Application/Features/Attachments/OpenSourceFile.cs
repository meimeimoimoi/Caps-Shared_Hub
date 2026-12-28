using System.Text.Json;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.Features.Documents.OpenDocumentVersionFile;

namespace Caps.Workflow.Application.Features.Attachments;

/// <summary>The file of the version under review for a participant or a checked dispute reviewer.</summary>
public sealed record OpenSourceFileQuery(Guid UserId, Guid ReviewCaseId)
{
    internal bool HasDisputeGrant { get; init; }
}

/// <summary>
/// Streams the uploaded file the case reviews; a version built in the app is filled into its Word template
/// (no PDF converter needed), exported as the client who owns it once the caller's case access is checked. Logs
/// which party opened it.
/// </summary>
public sealed class OpenSourceFileHandler(
    IReviewCaseRepository cases,
    IReviewAttachmentRepository attachments,
    IObjectStorage storage,
    ICaseEvidenceRepository evidence,
    TimeProvider clock,
    IQueryHandler<OpenDocumentVersionFileQuery, AttachmentFile>? exportVersion = null,
    ILocalPrivacyJournal? policy = null,
    ILocalRetention? retention = null
) : IQueryHandler<OpenSourceFileQuery, AttachmentFile>
{
    public async Task<AttachmentFile> HandleAsync(OpenSourceFileQuery query, CancellationToken ct)
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        if (!query.HasDisputeGrant)
        {
            await ParticipantFileAccess.EnsureOpenAsync(
                reviewCase,
                query.UserId,
                cases,
                clock,
                ct,
                policy,
                retention
            );
        }
        var file = await OpenAsync(reviewCase, ct);
        if (query.UserId is { } reader)
        {
            await evidence.LogFileOpenAsync(
                new(reviewCase.Id, reader, file.FileName, clock.GetUtcNow()),
                ct
            );
        }
        return file;
    }

    private async Task<AttachmentFile> OpenAsync(ReviewCase reviewCase, CancellationToken ct)
    {
        var version = await attachments.FindSourceAsync(reviewCase.SourceVersionId, ct);
        if (version is not null && version.FileUrl is null && exportVersion is not null)
        {
            return await exportVersion.HandleAsync(
                new(
                    reviewCase.DocumentId,
                    reviewCase.SourceVersionId,
                    reviewCase.RequesterUserId,
                    "docx"
                ),
                ct
            );
        }
        return await OpenUploadAsync(storage, version, ct);
    }

    /// <summary>Streams the file a client uploaded as a document version; not found when the version has none.</summary>
    internal static async Task<AttachmentFile> OpenUploadAsync(
        IObjectStorage storage,
        DocumentVersion? version,
        CancellationToken ct
    )
    {
        if (version?.FileUrl is not { } key)
        {
            throw WorkflowErrors.AttachmentNotFound();
        }
        // The upload recorded the name and the type it detected from the bytes
        var meta = JsonDocument.Parse(version.Content).RootElement;
        var content = await storage.OpenAsync(key, ct);
        return new(
            content,
            TypeOf(meta),
            Text(meta, "fileName") ?? $"document-v{version.VersionNo}"
        );
    }

    /// <summary>The uploaded file's name kept in an EXTERNAL_FILE version's details; null when absent.</summary>
    public static string? FileNameOf(string content) =>
        Text(JsonDocument.Parse(content).RootElement, "fileName");

    /// <summary>The type and size the upload recorded.</summary>
    internal static (string ContentType, long SizeBytes) TypeAndSizeOf(string content)
    {
        var meta = JsonDocument.Parse(content).RootElement;
        return (TypeOf(meta), meta.TryGetProperty("sizeBytes", out var size) ? size.GetInt64() : 0);
    }

    private static string TypeOf(JsonElement meta) =>
        Text(meta, "contentType") ?? "application/octet-stream";

    private static string? Text(JsonElement meta, string name) =>
        meta.ValueKind == JsonValueKind.Object
        && meta.TryGetProperty(name, out var value)
        && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;
}
