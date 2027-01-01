using System.Globalization;
using System.Text;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The contracts an expert signed on the platform, for the expert or for staff when the account is locked.</summary>
public sealed record ExportContractDataQuery(Guid ExpertUserId);

/// <summary>A CSV file ready to download.</summary>
public sealed record ContractDataFile(byte[] Content, string FileName, int RecordCount);

/// <summary>
/// E-commerce Law 122/2025 art. 17(2)(đ) and Decree 248/2026 art. 18(2)(đ): the seller downloads the data of
/// the contracts they signed, also for 3 years after their account is suspended. One row per case the expert
/// accepted (the contract is signed at acceptance): the terms frozen at booking, the dates and how the fee
/// split. The client's identity is left out on purpose (Trí 27/12); the platform keeps it and gives it to the
/// authority that asks. Vietnam time; UTF-8 with a BOM so Excel reads Vietnamese.
/// </summary>
public sealed class ExportContractDataHandler(IReviewCaseRepository cases)
    : IQueryHandler<ExportContractDataQuery, ContractDataFile>
{
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    private static readonly string[] Header =
    [
        "Mã case",
        "ID case",
        "Mã dịch vụ",
        "Loại tài liệu",
        "Phiên bản hợp đồng dịch vụ",
        "Phiên bản hợp đồng chuyên gia",
        "Giá (VND)",
        "Phí nền tảng (%)",
        "Hoàn khi giao trễ (%)",
        "Hoàn khi không giao (%)",
        "Ngày đặt",
        "Ngày thanh toán",
        "Ngày nhận",
        "Hạn giao",
        "Ngày giao",
        "Ngày hoàn tất",
        "Trạng thái",
        "Hoàn khách (VND)",
        "Phí nền tảng (VND)",
        "Chuyên gia nhận (VND)",
    ];

    public async Task<ContractDataFile> HandleAsync(
        ExportContractDataQuery query,
        CancellationToken ct
    )
    {
        // ponytail: loads every case of the user, a paged query when an expert has thousands
        var signed = (await cases.ListForUserAsync(query.ExpertUserId, ct))
            .Where(c => c.ExpertUserId == query.ExpertUserId && c.AcceptedAt != null)
            .ToList();
        var csv = new StringBuilder();
        csv.AppendJoin(',', Header).Append("\r\n");
        foreach (var c in signed)
        {
            // Null while the case runs: the split is not known yet
            var split = c.Outcome();
            string[] cells =
            [
                $"RC-{c.Id.ToString()[^8..].ToUpperInvariant()}",
                c.Id.ToString(),
                c.ServiceCode ?? "",
                c.DocumentType ?? "",
                c.AgreedContractVersion ?? "",
                c.ExpertContractVersion ?? "",
                Number(c.Fee),
                Number(c.PlatformFeePct),
                Number(c.LateRefundPct),
                Number(c.NoDeliveryRefundPct),
                Time(c.CreatedAt),
                Time(c.PaidAt),
                Time(c.AcceptedAt),
                Time(c.DeliveryDeadline),
                Time(c.DeliveredAt),
                Time(c.CompletedAt),
                c.Status,
                split is null ? "" : Number(split.ClientRefund),
                split is null ? "" : Number(split.PlatformFee),
                split is null ? "" : Number(split.ExpertAmount),
            ];
            csv.AppendJoin(',', cells.Select(Cell)).Append("\r\n");
        }
        return new(
            [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(csv.ToString())],
            "du-lieu-hop-dong.csv",
            signed.Count
        );
    }

    private static string Number(long value) => value.ToString(CultureInfo.InvariantCulture);

    private static string Time(DateTimeOffset? at) =>
        at?.ToOffset(VietnamOffset).ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture)
        ?? "";

    /// <summary>Quotes when needed and defuses spreadsheet formulas, as billing's payout export does.</summary>
    private static string Cell(string value)
    {
        if (value.Length > 0 && value[0] is '=' or '+' or '-' or '@' or '\t' or '\r')
            value = "'" + value;
        return value.IndexOfAny([',', '"', '\r', '\n']) >= 0
            ? "\"" + value.Replace("\"", "\"\"", StringComparison.Ordinal) + "\""
            : value;
    }
}
