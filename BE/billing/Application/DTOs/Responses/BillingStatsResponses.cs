namespace Caps.Billing.Application.DTOs.Responses;

/// <summary>Money settled in one calendar month (Vietnam time). Amounts are in VND (one credit is one VND).</summary>
/// <param name="Start">First day of the month, yyyy-MM-dd.</param>
/// <param name="Partial">The month is still running.</param>
public sealed record BillingStatPeriodResponse(
    string Start,
    bool Partial,
    long ExpertPayout,
    long PlatformFee,
    long Refunds
);

/// <summary>
/// Where one settled case's money went, in VND: Paid is what the client paid and equals UserRefund +
/// ExpertPayout + PlatformFee. Only PlatformFee is the platform's revenue; the rest is passed through.
/// </summary>
/// <param name="Id">The settlement; with SettledAt it is the cursor of the next page.</param>
/// <param name="ServiceCode">The service booked; null for a case settled before it was recorded.</param>
/// <param name="Outcome">The workflow's rule behind the split (COMPLETED for a normal completion); null when unknown.</param>
public sealed record RevenueCaseResponse(
    Guid Id,
    Guid ReviewCaseId,
    DateTimeOffset SettledAt,
    long Paid,
    long UserRefund,
    long ExpertPayout,
    long PlatformFee,
    string? ServiceCode,
    string? Outcome
);

/// <summary>One page of settled cases, newest first.</summary>
/// <param name="NextAt">Pass as beforeAt, with NextId as beforeId, for the next page; null on the last page.</param>
public sealed record RevenuePageResponse(
    RevenueCaseResponse[] Items,
    DateTimeOffset? NextAt,
    Guid? NextId
);

/// <summary>Cases and money of one source (a service or an outcome), in VND; Key is null when unknown.</summary>
public sealed record RevenueGroupResponse(
    string? Key,
    int Cases,
    long UserRefund,
    long ExpertPayout,
    long PlatformFee
);

/// <summary>
/// Totals of a date range, counted in the database. Paid = UserRefund + ExpertPayout + PlatformFee; only
/// PlatformFee is revenue.
/// </summary>
/// <param name="ByService">Largest platform fee first.</param>
/// <param name="ByOutcome">Largest platform fee first.</param>
public sealed record RevenueSummaryResponse(
    int Cases,
    long Paid,
    long UserRefund,
    long ExpertPayout,
    long PlatformFee,
    RevenueGroupResponse[] ByService,
    RevenueGroupResponse[] ByOutcome
);

/// <summary>How many records are in one status and their total amount in VND.</summary>
public sealed record StatusTotalResponse(string Status, int Count, long Amount);

/// <summary>Billing figures for the System Admin dashboard.</summary>
/// <param name="Periods">Oldest month first, ending with the current (partial) month.</param>
/// <param name="Escrows">Escrows per status right now.</param>
/// <param name="Payouts">Payouts per status right now.</param>
public sealed record BillingStatsResponse(
    BillingStatPeriodResponse[] Periods,
    StatusTotalResponse[] Escrows,
    StatusTotalResponse[] Payouts
);
