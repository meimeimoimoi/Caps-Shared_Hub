using Caps.Workflow.Application.DTOs.Responses;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Renders and stores private raster previews of dispute files.</summary>
public interface IDisputeImagePreview
{
    Task<byte[]> RenderAsync(
        Stream original,
        string type,
        int page,
        DisputeImageRegion? region,
        CancellationToken ct
    );
    Task SaveAsync(string key, byte[] image, CancellationToken ct);
    Task<Stream> OpenAsync(string key, CancellationToken ct);
    Task DeleteQuietlyAsync(string key);
}
