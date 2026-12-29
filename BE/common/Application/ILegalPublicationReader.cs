namespace Caps.Common.Application;

/// <summary>Reads the effective publication for local signing flows.</summary>
public interface ILegalPublicationReader
{
    Task<LegalPublication?> CurrentAsync(string kind, CancellationToken ct);
}

/// <summary>Immutable version reference and the Vietnamese document presented to the signer.</summary>
public sealed record LegalPublication(Guid Id, int Version, string Text);
