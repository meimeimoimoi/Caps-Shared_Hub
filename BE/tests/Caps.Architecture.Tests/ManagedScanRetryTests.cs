using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Common.Persistence;
using Microsoft.Extensions.Configuration;

namespace Caps.Architecture.Tests;

public sealed class ManagedScanRetryTests
{
    [Theory]
    [InlineData(false, 1)]
    [InlineData(true, 2)]
    public async Task Retry_only_once_after_a_new_scanner_generation(bool rotate, int expected)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var path = Path.GetTempFileName();
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        string Publish(int generation)
        {
            var version = $"Microsoft Defender 1.0.0.0/1.0.0.{generation}";
            File.WriteAllText(
                path,
                JsonSerializer.Serialize(
                    new
                    {
                        Port = port,
                        Generation = generation,
                        MinimumGeneration = 1,
                        PublishedAt = now,
                        CheckedAt = now,
                        Revision = new string('a', 64),
                        EngineVersion = version,
                    }
                )
            );
            return version;
        }

        try
        {
            Publish(1);
            var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
            config["Storage:FileScanManifest"] = path;
            using var scan = new ManagedFileScan(config, "expert", "");
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var upload = scan.ScanUploadAsync("fixture", [1], timeout.Token);
            for (var attempt = 1; attempt <= expected; attempt++)
            {
                using var client = await listener.AcceptTcpClientAsync(timeout.Token);
                var stream = client.GetStream();
                var command = new byte[8];
                await stream.ReadExactlyAsync(command, timeout.Token);
                Assert.Equal("zENGINE\0"u8.ToArray(), command);
                var version = rotate ? Publish(attempt + 1) : "unverified";
                await stream.WriteAsync(
                    JsonSerializer.SerializeToUtf8Bytes(new { version }),
                    timeout.Token
                );
                await stream.WriteAsync(new byte[1], timeout.Token);
            }
            var error = await Assert.ThrowsAsync<AppException>(() => upload);
            Assert.Equal("FILE_SCAN_UNAVAILABLE", error.Code);
            Assert.False(listener.Pending());
        }
        finally
        {
            File.Delete(path);
        }
    }
}
