using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>Opens one evidence file of a field request.</summary>
/// <param name="ExpertUserId">Only the request's own expert may open it; null for a reviewer.</param>
public sealed record OpenFieldChangeFileQuery(Guid? ExpertUserId, Guid RequestId, Guid FileId);

/// <summary>Reads the file back from private storage; another expert's request reads as not found.</summary>
public sealed class OpenFieldChangeFileHandler(
    IFieldChangeRequests requests,
    IObjectStorage storage
) : IQueryHandler<OpenFieldChangeFileQuery, ExpertEvidenceFile>
{
    public async Task<ExpertEvidenceFile> HandleAsync(
        OpenFieldChangeFileQuery query,
        CancellationToken ct
    )
    {
        var request = await requests.FindAsync(query.RequestId, ct);
        if (
            request == null
            || (query.ExpertUserId is { } owner && request.ExpertProfile.UserId != owner)
        )
        {
            throw ExpertErrors.FieldChangeNotFound();
        }
        var file =
            request.Files.FirstOrDefault(f => f.Id == query.FileId)
            ?? throw ExpertErrors.FieldChangeFileNotFound();
        return new(await storage.OpenAsync(file.StorageKey, ct), file.ContentType, file.FileName);
    }
}
