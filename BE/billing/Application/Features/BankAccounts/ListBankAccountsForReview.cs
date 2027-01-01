using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.BankAccounts;

/// <summary>
/// Linked bank accounts for staff review, optionally only those in one status (e.g. UNVERIFIED) and of one owner
/// kind: EXPERT (payout accounts) or CLIENT (refund accounts); any other owner lists both.
/// </summary>
public sealed record ListBankAccountsForReviewQuery(
    string? Status,
    int Page,
    int PageSize,
    string? Owner = null,
    string? SortBy = null,
    bool Descending = true
);

/// <summary>Newest first, with the full numbers decrypted for the page only.</summary>
public sealed class ListBankAccountsForReviewHandler(
    IBankAccountRepository accounts,
    IAccountNumberProtector protector
) : IQueryHandler<ListBankAccountsForReviewQuery, ReviewBankAccountPageResponse>
{
    public const int MaxPageSize = 100;

    public async Task<ReviewBankAccountPageResponse> HandleAsync(
        ListBankAccountsForReviewQuery query,
        CancellationToken ct
    )
    {
        if (query.Page < 1 || query.PageSize < 1 || query.PageSize > MaxPageSize)
            throw BillingErrors.InvalidPaging(MaxPageSize);
        var status = string.IsNullOrWhiteSpace(query.Status)
            ? null
            : query.Status.Trim().ToUpperInvariant();
        var ownerKind = query.Owner?.Trim().ToUpperInvariant() switch
        {
            BankAccountOwnerKind.Client => BankAccountOwnerKind.Client,
            BankAccountOwnerKind.Expert => BankAccountOwnerKind.Expert,
            _ => null,
        };
        var total = await accounts.CountByStatusAsync(status, ownerKind, ct);
        var page = await accounts.ListByStatusAsync(
            status,
            ownerKind,
            (query.Page - 1) * query.PageSize,
            query.PageSize,
            query.SortBy,
            query.Descending,
            ct
        );
        var items = page.Select(x =>
                ReviewBankAccountResponse.From(
                    x,
                    protector.TryReveal(x.AccountNumberEnc, x.Id)
                        ?? ReviewBankAccountResponse.UnavailableAccountNumber
                )
            )
            .ToArray();
        return new ReviewBankAccountPageResponse(items, query.Page, query.PageSize, total);
    }
}
