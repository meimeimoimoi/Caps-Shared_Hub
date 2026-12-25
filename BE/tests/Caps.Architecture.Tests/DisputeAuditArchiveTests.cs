using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Features.AuditLogs;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Npgsql;

namespace Caps.Architecture.Tests;

public sealed class DisputeAuditArchiveTests
{
    private const string Db = "SHAREDHUB_FIX07_TEST_POSTGRES";
    private const string Writer = "SHAREDHUB_FIX07_TEST_WRITER";
    private const string Filer = "SHAREDHUB_FIX07_TEST_FILER";
    private const string Key = "SHAREDHUB_FIX07_TEST_KEY";

    [IsolatedArchiveFact]
    public async Task Archive_is_append_only_and_recovers_both_cases_after_original_loss()
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable(Db));
        Assert.Equal("127.0.0.1", connection.Host);
        Assert.NotEqual(5432, connection.Port);
        Assert.StartsWith("sharedhub_fix07_fixture_", connection.Database);
        var writer = LocalEndpoint(Writer);
        var filer = LocalEndpoint(Filer);
        var key = Environment.GetEnvironmentVariable(Key)!;
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["SensitiveAudit:ArchiveUrl"] = writer.ToString(),
                    ["SensitiveAudit:ArchiveWriteKey"] = key,
                }
            )
            .Build();
        await using var notification = new NotificationDbContext(
            new DbContextOptionsBuilder<NotificationDbContext>()
                .UseNpgsql(connection.ConnectionString)
                .Options
        );
        Assert.True(await notification.Database.EnsureCreatedAsync());
        var archive = new DisputeAuditArchive(http, configuration);
        var policy = new SensitiveAuditPolicy(
            notification,
            configuration,
            TimeProvider.System,
            archive
        );
        var actor = Guid.NewGuid();
        var lan = Access(actor, redacted: false);
        var second = Access(actor, redacted: true);
        await policy.RecordAsync(lan, default);
        await policy.RecordAsync(second, default);
        await Task.WhenAll(archive.AppendAsync(lan, default), archive.AppendAsync(lan, default));
        Assert.Equal(2, await notification.AuditLogs.CountAsync());

        var path = new Uri(writer, $"entries/{lan.EntityId:D}/{lan.Id:D}");
        var conflict = await Assert.ThrowsAsync<HttpRequestException>(() =>
            archive.AppendAsync(lan with { ActorUserId = Guid.NewGuid() }, default)
        );
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        foreach (var method in new[] { HttpMethod.Put, HttpMethod.Delete, HttpMethod.Get })
        {
            using var request = new HttpRequestMessage(method, path);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            using var result = await http.SendAsync(request);
            Assert.Equal(HttpStatusCode.MethodNotAllowed, result.StatusCode);
        }
        using var untrusted = await http.PostAsJsonAsync(path, new { });
        Assert.Equal(HttpStatusCode.Unauthorized, untrusted.StatusCode);

        // Clear the two original rows from the disposable database before reading either backup.
        Assert.Equal(2, await notification.AuditLogs.ExecuteDeleteAsync());
        Assert.Empty(await notification.AuditLogs.AsNoTracking().ToListAsync());
        foreach (var entry in new[] { lan, second })
        {
            var directory = new Uri(filer, $"fix-07/dispute-audit/{entry.EntityId:D}/");
            using var list = new HttpRequestMessage(
                HttpMethod.Get,
                new Uri(directory, "?limit=16")
            );
            list.Headers.Accept.ParseAdd("application/json");
            using var result = await http.SendAsync(list);
            result.EnsureSuccessStatusCode();
            var batch = await result.Content.ReadFromJsonAsync<JsonElement>();
            var file = Assert.Single(batch.GetProperty("Entries").EnumerateArray());
            Assert.EndsWith($"/{entry.Id:D}.json", file.GetProperty("FullPath").GetString());

            var saved = await http.GetFromJsonAsync<JsonElement>(
                new Uri(directory, $"{entry.Id:D}.json")
            );
            Assert.Equal(entry.EntityId, saved.GetProperty("caseId").GetGuid());
            Assert.Equal(entry.Id, saved.GetProperty("eventId").GetGuid());
            Assert.Equal(actor, saved.GetProperty("actorId").GetGuid());
            Assert.Equal(entry.OccurredAt, saved.GetProperty("at").GetDateTimeOffset());
            Assert.Equal("SERVER_WRITE_COMPLETED", saved.GetProperty("outcome").GetString());
            Assert.Equal(
                entry == lan ? "ORIGINAL" : "REDACTED",
                saved.GetProperty("copy").GetString()
            );
            Assert.False(saved.TryGetProperty("detail", out _));
        }
    }

    private static Uri LocalEndpoint(string variable)
    {
        var uri = new Uri(Environment.GetEnvironmentVariable(variable)!);
        Assert.Equal("127.0.0.1", uri.Host);
        return uri;
    }

    private static AuditRecordedEvent Access(Guid actor, bool redacted) =>
        new(
            Guid.NewGuid(),
            "workflow",
            "REVIEW_CASE",
            Guid.NewGuid(),
            SensitiveAuditPolicy.Access,
            actor,
            JsonSerializer.Serialize(
                new
                {
                    outcome = "SERVER_WRITE_COMPLETED",
                    fileId = Guid.NewGuid(),
                    previewRevision = redacted ? Guid.NewGuid().ToString("N") : null,
                    note = "Synthetic note outside the archive allowlist",
                }
            ),
            new DateTimeOffset(2026, 12, 15, 10, redacted ? 3 : 0, 0, TimeSpan.Zero)
        );

    private sealed class IsolatedArchiveFactAttribute : FactAttribute
    {
        public IsolatedArchiveFactAttribute()
        {
            if (
                new[] { Db, Writer, Filer, Key }.Any(variable =>
                    string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(variable))
                )
            )
            {
                Skip = "Requires isolated FIX-07 PostgreSQL and SeaweedFS fixtures.";
            }
        }
    }
}
