using Caps.Billing.Domain;
using Caps.Common.Application;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>Review individual supporting records on a disposable database. No ledger or payment is removed.</summary>
public sealed partial class LocalFinancialReview(
    BillingDbContext db,
    LocalFixturePolicy policy,
    TimeProvider clock
)
{
    [System.Text.RegularExpressions.GeneratedRegex("^d03-[a-f0-9]{12}$")]
    private static partial System.Text.RegularExpressions.Regex Fixture();

    private sealed record Basis(
        Guid Id,
        Guid Payment,
        int Purpose,
        DateTimeOffset? FiscalEnd,
        DateTimeOffset? Reconciled,
        bool Held,
        bool Movement
    );

    public async Task SweepAsync(CancellationToken ct)
    {
        var pg = new NpgsqlConnectionStringBuilder(db.Database.GetConnectionString());
        if (pg.Host != "127.0.0.1" || !Fixture().IsMatch(pg.Database ?? ""))
            throw new InvalidOperationException("Use a disposable financial fixture.");
        await db.Database.ExecuteSqlRawAsync(
            """
            CREATE TABLE IF NOT EXISTS billing.support_review_local(
                id uuid PRIMARY KEY, payment uuid NOT NULL, purpose integer NOT NULL CHECK (purpose BETWEEN 0 AND 4),
                fiscal_end timestamptz, reconciled timestamptz, held boolean NOT NULL DEFAULT true,
                movement boolean NOT NULL DEFAULT true, stage text, review_at timestamptz, checked_at timestamptz)
            """,
            ct
        );
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var records = await db
            .Database.SqlQueryRaw<Basis>(
                """
                SELECT id AS "Id",payment AS "Payment",purpose AS "Purpose",fiscal_end AS "FiscalEnd",
                  reconciled AS "Reconciled",held AS "Held",movement AS "Movement"
                FROM billing.support_review_local ORDER BY checked_at NULLS FIRST,id LIMIT 200 FOR UPDATE SKIP LOCKED
                """
            )
            .ToArrayAsync(ct);
        var now = clock.GetUtcNow();
        foreach (var row in records)
        {
            var payment = await db
                .PaymentTransactions.AsNoTracking()
                .SingleOrDefaultAsync(x => x.Id == row.Payment, ct);
            var decision =
                payment == null
                    ? new FinancialRetention.Decision(
                        FinancialRetention.State.NeedsClassification,
                        null
                    )
                    : FinancialRetention.Evaluate(
                        payment,
                        (FinancialRetention.Purpose)row.Purpose,
                        now,
                        row.FiscalEnd?.ToOffset(TimeSpan.FromHours(7)),
                        row.Reconciled,
                        row.Held,
                        row.Movement,
                        policy.Require("failed", 90, 30, 180, payment.CreatedAt)
                    );
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                UPDATE billing.support_review_local SET stage={decision.State.ToString()},review_at={decision.ReviewAt},checked_at={now}
                WHERE id={row.Id}
                """,
                ct
            );
        }
        await tx.CommitAsync(ct);
    }
}
