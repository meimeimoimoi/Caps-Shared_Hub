using Caps.Auth.Domain.Users;

namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Short-lived, account-bound Word imports and prepared drafts.</summary>
public interface ILegalImports
{
    Task<LegalSource> InspectAsync(
        Guid user,
        string kind,
        string language,
        string name,
        byte[] bytes,
        CancellationToken ct
    );
    Task VerifyAsync(LegalSource file, CancellationToken ct);
    LegalSource? Resolve(Guid user, string kind, string language, Guid id);
    Guid Stage(Guid user, string kind, LegalCopy copy);
    LegalCopy Read(Guid user, string kind, Guid id);
}
