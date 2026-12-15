using System.Net;
using System.Text.Json;
using Amazon.S3;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Infrastructure.Documents;

namespace Caps.Workflow.Infrastructure.Storage;

/// <summary>Creates a metadata-free PNG inside the existing networkless file sandbox.</summary>
public sealed class DisputeImagePreview(IObjectStorage storage) : IDisputeImagePreview
{
    private const int MaxInput = 12 * 1024 * 1024;
    private const int MaxOutput = 16 * 1024 * 1024;

    private const string Script = """
        import io, json, sys, warnings
        import pymupdf
        from PIL import Image, ImageOps

        Image.MAX_IMAGE_PIXELS = 16_000_000
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        spec = json.loads(sys.stdin.buffer.readline(4096))
        data = sys.stdin.buffer.read()
        if not data or len(data) > 12 * 1024 * 1024:
            raise ValueError()
        if spec["type"] == "application/pdf":
            if not data.startswith(b"%PDF-"):
                raise ValueError()
            with pymupdf.open(stream=data, filetype="pdf") as doc:
                if doc.needs_pass or not 1 <= spec["page"] <= min(1000, doc.page_count):
                    raise ValueError()
                page = doc[spec["page"] - 1]
                bounds = page.rect
                if bounds.width <= 0 or bounds.height <= 0:
                    raise ValueError()
                scale = min(2, 1800 / max(bounds.width, bounds.height))
                pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB,
                                         alpha=False, annots=False)
                image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
        else:
            with Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]) as source:
                if (spec["page"] != 1 or getattr(source, "n_frames", 1) != 1
                        or source.format != {"image/png": "PNG", "image/jpeg": "JPEG"}.get(spec["type"])):
                    raise ValueError()
                oriented = ImageOps.exif_transpose(source).convert("RGBA")
                white = Image.new("RGBA", oriented.size, "white")
                image = Image.alpha_composite(white, oriented).convert("RGB")
                image.thumbnail((1800, 1800))
        region = spec["region"]
        if region is not None:
            w, h = image.size
            left = (w * region[0] + 999) // 1000
            top = (h * region[1] + 999) // 1000
            right = w * region[2] // 1000
            bottom = h * region[3] // 1000
            if right <= left or bottom <= top or (left, top, right, bottom) == (0, 0, w, h):
                raise ValueError()
            image = image.crop((left, top, right, bottom))
        clean = Image.frombytes("RGB", image.size, image.tobytes())
        out = io.BytesIO()
        clean.save(out, format="PNG")
        sys.stdout.buffer.write(b"CAPS-EXPORT-E2\n" + out.getvalue())
        """;

    public async Task<byte[]> RenderAsync(
        Stream original,
        string type,
        int page,
        DisputeImageRegion? region,
        CancellationToken ct
    )
    {
        if (type is not ("application/pdf" or "image/png" or "image/jpeg"))
        {
            throw WorkflowErrors.InvalidDisputeEvidence();
        }
        var output = await DocumentExportSandbox.RunImageAsync(
            async token =>
            {
                await using var input = new MemoryStream();
                var spec = JsonSerializer.SerializeToUtf8Bytes(
                    new
                    {
                        type,
                        page,
                        region = region is null
                            ? null
                            : new[] { region.Left, region.Top, region.Right, region.Bottom },
                    }
                );
                input.Write(spec);
                input.WriteByte((byte)'\n');
                var chunk = new byte[64 * 1024];
                int count;
                while ((count = await original.ReadAsync(chunk, token)) > 0)
                {
                    if (input.Length + count > MaxInput)
                    {
                        throw WorkflowErrors.InvalidDisputeEvidence();
                    }
                    input.Write(chunk, 0, count);
                }
                return input.ToArray();
            },
            Script,
            ct
        );
        if (
            output.Length > MaxOutput
            || !output.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })
        )
        {
            throw WorkflowErrors.InvalidDisputeEvidence();
        }
        return output;
    }

    public Task SaveAsync(string key, byte[] image, CancellationToken ct) =>
        storage.PutAsync(key, image, "image/png", ct);

    public Task DeleteQuietlyAsync(string key) => storage.DeleteQuietlyAsync(key);

    public async Task<Stream> OpenAsync(string key, CancellationToken ct)
    {
        try
        {
            return await storage.OpenAsync(key, ct);
        }
        catch (AmazonS3Exception e) when (e.StatusCode == HttpStatusCode.NotFound)
        {
            throw WorkflowErrors.AttachmentNotFound();
        }
    }
}
