using Amazon.S3;
using Amazon.S3.Model;

namespace Caps.Workflow.Infrastructure.Storage;

/// <summary>Stores generated fixtures and confirms their erasure from a dedicated SeaweedFS bucket.</summary>
public sealed class SyntheticErasureStorage(IAmazonS3 client, string bucket)
{
    /// <summary>Creates the dedicated bucket before a fixture can be populated.</summary>
    public async Task InitializeAsync(CancellationToken ct)
    {
        try
        {
            await client.PutBucketAsync(new PutBucketRequest { BucketName = bucket }, ct);
        }
        catch (AmazonS3Exception exception)
            when (exception.ErrorCode is "BucketAlreadyOwnedByYou" or "BucketAlreadyExists")
        {
            await client.ListObjectsV2Async(
                new ListObjectsV2Request { BucketName = bucket, MaxKeys = 1 },
                ct
            );
        }
    }

    /// <summary>Creates a generated object without accepting arbitrary file content or keys.</summary>
    public async Task PutFixtureAsync(Guid id, CancellationToken ct)
    {
        await using var content = new MemoryStream(
            "Synthetic D03 fixture"u8.ToArray(),
            writable: false
        );
        await client.PutObjectAsync(
            new PutObjectRequest
            {
                BucketName = bucket,
                Key = Key(id),
                InputStream = content,
                ContentType = "application/octet-stream",
                UseChunkEncoding = false,
            },
            ct
        );
    }

    /// <summary>Checks the precise key through a bucket listing, so a missing bucket cannot confirm erasure.</summary>
    public async Task<bool> ExistsAsync(Guid id, CancellationToken ct)
    {
        var key = Key(id);
        var reply = await client.ListObjectsV2Async(
            new ListObjectsV2Request
            {
                BucketName = bucket,
                Prefix = key,
                MaxKeys = 1,
            },
            ct
        );
        return reply.S3Objects?.Any(item => item.Key == key) == true;
    }

    /// <summary>Deletes the fixture object and confirms its absence, with retryable storage failures.</summary>
    public async Task<bool> EraseAndConfirmAsync(Guid id, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            await client.DeleteObjectAsync(bucket, Key(id), timeout.Token);
            return !await ExistsAsync(id, timeout.Token);
        }
        catch (Exception exception)
            when (!ct.IsCancellationRequested
                && exception
                    is Amazon.Runtime.AmazonServiceException
                        or HttpRequestException
                        or IOException
                        or OperationCanceledException
            )
        {
            return false;
        }
    }

    private static string Key(Guid id) => $"d03/{id:N}";
}
