using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Common;

/// <summary>Maps an identity image reference to its response; never carries a key or the bytes.</summary>
public static class IdentityResponses
{
    public static IdentityDocumentResponse Of(IdentityDocument document) =>
        new(
            document.Id.ToString(),
            document.Kind,
            document.UploadedAt,
            document.SubmittedAt,
            document.ExpiresAt,
            document.ErasedAt,
            document.CanRemove
        );
}
