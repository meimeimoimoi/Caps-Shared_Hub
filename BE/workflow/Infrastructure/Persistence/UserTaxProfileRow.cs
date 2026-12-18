namespace Caps.Workflow.Infrastructure.Persistence;

internal sealed class UserTaxProfileRow
{
    public const string ProtectedConstraint = "ck_user_tax_profiles_protected";
    public const string ProtectedCondition =
        "encrypted_profile IS NOT NULL AND octet_length(encrypted_profile) BETWEEN 94 AND 4096 "
        + "AND default_period_start IS NULL AND default_period_end IS NULL AND revenue_tier IS NULL "
        + "AND business_sector IS NULL";

    public Guid UserId { get; init; }
    public DateOnly? DefaultPeriodStart { get; set; }
    public DateOnly? DefaultPeriodEnd { get; set; }
    public string? RevenueTier { get; set; }
    public string? BusinessSector { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public byte[]? EncryptedProfile { get; set; }
    public uint Version { get; init; }
}
