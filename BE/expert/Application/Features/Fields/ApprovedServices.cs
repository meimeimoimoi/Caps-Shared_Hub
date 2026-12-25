using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Application.Features.Fields;

internal static class ApprovedServices
{
    /// <summary>Codes of the services the expert is approved for now.</summary>
    public static async Task<string[]> ListApprovedAsync(
        this IQualificationRepository qualifications,
        Guid profileId,
        CancellationToken ct
    ) =>
        (await qualifications.ListLatestByProfileAsync(profileId, ct))
            .Where(x => x.Status == QualificationStatus.ApprovedForService)
            .Select(x => x.ServiceCode)
            .ToArray();

    /// <summary>The account is active and at least one service is approved now (not suspended).</summary>
    public static async Task<bool> IsActiveExpertAsync(
        this IQualificationRepository qualifications,
        ExpertProfile profile,
        CancellationToken ct
    ) =>
        profile.IsAccountActive
        && (await qualifications.ListApprovedAsync(profile.Id, ct)).Length > 0;
}
