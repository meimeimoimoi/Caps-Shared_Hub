using System.Net;
using System.Net.Sockets;
using Caps.Common.Domain;
using Caps.Common.Security;

namespace Caps.Architecture.Tests;

public sealed class StoredFileScanTests
{
    [LocalScannerFact]
    public async Task Real_scanner_accepts_a_benign_fixture_and_rejects_a_test_signature()
    {
        var port = int.Parse(
            Environment.GetEnvironmentVariable("CAPS_LOCAL_SCANNER_TEST_PORT")!,
            System.Globalization.CultureInfo.InvariantCulture
        );
        using var scanner = new StoredFileScan(port);
        Assert.Equal(
            64,
            (await scanner.ScanAsync("ordinary test document"u8.ToArray(), default)).Length
        );
        var error = await Assert.ThrowsAsync<AppException>(() =>
            scanner.ScanAsync(
                System.Text.Encoding.ASCII.GetBytes(
                    @"X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
                ),
                default
            )
        );
        Assert.Equal("FILE_SCAN_REJECTED", error.Code);
    }

    [Fact]
    public async Task Passing_scan_only_releases_the_original_bytes()
    {
        var content = "synthetic tax document"u8.ToArray();
        using var scanner = new StoredFileScan(0);
        var verdict = await ScanFixture(content, "stream: OK");
        await using var original = new MemoryStream(content);
        await using var result = await scanner.VerifyAsync(original, verdict, default);
        await using var output = new MemoryStream();
        await result.CopyToAsync(output);
        Assert.Equal(content, output.ToArray());
        content[0] ^= 1;
        await using var modified = new MemoryStream(content);
        var error = await Assert.ThrowsAsync<AppException>(() =>
            scanner.VerifyAsync(modified, verdict, default)
        );
        Assert.Equal("FILE_SCAN_NOT_READY", error.Code);
    }

    [Fact]
    public async Task Legacy_file_without_verdict_is_not_released()
    {
        using var scanner = new StoredFileScan(0);
        await using var legacy = new MemoryStream("legacy"u8.ToArray());
        var error = await Assert.ThrowsAsync<AppException>(() =>
            scanner.VerifyAsync(legacy, null, default)
        );
        Assert.Equal("FILE_SCAN_NOT_READY", error.Code);
    }

    [Theory]
    [InlineData("stream: SyntheticFixture FOUND", "FILE_SCAN_REJECTED")]
    [InlineData("INSTREAM size limit exceeded. ERROR", "FILE_SCAN_UNAVAILABLE")]
    [InlineData("stream: OK extra", "FILE_SCAN_UNAVAILABLE")]
    public async Task Non_success_reply_does_not_create_a_verdict(string reply, string code)
    {
        var error = await Assert.ThrowsAsync<AppException>(() =>
            ScanFixture("fixture"u8.ToArray(), reply)
        );
        Assert.Equal(code, error.Code);
    }

    private static async Task<string> ScanFixture(byte[] content, string reply)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var ct = timeout.Token;
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var scanner = new StoredFileScan(port);
        var pending = scanner.ScanAsync(content, ct);
        using var connection = await listener.AcceptTcpClientAsync(ct);
        await using var stream = connection.GetStream();
        var frame = new byte[6 + 4 + content.Length + 4];
        await stream.ReadExactlyAsync(frame, ct);
        Assert.Equal("zSCAN\0"u8.ToArray(), frame[..6]);
        Assert.Equal(
            content.Length,
            System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(frame.AsSpan(6, 4))
        );
        Assert.Equal(content, frame[10..^4]);
        Assert.Equal(new byte[4], frame[^4..]);
        await stream.WriteAsync(System.Text.Encoding.ASCII.GetBytes(reply + "\0"), ct);
        return await pending;
    }
}

internal sealed class LocalScannerFactAttribute : FactAttribute
{
    public LocalScannerFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("CAPS_LOCAL_SCANNER_TEST_PORT") is null)
        {
            Skip = "Requires the local Defender scanner.";
        }
    }
}
