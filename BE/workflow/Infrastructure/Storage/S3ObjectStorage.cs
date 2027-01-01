using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Caps.Common.Persistence;
using Caps.Common.Security;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Caps.Workflow.Infrastructure.Storage;

/// <summary>S3-compatible storage settings ("Storage" section); SeaweedFS in development.</summary>
public sealed class StorageOptions
{
    /// <summary>S3 endpoint (SeaweedFS in dev). Leave empty to use real AWS S3 by Region.</summary>
    public string? ServiceUrl { get; set; }
    public int? LocalFileScanPort { get; set; }
    public string Region { get; set; } = "us-east-1";
    public string AccessKey { get; set; } = "";
    public string SecretKey { get; set; } = "";
    public string Bucket { get; set; } = "caps-review-attachments";

    /// <summary>Create the bucket if missing (enable in dev only).</summary>
    public bool CreateBucket { get; set; }
}

// ponytail: copy of the expert service's adapter; move both to common/Storage once the team agrees
public sealed class S3ObjectStorage : IObjectStorage, IDisposable
{
    private readonly AmazonS3Client client;
    private readonly StorageOptions o;
    private readonly StoredFileScan? fileScan;
    private readonly ManagedFileScan managedScan;
    public bool ScansUploads => managedScan.Enabled || fileScan != null;
    private readonly WorkflowContentProtection protection;
    private readonly SemaphoreSlim bucketLock = new(1, 1);
    private bool bucketReady;

    private readonly ILogger<S3ObjectStorage> logger;

    public S3ObjectStorage(
        IOptions<StorageOptions> options,
        ILogger<S3ObjectStorage> logger,
        ManagedFileScan managedScan,
        WorkflowContentProtection protection
    )
    {
        this.logger = logger;
        this.managedScan = managedScan;
        this.protection = protection;
        o = options.Value;
        fileScan = o.LocalFileScanPort is { } port ? new StoredFileScan(port) : null;
        var config = new AmazonS3Config
        {
            // Self-hosted S3 supports neither virtual-host buckets nor the new default checksums of SDK v4.
            ForcePathStyle = true,
            RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
            ResponseChecksumValidation = ResponseChecksumValidation.WHEN_REQUIRED,
            AuthenticationRegion = o.Region,
        };
        if (!string.IsNullOrEmpty(o.ServiceUrl))
            config.ServiceURL = o.ServiceUrl;
        else
            config.RegionEndpoint = Amazon.RegionEndpoint.GetBySystemName(o.Region);
        client = new AmazonS3Client(new BasicAWSCredentials(o.AccessKey, o.SecretKey), config);
    }

    private async Task EnsureBucket(CancellationToken ct)
    {
        if (bucketReady || !o.CreateBucket)
            return;
        await bucketLock.WaitAsync(ct);
        try
        {
            if (bucketReady)
                return;
            try
            {
                await client.PutBucketAsync(new PutBucketRequest { BucketName = o.Bucket }, ct);
            }
            catch (AmazonS3Exception e)
                when (e.ErrorCode is "BucketAlreadyOwnedByYou" or "BucketAlreadyExists") { }
            bucketReady = true;
        }
        finally
        {
            bucketLock.Release();
        }
    }

