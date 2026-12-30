using Caps.Common.Application;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Lists signing metadata without exposing the underlying personal documents.</summary>
public interface ISignedRegister
{
    Task<SignedRow[]> ListAsync(int page, CancellationToken ct);
}

/// <summary>Original contract reference and versions recorded by the signing service.</summary>
public sealed record SignedRow(
    Guid Id,
    string Version,
    string? OtherVersion,
    DateTimeOffset SignedAt,
    string Method
);

/// <summary>Requests one page from the immutable signature register.</summary>
public sealed record SignedRegisterQuery(int Page);

/// <summary>Reads the signature register for an authorized administrator.</summary>
public sealed class SignedRegisterHandler(ISignedRegister register)
    : IQueryHandler<SignedRegisterQuery, SignedRow[]>
{
    public Task<SignedRow[]> HandleAsync(SignedRegisterQuery query, CancellationToken ct) =>
        register.ListAsync(query.Page, ct);
}
