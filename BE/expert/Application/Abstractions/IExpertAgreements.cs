using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.Abstractions;

/// <summary>Stores versioned agreements and delivers local confirmation codes.</summary>
public interface IExpertAgreements
{
    bool Enabled { get; }
    Task<ExpertAgreement?> FindAsync(Guid profileId, CancellationToken ct);
    void Add(ExpertAgreement agreement);
    Task SendAsync(string email, string code, string digest, CancellationToken ct);
}
