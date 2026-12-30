using Caps.Auth.Domain.Users;

namespace Caps.Auth.Api.DTOs.Requests;

public sealed record SaveLegalRequest(
    Guid? Head,
    LegalCopy? Copy,
    DateTimeOffset? EffectiveAt,
    bool FeeChange,
    string Reason,
    bool Appendix,
    bool RequireAcceptance,
    Guid? Prepared,
    Guid? SourceViId,
    Guid? SourceEnId,
    string? Destination = null,
    Guid? DestinationHead = null
);

public sealed record AcceptLegalRequest(Guid RevisionId, string Language);
