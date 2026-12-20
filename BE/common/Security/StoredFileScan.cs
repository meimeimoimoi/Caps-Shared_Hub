using System.Buffers.Binary;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Caps.Common.Domain;

namespace Caps.Common.Security;

/// <summary>Checks one bounded file through a scanner on the local machine.</summary>
public sealed class StoredFileScan(int port, string? expectedVersion = null) : IDisposable
{
    public const string MetadataKey = "caps-file-scan-v1";
    private const int MaxBytes = 50 * 1024 * 1024;
    private readonly SemaphoreSlim slot = new(1, 1);

    public async Task<string> ScanAsync(byte[] content, CancellationToken ct)
    {
        CheckSize(content.Length);
        if (port is < 1 or > 65535 || !slot.Wait(0, ct))
        {
            throw Unavailable();
        }
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(30));
        var token = deadline.Token;
        try
        {
            await RequireVersionAsync(token);
            using var client = new TcpClient(AddressFamily.InterNetwork);
            await client.ConnectAsync(System.Net.IPAddress.Loopback, port, token);
            await using var stream = client.GetStream();
            await stream.WriteAsync("zSCAN\0"u8.ToArray(), token);
            var length = new byte[sizeof(int)];
            for (var offset = 0; offset < content.Length; )
            {
                var size = Math.Min(64 * 1024, content.Length - offset);
                BinaryPrimitives.WriteInt32BigEndian(length, size);
                await stream.WriteAsync(length, token);
                await stream.WriteAsync(content.AsMemory(offset, size), token);
                offset += size;
            }
            Array.Clear(length);
            await stream.WriteAsync(length, token);
            var reply = new byte[512];
            for (var i = 0; i < reply.Length; i++)
            {
                if (await stream.ReadAsync(reply.AsMemory(i, 1), token) == 0)
                {
                    break;
                }
                if (reply[i] != 0)
                {
                    continue;
                }
                var result = Encoding.ASCII.GetString(reply, 0, i);
                if (result == "stream: OK")
                {
                    await RequireVersionAsync(token);
                    return Digest(content);
                }
                if (
                    result.StartsWith("stream: ", StringComparison.Ordinal)
                    && result.EndsWith(" FOUND", StringComparison.Ordinal)
                )
                {
                    await RequireVersionAsync(token);
                    throw Rejected();
                }
                break;
            }
            throw Unavailable();
        }
        catch (JsonException)
        {
            throw Unavailable();
        }
        catch (SocketException)
        {
            throw Unavailable();
        }
        catch (IOException)
        {
            throw Unavailable();
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw Unavailable();
        }
        finally
        {
            slot.Release();
        }
    }

    private async Task RequireVersionAsync(CancellationToken ct)
    {
        if (expectedVersion is null)
        {
            return;
        }
        using var client = new TcpClient(AddressFamily.InterNetwork);
        await client.ConnectAsync(System.Net.IPAddress.Loopback, port, ct);
        await using var stream = client.GetStream();
        await stream.WriteAsync("zENGINE\0"u8.ToArray(), ct);
        var reply = new byte[512];
        for (var index = 0; index < reply.Length; index++)
        {
            if (await stream.ReadAsync(reply.AsMemory(index, 1), ct) == 0)
            {
                break;
            }
            if (reply[index] != 0)
            {
                continue;
            }

            using var state = JsonDocument.Parse(reply.AsMemory(0, index));
            if (
                state.RootElement.ValueKind == JsonValueKind.Object
                && state.RootElement.TryGetProperty("version", out var version)
                && version.ValueKind == JsonValueKind.String
                && version.GetString() == expectedVersion
            )
            {
                return;
            }
            break;
        }
        throw Unavailable();
    }

    public async Task<Stream> VerifyAsync(Stream input, string? verdict, CancellationToken ct)
    {
        if (verdict?.Length != 64)
        {
            throw NotReady();
        }
        if (!slot.Wait(0, ct))
        {
            throw Unavailable();
        }
        try
        {
            await using var buffer = new MemoryStream();
            var chunk = new byte[64 * 1024];
            while (true)
            {
                var remaining = (int)(MaxBytes - buffer.Length);
                var count = await input.ReadAsync(
                    chunk.AsMemory(0, Math.Min(chunk.Length, remaining + 1)),
                    ct
                );
                if (count > remaining)
                {
                    throw NotReady();
                }
                if (count == 0)
                {
                    break;
                }
                buffer.Write(chunk, 0, count);
            }
            var content = buffer.ToArray();
            if (content.Length == 0 || verdict != Digest(content))
            {
                throw NotReady();
            }
            return new MemoryStream(content, writable: false);
        }
        finally
        {
            slot.Release();
        }
    }

    public void Dispose() => slot.Dispose();

    public static void CheckSize(int length)
    {
        if (length is <= 0 or > MaxBytes)
        {
            throw Rejected();
        }
    }

    private static string Digest(byte[] content) => Convert.ToHexString(SHA256.HashData(content));

    private static AppException Unavailable() =>
        new(
            ErrorType.Unavailable,
            "FILE_SCAN_UNAVAILABLE",
            "File verification is temporarily unavailable."
        );

    private static AppException Rejected() =>
        new(ErrorType.Validation, "FILE_SCAN_REJECTED", "The file did not pass security checks.");

    private static AppException NotReady() =>
        new(ErrorType.Forbidden, "FILE_SCAN_NOT_READY", "The file has no matching security check.");
}