    public Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct) =>
        PutObjectAsync(key, content, ifNoneMatch: null, ct);

    /// <summary>Scans and protects a legacy copy without replacing an object at the destination.</summary>
    public Task PutIfAbsentAsync(string key, byte[] content, CancellationToken ct) =>
        PutObjectAsync(key, content, ifNoneMatch: "*", ct);

    private async Task PutObjectAsync(
        string key,
        byte[] content,
        string? ifNoneMatch,
        CancellationToken ct
    )
    {
        StoredFileScan.CheckSize(content.Length);
        string? verdict = null;
        if (managedScan.Enabled || fileScan is not null)
        {
            content = content.ToArray();
            if (managedScan.Enabled)
            {
                await managedScan.ScanUploadAsync(key, content, ct);
            }
            else
            {
                verdict = await fileScan!.ScanAsync(content, ct);
            }
        }
        await EnsureBucket(ct);
        await using var input = new MemoryStream(
            protection.ProtectFile(content, o.Bucket, key),
            writable: false
        );
        var request = new PutObjectRequest
        {
            BucketName = o.Bucket,
            Key = key,
            InputStream = input,
            ContentType = "application/octet-stream",
            UseChunkEncoding = false,
            IfNoneMatch = ifNoneMatch,
        };
        request.Metadata[WorkflowContentProtection.FileFormatMetadata] =
            WorkflowContentProtection.FileFormatVersion;
        if (verdict is not null)
        {
            request.Metadata[StoredFileScan.MetadataKey] = verdict;
        }
        await client.PutObjectAsync(request, ct);
    }

    public async Task<Stream> OpenAsync(string key, CancellationToken ct)
    {
        await EnsureBucket(ct);
        using var response = await client.GetObjectAsync(o.Bucket, key, ct);
        var plaintext = await ReadProtectedObjectAsync(key, response, ct);
        if (!managedScan.Enabled && fileScan is null)
        {
            return plaintext;
        }
        await using var scannedInput = plaintext;
        return managedScan.Enabled
            ? await managedScan.OpenAsync(key, scannedInput, ct)
            : await fileScan!.VerifyAsync(
                scannedInput,
                response.Metadata[StoredFileScan.MetadataKey],
                ct
            );
    }

    internal async Task<Stream> CheckArchivedAsync(string key, byte[] bytes, CancellationToken ct)
    {
        if (managedScan.Enabled)
        {
            await using var stream = new MemoryStream(bytes, writable: false);
            return await managedScan.OpenAsync(key, stream, ct);
        }
        if (fileScan is not null)
            await fileScan.ScanAsync(bytes, ct);
        return new MemoryStream(bytes, writable: false);
    }

    internal async Task<Stream> OpenForBackfillAsync(string key, CancellationToken ct)
    {
        await EnsureBucket(ct);
        using var response = await client.GetObjectAsync(o.Bucket, key, ct);
        return await ReadProtectedObjectAsync(key, response, ct);
    }

    private Task<Stream> ReadProtectedObjectAsync(
        string key,
        GetObjectResponse response,
        CancellationToken ct
    ) =>
        protection.ReadFileAsync(
            response.ResponseStream,
            response.ContentLength,
            response.Metadata[WorkflowContentProtection.FileFormatMetadata],
            o.Bucket,
            key,
            ReviewAttachment.MaxBytes,
            ct
        );

    public async Task DeleteQuietlyAsync(string key)
    {
        try
        {
            await EnsureBucket(CancellationToken.None);
            await client.DeleteObjectAsync(o.Bucket, key, CancellationToken.None);
        }
        catch (Exception e)
        {
            // An orphaned file only wastes space and leaks nothing; log it for later cleanup.
            logger.LogWarning(
                "Could not delete orphan attachment ({ExceptionType})",
                e.GetType().Name
            );
        }
    }

    internal async Task<IReadOnlyList<string>?> ListErasureObjectsAsync(
        string prefix,
        CancellationToken ct
    )
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));
        var keys = new List<string>();
        string? continuation = null;
        try
        {
            do
            {
                var page = await client.ListObjectsV2Async(
                    new ListObjectsV2Request
                    {
                        BucketName = o.Bucket,
                        Prefix = prefix,
                        ContinuationToken = continuation,
                    },
                    timeout.Token
                );
                keys.AddRange((page.S3Objects ?? []).Select(item => item.Key));
                if (page.IsTruncated == true && string.IsNullOrEmpty(page.NextContinuationToken))
                    return null;
                continuation = page.IsTruncated == true ? page.NextContinuationToken : null;
            } while (continuation is not null);
            return keys;
        }
        catch (Exception exception)
            when (!ct.IsCancellationRequested
                && exception
                    is AmazonServiceException
                        or HttpRequestException
                        or IOException
                        or OperationCanceledException
            )
        {
            return null;
        }
    }

    /// <summary>Deletes an object and checks its absence without requiring local bucket listing rights.</summary>
    public async Task<bool> EraseAndConfirmAsync(string key, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            await client.DeleteObjectAsync(o.Bucket, key, timeout.Token);
            if (Uri.TryCreate(o.ServiceUrl, UriKind.Absolute, out var endpoint) && endpoint.IsLoopback)
            {
                try
                {
                    await client.GetObjectMetadataAsync(o.Bucket, key, timeout.Token);
                    return false;
                }
                catch (AmazonS3Exception error)
                    when (error.StatusCode == System.Net.HttpStatusCode.NotFound
                        && error.ErrorCode is "NotFound" or "NoSuchKey")
                {
                    return true;
                }
            }
            var result = await client.ListObjectsV2Async(
                new ListObjectsV2Request
                {
                    BucketName = o.Bucket,
                    Prefix = key,
                    MaxKeys = 1,
                },
                timeout.Token
            );
            return result.S3Objects?.Any(item => item.Key == key) != true;
        }
        catch (Exception exception)
            when (!ct.IsCancellationRequested
                && exception
                    is AmazonServiceException
                        or HttpRequestException
                        or IOException
                        or OperationCanceledException
            )
        {
            return false;
        }
    }

    public void Dispose()
    {
        fileScan?.Dispose();
        client.Dispose();
        bucketLock.Dispose();
    }
}
