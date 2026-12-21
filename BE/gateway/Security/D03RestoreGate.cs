using System.Security.Cryptography;
using System.Text.Json;

namespace Caps.Gateway.Security;

internal static class D03RestoreGate
{
    private const int MaxReceiptBytes = 4096;

    internal static void UseD03RestoreGate(this WebApplication app)
    {
        var config = app.Configuration.GetSection("D03Restore");
        if (!config.GetValue<bool>("Enabled"))
            return;

        var receiptPath = config["ReceiptPath"];
        var manifestPath = config["DecisionManifestPath"];
        var manifestHash = config["DecisionManifestSha256"];
        if (
            !app.Environment.IsDevelopment()
            || string.IsNullOrWhiteSpace(receiptPath)
            || !Path.IsPathFullyQualified(receiptPath)
            || string.IsNullOrWhiteSpace(manifestPath)
            || !Path.IsPathFullyQualified(manifestPath)
            || string.Equals(
                Path.GetFullPath(receiptPath),
                Path.GetFullPath(manifestPath),
                StringComparison.OrdinalIgnoreCase
            )
            || !IsSha256(manifestHash)
            || !Guid.TryParse(config["RecoveryId"], out var recoveryId)
            || recoveryId == Guid.Empty
        )
        {
            throw new InvalidOperationException(
                "The D03 gate requires an isolated development recovery and a pinned decision manifest."
            );
        }

        app.Use(next =>
            async context =>
            {
                var request = context.Request;
                var liveness =
                    request.Path == "/healthz"
                    && (HttpMethods.IsGet(request.Method) || HttpMethods.IsHead(request.Method));
                if (
                    liveness
                    || await IsReadyAsync(
                        receiptPath,
                        manifestPath,
                        manifestHash!,
                        recoveryId,
                        context.RequestAborted
                    )
                )
                {
                    await next(context);
                    return;
                }

                context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                context.Response.Headers.CacheControl = "no-store";
                await context.Response.WriteAsJsonAsync(
                    new
                    {
                        code = "D03_RESTORE_QUARANTINED",
                        message = "Restore verification is incomplete.",
                    },
                    context.RequestAborted
                );
            }
        );
    }

    private static async Task<bool> IsReadyAsync(
        string receiptPath,
        string manifestPath,
        string manifestHash,
        Guid recoveryId,
        CancellationToken ct
    )
    {
        try
        {
            await using var receipt = new FileStream(
                receiptPath,
                FileMode.Open,
                FileAccess.Read,
                FileShare.Read | FileShare.Delete,
                bufferSize: 4096,
                useAsync: true
            );
            if (receipt.Length is 0 or > MaxReceiptBytes)
                return false;

            var verified = await JsonSerializer.DeserializeAsync<VerificationReceipt>(
                receipt,
                cancellationToken: ct
            );
            if (
                verified is null
                || verified.RecoveryId != recoveryId
                || !string.Equals(
                    verified.DecisionManifestSha256,
                    manifestHash,
                    StringComparison.OrdinalIgnoreCase
                )
                || !verified.ErasureVerified
                || !verified.HoldsVerified
                || !verified.RevocationsVerified
            )
            {
                return false;
            }

            await using var manifest = new FileStream(
                manifestPath,
                FileMode.Open,
                FileAccess.Read,
                FileShare.Read,
                4096,
                useAsync: true
            );
            if (manifest.Length is 0 or > MaxReceiptBytes)
                return false;

            var bytes = new byte[(int)manifest.Length];
            await manifest.ReadExactlyAsync(bytes, ct);
            var actual = SHA256.HashData(bytes);
            if (
                !CryptographicOperations.FixedTimeEquals(
                    actual,
                    Convert.FromHexString(manifestHash)
                )
            )
            {
                return false;
            }

            var decisions = JsonSerializer.Deserialize<DecisionManifest>(bytes);
            return decisions is not null
                && decisions.RecoveryId == recoveryId
                && IsSha256(decisions.JournalSha256)
                && IsSha256(decisions.RevocationsSha256);
        }
        catch (Exception exception)
            when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            return false;
        }
    }

    private static bool IsSha256(string? hash) =>
        hash is { Length: 64 } && hash.All(Uri.IsHexDigit);

    private sealed record DecisionManifest(
        Guid RecoveryId,
        string JournalSha256,
        string RevocationsSha256
    );

    private sealed record VerificationReceipt(
        Guid RecoveryId,
        string DecisionManifestSha256,
        bool ErasureVerified,
        bool HoldsVerified,
        bool RevocationsVerified
    );
}
