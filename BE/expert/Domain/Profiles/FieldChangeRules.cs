using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Domain.Profiles;

/// <summary>Limits for changing expertise fields after a service was approved (decision of 2026-12-18).</summary>
public static class FieldChangeRules
{
    /// <summary>Most fields on one profile, counting the ones being added.</summary>
    public const int MaxFields = 3;

    /// <summary>Most files in one submission (first request or supplement).</summary>
    public const int MaxFiles = 5;

    /// <summary>Gate 2 competencies that depend on the field: knowledge and applying its rules.</summary>
    public static readonly string[] Competencies = ["C1", "C4"];

    // ponytail: one service today; move this to a service_catalog column when a second one needs a field
    private static readonly Dictionary<string, string> ServiceFields = new()
    {
        ["HUMAN_VERIFICATION"] = ApplicationRules.RequiredFieldCode,
    };

    /// <summary>Fields the approved services need, so the expert cannot give them up.</summary>
    public static string[] RequiredFields(IEnumerable<string> approvedServices) =>
        approvedServices
            .Where(ServiceFields.ContainsKey)
            .Select(x => ServiceFields[x])
            .Distinct()
            .ToArray();
}

/// <summary>Statuses of a request to add or replace an expertise field.</summary>
public static class FieldChangeStatus
{
    public const string PendingReview = "PENDING_REVIEW";
    public const string NeedMoreInformation = "NEED_MORE_INFORMATION";
    public const string Approved = "APPROVED";
    public const string Rejected = "REJECTED";
    public const string Cancelled = "CANCELLED";
}
