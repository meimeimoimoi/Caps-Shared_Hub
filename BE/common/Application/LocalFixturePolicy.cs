using System.Text.Json;

namespace Caps.Common.Application;

/// <summary>Shares only numeric settings between explicitly paired development processes on one host.</summary>
public sealed class LocalFixturePolicy
{
    /// <summary>An approved numeric setting with no actor, free text or service credentials.</summary>
    public sealed record Setting(
        string Key,
        int Value,
        DateTimeOffset EffectiveAt,
        bool Retroactive
    );

    private readonly TimeProvider clock;
    public string Folder { get; }
    private string FileName => Path.Combine(Folder, "settings.json");

    public LocalFixturePolicy(Guid fixture, TimeProvider clock)
    {
        if (fixture == Guid.Empty)
        {
            throw new ArgumentException("An isolated fixture ID is required.", nameof(fixture));
        }
        this.clock = clock;
        Folder = Path.Combine(Path.GetTempPath(), $"caps-fix06-{fixture:N}");
        Directory.CreateDirectory(Folder);
    }

    public void Publish(IEnumerable<Setting> approved)
    {
        File.WriteAllBytes(FileName + ".new", JsonSerializer.SerializeToUtf8Bytes(approved));
        File.Move(FileName + ".new", FileName, true);
    }

    private Setting[]? lastValid;

    public Setting[] RequireSnapshot()
    {
        try
        {
            var rows =
                JsonSerializer.Deserialize<Setting[]>(File.ReadAllBytes(FileName))
                ?? throw new InvalidDataException("Policy snapshot missing.");
            if (
                rows.Any(r =>
                    r is null || string.IsNullOrWhiteSpace(r.Key) || r.EffectiveAt == default
                )
            )
            {
                throw new InvalidDataException("Malformed policy snapshot.");
            }
            Volatile.Write(ref lastValid, rows);
            return rows;
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException)
        {
            throw new InvalidDataException("Local policy is unavailable.", e);
        }
    }

    public bool IsAvailable()
    {
        try
        {
            RequireSnapshot();
            return true;
        }
        catch (InvalidDataException)
        {
            return false;
        }
    }

    public int Require(
        string key,
        int fallback,
        int min,
        int max,
        DateTimeOffset? created = null
    ) => Resolve(RequireSnapshot(), key, fallback, min, max, created);

    // Scheduling and telemetry may use the last readable settings. Erasure and access checks must use Require.
    public int Get(string key, int fallback, int min, int max, DateTimeOffset? created = null)
    {
        try
        {
            return Require(key, fallback, min, max, created);
        }
        catch (InvalidDataException)
        {
            var cached = Volatile.Read(ref lastValid);
            if (cached is null)
                return fallback;
            try
            {
                return Resolve(cached, key, fallback, min, max, created);
            }
            catch (InvalidDataException)
            {
                return fallback;
            }
        }
    }

    private int Resolve(
        Setting[] rows,
        string key,
        int fallback,
        int min,
        int max,
        DateTimeOffset? created
    )
    {
        var now = clock.GetUtcNow();
        var value =
            rows.LastOrDefault(r =>
                r.Key == key
                && r.EffectiveAt <= now
                && (created is null || r.Retroactive || created >= r.EffectiveAt)
            )?.Value
            ?? fallback;
        if (value < min || value > max)
            throw new InvalidDataException("Out-of-range policy value.");
        return value;
    }
}
