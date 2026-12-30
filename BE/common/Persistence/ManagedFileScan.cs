using System.Security.Cryptography;
using Caps.Common.Domain;
using Caps.Common.Security;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace Caps.Common.Persistence;

/// <summary>Uses a service-owned verdict ledger and an independently published scanner generation.</summary>
public sealed class ManagedFileScan(IConfiguration config, string schema, string inventory)
    : IDisposable
{
    private const int MaxBytes = 50 * 1024 * 1024;
    private readonly string? manifestPath = config["Storage:FileScanManifest"];
    private readonly string? connection = config.GetConnectionString("Postgres");
    private readonly SemaphoreSlim scans = new(1, 1);
    private readonly SemaphoreSlim reads = new(1, 1);

    public bool Enabled => !string.IsNullOrWhiteSpace(manifestPath);

    public async Task ScanUploadAsync(string key, byte[] ownedBytes, CancellationToken ct) =>
        await ScanAsync(key, ownedBytes, ct);

    public async Task<Stream> OpenAsync(string key, Stream source, CancellationToken ct)
    {
        if (!reads.Wait(0, ct))
        {
            throw FileScanManifest.Unavailable();
        }
        try
        {
            var manifest = FileScanManifest.Read(manifestPath!);
            var bytes = await ReadBoundedAsync(source, ct);
            var digest = Convert.ToHexString(SHA256.HashData(bytes));
            if (
                !await Ledger().IsReadyAsync(key, digest, manifest.MinimumGeneration, ct)
                || FileScanManifest.Read(manifestPath!).MinimumGeneration
                    != manifest.MinimumGeneration
            )
            {
                throw new AppException(
                    ErrorType.Forbidden,
                    "FILE_SCAN_NOT_READY",
                    "The file has no matching security check."
                );
            }
            return new MemoryStream(bytes, writable: false);
        }
        catch (NpgsqlException)
        {
            throw FileScanManifest.Unavailable();
        }
        finally
        {
            reads.Release();
        }
    }

    private async Task ScanAsync(string key, byte[] bytes, CancellationToken ct)
    {
        if (!scans.Wait(0, ct))
        {
            throw FileScanManifest.Unavailable();
        }
        try
        {
            var manifest = FileScanManifest.Read(manifestPath!);
            try
            {
                await ScanVersionAsync(key, bytes, manifest, ct);
            }
            catch (AppException error) when (error.Code == "FILE_SCAN_UNAVAILABLE")
            {
                ct.ThrowIfCancellationRequested();
                var current = FileScanManifest.Read(manifestPath!);
                if (
                    current.Generation <= manifest.Generation
                    || current.MinimumGeneration < manifest.MinimumGeneration
                    || current.PublishedAt < manifest.PublishedAt
                    || current.Port != manifest.Port
                    || current.EngineVersion == manifest.EngineVersion
                )
                {
                    throw;
                }

                // Retry once with the independently verified generation, never reuse a verdict.
                await ScanVersionAsync(key, bytes, current, ct);
            }
        }
        catch (NpgsqlException)
        {
            throw FileScanManifest.Unavailable();
        }
        finally
        {
            scans.Release();
        }
    }

    private async Task ScanVersionAsync(
        string key,
        byte[] bytes,
        FileScanManifest manifest,
        CancellationToken ct
    )
    {
        manifest.RequireFresh();
        using var scanner = new StoredFileScan(manifest.Port, manifest.EngineVersion);
        string digest;
        try
        {
            digest = await scanner.ScanAsync(bytes, ct);
        }
        catch (AppException error) when (error.Code == "FILE_SCAN_REJECTED")
        {
            await Ledger()
                .RecordAsync(key, Convert.ToHexString(SHA256.HashData(bytes)), manifest, false, ct);
            throw;
        }
        if (FileScanManifest.Read(manifestPath!) != manifest)
        {
            throw FileScanManifest.Unavailable();
        }
        if (!await Ledger().RecordAsync(key, digest, manifest, true, ct))
        {
            throw new AppException(
                ErrorType.Validation,
                "FILE_SCAN_REJECTED",
                "The file did not pass security checks."
            );
        }
    }

    private FileScanLedger Ledger() =>
        new(connection ?? throw FileScanManifest.Unavailable(), schema, inventory);

    public void Dispose()
    {
        scans.Dispose();
        reads.Dispose();
    }

    private static async Task<byte[]> ReadBoundedAsync(Stream source, CancellationToken ct)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(30));
        await using var output = new MemoryStream();
        var chunk = new byte[65536];
        try
        {
            while (true)
            {
                var count = await source.ReadAsync(
                    chunk.AsMemory(0, (int)Math.Min(chunk.Length, MaxBytes - output.Length + 1)),
                    deadline.Token
                );
                if (output.Length + count > MaxBytes || (count == 0 && output.Length == 0))
                {
                    throw new AppException(
                        ErrorType.Validation,
                        "FILE_SCAN_LIMIT",
                        "The file exceeds the supported scan limits."
                    );
                }
                if (count == 0)
                {
                    return output.ToArray();
                }
                output.Write(chunk, 0, count);
            }
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw FileScanManifest.Unavailable();
        }
    }

    public static void AddBackfill<TStorage>(
        IServiceCollection services,
        Func<TStorage, string, CancellationToken, Task<Stream>> open
    )
        where TStorage : class
    {
        services.AddHostedService(sp => new BackfillWorker(
            sp,
            sp.GetRequiredService<IConfiguration>(),
            sp.GetRequiredService<ILogger<BackfillWorker>>(),
            (key, ct) => open(sp.GetRequiredService<TStorage>(), key, ct)
        ));
    }

    private sealed class BackfillWorker(
        IServiceProvider services,
        IConfiguration config,
        ILogger<BackfillWorker> log,
        Func<string, CancellationToken, Task<Stream>> open
    ) : BackgroundService
    {
        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            var inventoryOnly = config.GetValue<bool>("Storage:FileScanInventoryOnly");
            if (!inventoryOnly && !config.GetValue<bool>("Storage:FileScanBackfill"))
            {
                return;
            }
            var scan = services.GetRequiredService<ManagedFileScan>();
            if (inventoryOnly)
            {
                try
                {
                    var count = await scan.Ledger().CountReferencesAsync(stoppingToken);
                    log.LogInformation(
                        "File scan inventory found {FileCount} referenced objects.",
                        count
                    );
                }
                catch (Exception) when (!stoppingToken.IsCancellationRequested)
                {
                    log.LogWarning("File scan inventory could not count referenced objects.");
                }
                return;
            }
            if (!scan.Enabled)
            {
                log.LogWarning("File scan backfill requires a scanner manifest.");
                return;
            }
            var after = "";
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    var manifest = FileScanManifest.Read(scan.manifestPath!);
                    manifest.RequireFresh();
                    var ledger = scan.Ledger();
                    await using var lease = await ledger.TryAcquireBackfillAsync(stoppingToken);
                    if (lease is null)
                    {
                        await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
                        continue;
                    }
                    var keys = await ledger.GetBatchAsync(manifest, after, 8, stoppingToken);
                    foreach (var key in keys)
                    {
                        try
                        {
                            await using var stream = await open(key, stoppingToken);
                            await scan.ScanAsync(
                                key,
                                await ReadBoundedAsync(stream, stoppingToken),
                                stoppingToken
                            );
                        }
                        catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                        {
                            if (
                                ex
                                is not AppException
                                {
                                    Code: "FILE_SCAN_REJECTED" or "FILE_SCAN_UNAVAILABLE"
                                }
                            )
                            {
                                await scan.Ledger().RecordErrorAsync(key, manifest, stoppingToken);
                                log.LogWarning("File scan backfill item could not be verified.");
                            }
                        }
                        after = key;
                        await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
                    }
                    if (keys.Length == 0)
                    {
                        after = "";
                    }
                    await Task.Delay(
                        TimeSpan.FromSeconds(keys.Length == 0 ? 30 : 1),
                        stoppingToken
                    );
                }
                catch (Exception) when (!stoppingToken.IsCancellationRequested)
                {
                    log.LogWarning("File scan backfill paused due to an unavailable dependency.");
                    await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken);
                }
            }
        }
    }
}
