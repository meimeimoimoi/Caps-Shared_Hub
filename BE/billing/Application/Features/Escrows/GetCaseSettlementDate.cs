using Caps.Billing.Application.Abstractions;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Escrows;

/// <summary>Requests the recorded settlement time for a review case.</summary>
public sealed record GetCaseSettlementDateQuery(Guid ReviewCaseId);

/// <summary>Reads the settlement time used as a retention anchor.</summary>
public sealed class GetCaseSettlementDateHandler(ISettlementDateReader dates)
    : IQueryHandler<GetCaseSettlementDateQuery, DateTimeOffset?>
{
    public Task<DateTimeOffset?> HandleAsync(
        GetCaseSettlementDateQuery query,
        CancellationToken ct
    ) => dates.FindAsync(query.ReviewCaseId, ct);
}
