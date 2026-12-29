using Caps.Common.Persistence;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Caps.Expert.Infrastructure.Storage;

/// <summary>
/// Identity images in their own bucket (Storage:IdentityBucket), scanned and encrypted like evidence. Without a
/// file scanner, storing and opening fail closed; deleting always works so cleanup never stalls.
/// </summary>
public sealed class IdentityDocumentStorage : IIdentityDocumentStorage, IDisposable
{
    private readonly S3ObjectStorage store;
    private readonly bool usable;
    public bool ScansUploads => store.ScansUploads;

    public IdentityDocumentStorage(
        IOptions<StorageOptions> options,
        ILogger<S3ObjectStorage> logger,
        ManagedFileScan managedScan,
        ExpertEvidenceProtection protection
    )
    {
        var o = options.Value;
        usable = managedScan.Enabled || o.LocalFileScanPort != null || o.AllowUnscannedIdentity;
        var identity = new StorageOptions
        {
            ServiceUrl = o.ServiceUrl,
            LocalFileScanPort = o.LocalFileScanPort,
            Region = o.Region,
            AccessKey = o.AccessKey,
            SecretKey = o.SecretKey,
            Bucket = o.IdentityBucket,
            CreateBucket = o.CreateBucket,
        };
        store = new S3ObjectStorage(Options.Create(identity), logger, managedScan, protection);
    }

    public Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct) =>
        Ready().PutAsync(key, content, contentType, ct);

    public Task<Stream> OpenAsync(string key, CancellationToken ct) => Ready().OpenAsync(key, ct);

    public Task DeleteAsync(string key, CancellationToken ct) => store.DeleteAsync(key, ct);

    public Task DeleteQuietlyAsync(string key) => store.DeleteQuietlyAsync(key);

    private S3ObjectStorage Ready() =>
        usable ? store : throw ExpertErrors.IdentityStorageUnavailable();

    public void Dispose() => store.Dispose();
}
