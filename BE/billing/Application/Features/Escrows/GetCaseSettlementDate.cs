using Caps.Billing.Application.Abstractions;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Escrows;

public sealed record GetCaseSettlementDateQuery(Guid ReviewCaseId);

public sealed class GetCaseSettlementDateHandler(ISettlementDateReader dates)
    : IQueryHandler<GetCaseSettlementDateQuery, DateTimeOffset?>
{
    public Task<DateTimeOffset?> HandleAsync(
        GetCaseSettlementDateQuery query,
        CancellationToken ct
    ) => dates.FindAsync(query.ReviewCaseId, ct);
}
