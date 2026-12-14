namespace Caps.Workflow.Domain.Workspace;

/// <summary>Revenue tier constants and field length limits for a user's default business tax profile.</summary>
public static class UserTaxProfileRevenueTiers
{
    public const string Under3B = "UNDER_3B";
    public const string From3BTo50B = "FROM_3B_TO_50B";
    public const string Over50B = "OVER_50B";

    public const int MaxRevenueTierLength = 32;
    public const int MaxBusinessSectorLength = 200;

    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        Under3B,
        From3BTo50B,
        Over50B,
    };
}

/// <summary>Per-user default business tax context applied to AI legal chat queries.</summary>
public sealed class UserTaxProfile
{
    public Guid UserId { get; private set; }
    public DateOnly? DefaultPeriodStart { get; private set; }
    public DateOnly? DefaultPeriodEnd { get; private set; }
    public string? RevenueTier { get; private set; }
    public string? BusinessSector { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    private UserTaxProfile() { }

    /// <summary>Creates a new user tax profile after validating user id, period, tier, and sector.</summary>
    public static UserTaxProfile Create(
        Guid userId,
        DateOnly? defaultPeriodStart,
        DateOnly? defaultPeriodEnd,
        string? revenueTier,
        string? businessSector,
        DateTimeOffset now
    )
    {
        if (userId == Guid.Empty)
        {
            throw Exceptions.WorkflowErrors.TaxProfileInvalidUserId();
        }

        var (normalizedTier, normalizedSector) = ValidateAndNormalize(
            defaultPeriodStart,
            defaultPeriodEnd,
            revenueTier,
            businessSector
        );

        return new UserTaxProfile
        {
            UserId = userId,
            DefaultPeriodStart = defaultPeriodStart,
            DefaultPeriodEnd = defaultPeriodEnd,
            RevenueTier = normalizedTier,
            BusinessSector = normalizedSector,
            UpdatedAt = now,
        };
    }

    /// <summary>Updates default period, revenue tier, and business sector for an existing profile.</summary>
    public void Update(
        DateOnly? defaultPeriodStart,
        DateOnly? defaultPeriodEnd,
        string? revenueTier,
        string? businessSector,
        DateTimeOffset now
    )
    {
        var (normalizedTier, normalizedSector) = ValidateAndNormalize(
            defaultPeriodStart,
            defaultPeriodEnd,
            revenueTier,
            businessSector
        );

        DefaultPeriodStart = defaultPeriodStart;
        DefaultPeriodEnd = defaultPeriodEnd;
        RevenueTier = normalizedTier;
        BusinessSector = normalizedSector;
        UpdatedAt = now;
    }

    private static (string? RevenueTier, string? BusinessSector) ValidateAndNormalize(
        DateOnly? defaultPeriodStart,
        DateOnly? defaultPeriodEnd,
        string? revenueTier,
        string? businessSector
    )
    {
        var hasStart = defaultPeriodStart.HasValue;
        var hasEnd = defaultPeriodEnd.HasValue;
        if (hasStart != hasEnd)
        {
            throw Exceptions.WorkflowErrors.TaxProfileInvalidPeriod();
        }

        if (hasStart && defaultPeriodStart!.Value > defaultPeriodEnd!.Value)
        {
            throw Exceptions.WorkflowErrors.TaxProfileInvalidPeriod();
        }

        string? normalizedTier = null;
        if (!string.IsNullOrWhiteSpace(revenueTier))
        {
            normalizedTier = revenueTier.Trim().ToUpperInvariant();
            if (!UserTaxProfileRevenueTiers.All.Contains(normalizedTier))
            {
                throw Exceptions.WorkflowErrors.TaxProfileInvalidRevenueTier();
            }
        }

        string? normalizedSector = null;
        if (!string.IsNullOrWhiteSpace(businessSector))
        {
            normalizedSector = businessSector.Trim();
            if (normalizedSector.Length > UserTaxProfileRevenueTiers.MaxBusinessSectorLength)
            {
                throw Exceptions.WorkflowErrors.TaxProfileBusinessSectorTooLong(
                    UserTaxProfileRevenueTiers.MaxBusinessSectorLength
                );
            }
        }

        return (normalizedTier, normalizedSector);
    }
}
