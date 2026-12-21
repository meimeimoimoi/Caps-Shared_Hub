using System.Diagnostics;
using System.Text.Json;
using Caps.Common.Application;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Caps.Common.Api;

/// <summary>Bounded development telemetry. Only server-defined route templates are recorded.</summary>
public sealed class FixtureRequestLog(string service, LocalFixturePolicy policy, TimeProvider clock)
{
    /// <summary>Contains no user-supplied strings, URL, request body or exception message.</summary>
    public sealed record Entry(
        DateTimeOffset At,
        string Service,
        string Operation,
        int Status,
        long ElapsedMs,
        string Trace,
        DateTimeOffset Expires
    );

    private const int Maximum = 2048;
    private readonly object gate = new();
    private DateTimeOffset nextSweep;
    private string Name => Path.Combine(policy.Folder, service + ".requests.json");

    private static Entry[] Load(string file) =>
        File.Exists(file) ? JsonSerializer.Deserialize<Entry[]>(File.ReadAllBytes(file)) ?? [] : [];

    public async Task CaptureAsync(HttpContext context, RequestDelegate next)
    {
        var started = clock.GetTimestamp();
        var route = (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unmatched";
        var trace = Activity.Current?.TraceId.ToString() ?? Guid.NewGuid().ToString("N");
        var status = 500;
        try
        {
            await next(context);
            status = context.Response.StatusCode;
        }
        finally
        {
            try
            {
                var now = clock.GetUtcNow();
                var days = policy.Get(status >= 400 ? "error" : "log", 30, 7, 90);
                var entry = new Entry(
                    now,
                    service,
                    route,
                    status,
                    (long)clock.GetElapsedTime(started).TotalMilliseconds,
                    trace,
                    now.AddDays(days)
                );
                lock (gate)
                {
                    var rows = Load(Name).AsEnumerable();
                    if (now >= nextSweep)
                    {
                        rows = rows.Where(r => r.Expires > now);
                        nextSweep = now.AddHours(policy.Get("logSweep", 24, 1, 24));
                    }
                    File.WriteAllBytes(
                        Name + ".new",
                        JsonSerializer.SerializeToUtf8Bytes(
                            rows.Append(entry).TakeLast(Maximum).ToArray()
                        )
                    );
                    File.Move(Name + ".new", Name, true);
                }
            }
            catch (Exception e)
                when (e is IOException or JsonException or UnauthorizedAccessException)
            {
                Interlocked.Increment(ref dropped);
            }
        }
    }

    private long dropped;

    private sealed record Drill(
        bool Verified,
        DateTimeOffset At,
        long Bytes,
        DateTimeOffset? Next,
        DateTimeOffset? Expires,
        DateTimeOffset? NextDrill,
        bool Warning
    );

    private Drill? LastDrill(DateTimeOffset now)
    {
        try
        {
            var path = Path.Combine(policy.Folder, "backup-status.json");
            if (!File.Exists(path))
                return null;
            var row = JsonSerializer.Deserialize<Drill>(File.ReadAllBytes(path));
            if (
                row == null
                || row.At == default
                || row.At > now
                || (
                    row.Verified
                    && (
                        row.Bytes <= 0
                        || row.Next is null
                        || row.Expires is null
                        || row.NextDrill is null
                        || row.Next <= row.At
                        || row.Expires <= row.At
                        || row.NextDrill <= row.At
                    )
                )
            )
            {
                throw new InvalidDataException();
            }
            return row;
        }
        catch (Exception e)
            when (e
                    is IOException
                        or InvalidDataException
                        or JsonException
                        or UnauthorizedAccessException
            )
        {
            return new(false, now, 0, null, null, null, true);
        }
    }

    public object Summary()
    {
        var now = clock.GetUtcNow();
        var entries = Directory
            .EnumerateFiles(policy.Folder, "*.requests.json")
            .SelectMany(Load)
            .Where(e => e.Expires > now)
            .OrderByDescending(e => e.At)
            .ToArray();
        var threshold = policy.Get("logLimit", 80, 70, 90);
        return new
        {
            Backup = LastDrill(now),
            PolicyUnavailable = !policy.IsAvailable(),
            Dropped = Interlocked.Read(ref dropped),
            Warning = entries
                .GroupBy(e => e.Service)
                .Any(g => g.Count() * 100 >= Maximum * threshold),
            Rows = entries.Take(250).ToArray(),
        };
    }
}
