using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Caps.Common.Domain;
using Caps.Common.Persistence;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting.Internal;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using ExpertStorage = Caps.Expert.Infrastructure.Storage;
using WorkflowStorage = Caps.Workflow.Infrastructure.Storage;

namespace Caps.Fix05FileMigration;

internal static class Program
{
    private const int MaxBytes = 50 * 1024 * 1024;
    private const string FormatMetadata = "x-amz-meta-caps-file-format";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
    };

    private static async Task<int> Main(string[] args)
    {
        if (
            args is not [("copy" or "verify"), _, _, _]
            || !int.TryParse(args[3], out var batchSize)
            || batchSize is < 1 or > 100
        )
        {
            Console.Error.WriteLine(
                "Usage: Fix05FileMigration copy|verify <manifest.json> <checkpoint.json> <batch-size:1..100>"
            );
            return 2;
        }

        using var cancellation = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) =>
        {
            e.Cancel = true;
            cancellation.Cancel();
        };
        try
        {
            var verifyOnly = args[0] == "verify";
            var manifestPath = Path.GetFullPath(args[1]);
            var checkpointPath = Path.GetFullPath(args[2]);
            ArgumentException.ThrowIfNullOrWhiteSpace(Path.GetDirectoryName(checkpointPath));
            if (
                new[]
                {
                    checkpointPath,
                    checkpointPath + ".next",
                    checkpointPath + ".lock",
                }.Contains(manifestPath, StringComparer.OrdinalIgnoreCase)
            )
            {
                throw new InvalidDataException("Use a separate manifest and checkpoint.");
            }

            var bytes = await ReadJsonBytesAsync(manifestPath, 1024 * 1024, cancellation.Token);
            var manifest =
                JsonSerializer.Deserialize<Manifest>(bytes, Json)
                ?? throw new InvalidDataException();
            var source = LoopbackOrigin(manifest.Source);
            var destination = LoopbackOrigin(manifest.Destination);
            if (
                manifest.FixtureId == Guid.Empty
                || source.Port == destination.Port
                || manifest.ScannerPort is < 1 or > 65535
                || manifest.Files is not { Length: > 0 and <= 1000 }
            )
            {
                throw new InvalidDataException(
                    "A dedicated source, destination and scanner with a bounded fixture inventory are required."
                );
            }

            ValidateFiles(manifest.Files);
            var fingerprint = Convert.ToHexString(SHA256.HashData(bytes));
            await using var lease = new FileStream(
                checkpointPath + ".lock",
                FileMode.OpenOrCreate,
                FileAccess.ReadWrite,
                FileShare.None
            );
            var checkpoint = await ReadCheckpointAsync(
                checkpointPath,
                fingerprint,
                cancellation.Token
            );
            var selected = manifest
                .Files.Where(file =>
                    !checkpoint.Files.TryGetValue(file.Id, out var row)
                    || row.Status != Status.Verified
                    || (verifyOnly && row.VerifiedAt is null)
                )
                .OrderBy(file =>
                    checkpoint.Files.GetValueOrDefault(file.Id)?.CheckedAt
                    ?? DateTimeOffset.MinValue
                )
                .Take(batchSize)
                .ToArray();

            foreach (var group in selected.GroupBy(file => file.Service))
            {
                var service = group.Key;
                var bucket = $"fix05-{manifest.FixtureId:N}-{service}";
                using var run = OpenStore(
                    service,
                    bucket,
                    source,
                    destination,
                    manifest.ScannerPort
                );
                if (!verifyOnly)
                {
                    await EnsureConditionalWritesAsync(
                        run.Target,
                        bucket,
                        manifest.FixtureId,
                        cancellation.Token
                    );
                }

                foreach (var file in group)
                {
                    cancellation.Token.ThrowIfCancellationRequested();
                    var status = await ProcessAsync(run, file, verifyOnly, cancellation.Token);
                    var now = DateTimeOffset.UtcNow;
                    checkpoint.Files[file.Id] = new FileProgress(
                        status,
                        now,
                        verifyOnly && status == Status.Verified ? now : null
                    );
                    await SaveCheckpointAsync(checkpointPath, checkpoint, cancellation.Token);
                    Console.WriteLine($"{file.Id:D} {status}");
                }
            }

            var verified = manifest.Files.Count(file =>
                checkpoint.Files.TryGetValue(file.Id, out var row)
                && row.Status == Status.Verified
                && (!verifyOnly || row.VerifiedAt is not null)
            );
            Console.WriteLine(
                $"{verified}/{manifest.Files.Length} files {(verifyOnly ? "reconciled" : "verified during copy")}."
            );
            return verified == manifest.Files.Length ? 0 : 3;
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
            Console.Error.WriteLine("Stopped. Resume using the same manifest and checkpoint.");
            return 3;
        }
        catch (Exception error)
            when (error
                    is IOException
                        or InvalidDataException
                        or UnauthorizedAccessException
                        or AmazonS3Exception
                        or JsonException
                        or ArgumentException
                        or AppException
            )
        {
            Console.Error.WriteLine(
                error is InvalidDataException ? error.Message : error.GetType().Name
            );
            return 1;
        }
    }

    private static async Task<Status> ProcessAsync(
        Store run,
        LegacyFile file,
        bool verifyOnly,
        CancellationToken ct
    )
    {
        byte[] content;
        try
        {
            using var source = await run.Source.GetObjectAsync(
                new GetObjectRequest
                {
                    BucketName = run.Bucket,
                    Key = file.Key,
                    EtagToMatch = $"\"{file.ETag}\"",
                    VersionId = file.SourceVersionId,
                },
                ct
            );
            if (
                !string.Equals(
                    source.ETag?.Trim('"'),
                    file.ETag,
                    StringComparison.OrdinalIgnoreCase
                ) || (file.SourceVersionId is not null && file.SourceVersionId != source.VersionId)
            )
            {
                return Status.SourceChanged;
            }
            if (!string.IsNullOrEmpty(source.Metadata[FormatMetadata]))
                return Status.SourceAlreadyProtected;
            if (source.ContentLength != file.Length)
                return Status.SourceChanged;

            content = new byte[file.Length];
            await source.ResponseStream.ReadExactlyAsync(content, ct);
            if (
                await source.ResponseStream.ReadAsync(new byte[1], ct) != 0
                || !Matches(content, file)
            )
            {
                return Status.SourceChanged;
            }
            if (
                content.AsSpan().StartsWith("CAPS-WORKFLOW-OBJECT-V1\0"u8)
                || content.AsSpan().StartsWith("CAPS-EXPERT-EVIDENCE-V1\0"u8)
            )
            {
                return Status.SourceAlreadyProtected;
            }
        }
        catch (AmazonS3Exception error) when (error.StatusCode == HttpStatusCode.NotFound)
        {
            return Status.SourceMissing;
        }
        catch (AmazonS3Exception error) when (error.StatusCode == HttpStatusCode.PreconditionFailed)
        {
            return Status.SourceChanged;
        }
        catch (Exception error)
            when (error is AmazonServiceException or IOException or HttpRequestException)
        {
            Console.Error.WriteLine(
                error is AmazonS3Exception s3
                    ? $"Source read failed: HTTP {(int)s3.StatusCode}, {s3.ErrorCode}."
                    : $"Source read failed: {error.GetType().Name}."
            );
            return Status.SourceUnavailable;
        }

        try
        {
            var existing = await VerifyDestinationAsync(run, file, ct);
            if (existing == Status.Verified)
                return await ConfirmSourceAsync(run, file, ct);
            if (existing != Status.DestinationMissing || verifyOnly)
                return existing;
            try
            {
                await run.PutIfAbsent(file.Key, content, ct);
            }
            catch (AmazonS3Exception error)
                when (error.StatusCode
                        is HttpStatusCode.PreconditionFailed
                            or HttpStatusCode.Conflict
                )
            {
                // A concurrent copy can only succeed if its protected bytes verify.
            }
            var verified = await VerifyDestinationAsync(run, file, ct);
            return verified == Status.Verified ? await ConfirmSourceAsync(run, file, ct) : verified;
        }
        catch (AppException error) when (error.Code == "FILE_SCAN_REJECTED")
        {
            return Status.ScanRejected;
        }
        catch (Exception error)
            when (error
                    is AmazonServiceException
                        or AppException
                        or IOException
                        or HttpRequestException
            )
        {
            return Status.DestinationUnavailable;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(content);
        }
    }

    private static async Task<Status> ConfirmSourceAsync(
        Store run,
        LegacyFile file,
        CancellationToken ct
    )
    {
        try
        {
            var current = await run.Source.GetObjectMetadataAsync(
                new GetObjectMetadataRequest
                {
                    BucketName = run.Bucket,
                    Key = file.Key,
                    EtagToMatch = $"\"{file.ETag}\"",
                    VersionId = file.SourceVersionId,
                },
                ct
            );
            return
                string.Equals(
                    current.ETag?.Trim('"'),
                    file.ETag,
                    StringComparison.OrdinalIgnoreCase
                ) && (file.SourceVersionId is null || file.SourceVersionId == current.VersionId)
                ? Status.Verified
                : Status.SourceChanged;
        }
        catch (AmazonS3Exception error)
            when (error.StatusCode is HttpStatusCode.PreconditionFailed or HttpStatusCode.NotFound)
        {
            return error.StatusCode == HttpStatusCode.NotFound
                ? Status.SourceMissing
                : Status.SourceChanged;
        }
        catch (Exception error)
            when (error is AmazonServiceException or IOException or HttpRequestException)
        {
            return Status.SourceUnavailable;
        }
    }

    private static async Task<Status> VerifyDestinationAsync(
        Store run,
        LegacyFile file,
        CancellationToken ct
    )
    {
        try
        {
            await using var decrypted = await run.Open(file.Key, ct);
            var hash = await SHA256.HashDataAsync(decrypted, ct);
            return
                decrypted.Position == file.Length
                && CryptographicOperations.FixedTimeEquals(hash, Convert.FromHexString(file.Sha256))
                ? Status.Verified
                : Status.DestinationMismatch;
        }
        catch (AmazonS3Exception error) when (error.StatusCode == HttpStatusCode.NotFound)
        {
            return Status.DestinationMissing;
        }
    }

    private static async Task EnsureConditionalWritesAsync(
        IAmazonS3 client,
        string bucket,
        Guid fixtureId,
        CancellationToken ct
    )
    {
        var key = $"fix05-capability/{fixtureId:N}";
        async Task<bool> TryWriteAsync()
        {
            await using var input = new MemoryStream(
                "FIX-05 conditional write probe"u8.ToArray(),
                writable: false
            );
            try
            {
                await client.PutObjectAsync(
                    new PutObjectRequest
                    {
                        BucketName = bucket,
                        Key = key,
                        IfNoneMatch = "*",
                        InputStream = input,
                    },
                    ct
                );
                return true;
            }
            catch (AmazonS3Exception error)
                when (error.StatusCode == HttpStatusCode.PreconditionFailed)
            {
                return false;
            }
        }

        _ = await TryWriteAsync();
        if (await TryWriteAsync())
        {
            throw new InvalidDataException(
                "The destination did not enforce conditional creation; no document files were written to it."
            );
        }
    }

    private static bool Matches(byte[] content, LegacyFile file) =>
        CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(content),
            Convert.FromHexString(file.Sha256)
        );

    private static Uri LoopbackOrigin(string value)
    {
        if (
            !Uri.TryCreate(value, UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttp
            || uri.Host != "127.0.0.1"
            || uri.AbsolutePath != "/"
            || uri.UserInfo.Length != 0
            || uri.Query.Length != 0
            || uri.Fragment.Length != 0
        )
        {
            throw new InvalidDataException(
                "Use numeric HTTP loopback origins for the isolated fixture."
            );
        }
        return uri;
    }

    private static void ValidateFiles(LegacyFile[] files)
    {
        var ids = new HashSet<Guid>();
        var keys = new HashSet<(string Service, string Key)>();
        foreach (var file in files)
        {
            if (
                file is null
                || file.Id == Guid.Empty
                || !ids.Add(file.Id)
                || !keys.Add((file.Service, file.Key))
                || file.Length is < 1 or > MaxBytes
                || file.Sha256 is not { Length: 64 }
                || !file.Sha256.All(Uri.IsHexDigit)
                || file.ETag is not { Length: >= 32 and <= 48 }
                || !file.ETag.All(c => Uri.IsHexDigit(c) || c == '-')
                || !ValidKey(file.Service, file.Key)
            )
            {
                throw new InvalidDataException(
                    "The manifest contains an invalid or duplicate fixture entry."
                );
            }
        }
    }

    private static bool ValidKey(string service, string key)
    {
        var parts = key?.Split('/') ?? [];
        return (service, parts) switch
        {
            ("workflow", ["documents" or "review-cases", var parent, var item]) =>
                Guid.TryParseExact(parent, "D", out _) && Guid.TryParseExact(item, "D", out _),
            ("workflow", ["review-cases", var parent, "previews", var source, var image]) =>
                Guid.TryParseExact(parent, "D", out _)
                    && Guid.TryParseExact(source, "N", out _)
                    && image.EndsWith(".png", StringComparison.Ordinal)
                    && Guid.TryParseExact(image[..^4], "N", out _),
            ("workflow", ["templates", var template, var version, var item]) => Guid.TryParseExact(
                template,
                "D",
                out _
            )
                && Guid.TryParseExact(version, "D", out _)
                && item.EndsWith(".docx", StringComparison.Ordinal)
                && Guid.TryParseExact(item[..^5], "D", out _),
            ("expert", ["experts", var owner, var application, var item]) => Guid.TryParseExact(
                owner,
                "D",
                out _
            )
                && Guid.TryParseExact(application, "D", out _)
                && Guid.TryParseExact(item, "D", out _),
            ("expert", ["experts", var owner, "qualifications", var qualification, var item]) =>
                Guid.TryParseExact(owner, "D", out _)
                    && Guid.TryParseExact(qualification, "D", out _)
                    && Guid.TryParseExact(item, "D", out _),
            _ => false,
        };
    }

    private static async Task<Checkpoint> ReadCheckpointAsync(
        string path,
        string fingerprint,
        CancellationToken ct
    )
    {
        if (!File.Exists(path))
            return new Checkpoint(fingerprint, []);
        var checkpoint = JsonSerializer.Deserialize<Checkpoint>(
            await ReadJsonBytesAsync(path, 1024 * 1024, ct),
            Json
        );
        return checkpoint?.ManifestSha256 == fingerprint
            ? checkpoint
            : throw new InvalidDataException("The checkpoint belongs to another manifest.");
    }

    private static async Task<byte[]> ReadJsonBytesAsync(
        string path,
        int maxLength,
        CancellationToken ct
    )
    {
        await using var stream = File.OpenRead(path);
        if (stream.Length is <= 0 || stream.Length > maxLength)
            throw new InvalidDataException("Invalid JSON file size.");

        var bytes = new byte[(int)stream.Length];
        await stream.ReadExactlyAsync(bytes, ct);
        if (await stream.ReadAsync(new byte[1], ct) != 0)
            throw new InvalidDataException("The JSON file changed while being read.");
        return bytes;
    }

    private static async Task SaveCheckpointAsync(
        string path,
        Checkpoint checkpoint,
        CancellationToken ct
    )
    {
        var temp = path + ".next";
        await using (
            var stream = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None)
        )
        {
            await JsonSerializer.SerializeAsync(stream, checkpoint, Json, ct);
            stream.Flush(flushToDisk: true);
        }
        File.Move(temp, path, overwrite: true);
    }

    private static Store OpenStore(
        string service,
        string bucket,
        Uri source,
        Uri destination,
        int scannerPort
    )
    {
        var prefix = $"FIX05_{service.ToUpperInvariant()}_";
        var sourceAccess = Required(prefix + "SOURCE_ACCESS_KEY");
        var sourceSecret = Required(prefix + "SOURCE_SECRET_KEY");
        var access = Required(prefix + "TARGET_ACCESS_KEY");
        var secret = Required(prefix + "TARGET_SECRET_KEY");
        var keyRing = Required(prefix + "KEY_RING_PATH");
        if (!Path.IsPathFullyQualified(keyRing) || sourceAccess == access || sourceSecret == secret)
        {
            throw new InvalidDataException(
                "Supply an isolated key ring and distinct reader and writer credentials."
            );
        }

        var section = service == "workflow" ? "ContentProtection" : "EvidenceProtection";
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    [$"{section}:KeyRingPath"] = keyRing,
                    [$"{section}:CertificatePath"] = Environment.GetEnvironmentVariable(
                        prefix + "CERTIFICATE_PATH"
                    ),
                    [$"{section}:CertificatePassword"] = Environment.GetEnvironmentVariable(
                        prefix + "CERTIFICATE_PASSWORD"
                    ),
                }
            )
            .Build();
        var environment = new HostingEnvironment { EnvironmentName = "Development" };
        var scan = new ManagedFileScan(configuration, service, "");
        var sourceClient = CreateClient(source, sourceAccess, sourceSecret);
        var targetClient = CreateClient(destination, access, secret);

        if (service == "workflow")
        {
            var store = new WorkflowStorage.S3ObjectStorage(
                Options.Create(
                    new WorkflowStorage.StorageOptions
                    {
                        ServiceUrl = destination.AbsoluteUri,
                        Bucket = bucket,
                        AccessKey = access,
                        SecretKey = secret,
                        LocalFileScanPort = scannerPort,
                    }
                ),
                NullLogger<WorkflowStorage.S3ObjectStorage>.Instance,
                scan,
                WorkflowContentProtection.FromConfiguration(configuration, environment)
            );
            return new Store(
                bucket,
                sourceClient,
                targetClient,
                store,
                scan,
                store.OpenAsync,
                store.PutIfAbsentAsync
            );
        }

        var expertStore = new ExpertStorage.S3ObjectStorage(
            Options.Create(
                new ExpertStorage.StorageOptions
                {
                    ServiceUrl = destination.AbsoluteUri,
                    Bucket = bucket,
                    AccessKey = access,
                    SecretKey = secret,
                    LocalFileScanPort = scannerPort,
                }
            ),
            NullLogger<ExpertStorage.S3ObjectStorage>.Instance,
            scan,
            ExpertStorage.ExpertEvidenceProtection.FromConfiguration(configuration, environment)
        );
        return new Store(
            bucket,
            sourceClient,
            targetClient,
            expertStore,
            scan,
            expertStore.OpenAsync,
            expertStore.PutIfAbsentAsync
        );
    }

    private static AmazonS3Client CreateClient(Uri origin, string access, string secret) =>
        new(
            new BasicAWSCredentials(access, secret),
            new AmazonS3Config
            {
                ServiceURL = origin.AbsoluteUri,
                ForcePathStyle = true,
                AuthenticationRegion = "us-east-1",
                RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
                ResponseChecksumValidation = ResponseChecksumValidation.WHEN_REQUIRED,
            }
        );

    private static string Required(string name) =>
        Environment.GetEnvironmentVariable(name) is { Length: > 0 } value
            ? value
            : throw new InvalidDataException($"Missing fixture setting {name}.");

    [JsonConverter(typeof(JsonStringEnumConverter<Status>))]
    private enum Status
    {
        Verified,
        SourceMissing,
        SourceChanged,
        SourceAlreadyProtected,
        SourceUnavailable,
        DestinationMissing,
        DestinationMismatch,
        DestinationUnavailable,
        ScanRejected,
    }

    private sealed record Manifest(
        Guid FixtureId,
        string Source,
        string Destination,
        int ScannerPort,
        LegacyFile[] Files
    );

    private sealed record LegacyFile(
        Guid Id,
        string Service,
        string Key,
        int Length,
        string Sha256,
        string ETag,
        string? SourceVersionId
    );

    private sealed record Checkpoint(string ManifestSha256, Dictionary<Guid, FileProgress> Files);

    private sealed record FileProgress(
        Status Status,
        DateTimeOffset CheckedAt,
        DateTimeOffset? VerifiedAt
    );

    private sealed record Store(
        string Bucket,
        IAmazonS3 Source,
        IAmazonS3 Target,
        IDisposable Adapter,
        IDisposable Scan,
        Func<string, CancellationToken, Task<Stream>> Open,
        Func<string, byte[], CancellationToken, Task> PutIfAbsent
    ) : IDisposable
    {
        public void Dispose()
        {
            Adapter.Dispose();
            Scan.Dispose();
            Source.Dispose();
            Target.Dispose();
        }
    }
}
