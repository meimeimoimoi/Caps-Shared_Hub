namespace Caps.Expert.Application.Abstractions;

/// <summary>
/// Private store for identity images only: its own bucket, every file scanned and encrypted, never the evidence
/// store, AI or backups. Unavailable (503) when no file scanner is configured.
/// </summary>
public interface IIdentityDocumentStorage
{
    bool ScansUploads => false;

    Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct);
    Task<Stream> OpenAsync(string key, CancellationToken ct);

    /// <summary>Throws when the store does not confirm the delete, so no receipt is written for a kept file.</summary>
    Task DeleteAsync(string key, CancellationToken ct);

    /// <summary>Best effort for an image whose row was never saved; failures are logged, not thrown.</summary>
    Task DeleteQuietlyAsync(string key);
}
