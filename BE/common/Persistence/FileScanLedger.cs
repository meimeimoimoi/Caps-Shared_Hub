using Npgsql;

namespace Caps.Common.Persistence;

/// <summary>Accesses the scan ledger in the owning service's database schema.</summary>
internal sealed class FileScanLedger(string connection, string schema, string inventory)
{
    private readonly string table = schema switch
    {
        "expert" => "expert.file_scan_verdict",
        "workspace" => "workspace.file_scan_verdict",
        "knowledge" => "knowledge.file_scan_verdict",
        _ => throw new ArgumentOutOfRangeException(nameof(schema)),
    };

    public async Task<NpgsqlConnection?> TryAcquireBackfillAsync(CancellationToken ct)
    {
        // A dedicated session releases the lock on close or process loss.
        var settings = new NpgsqlConnectionStringBuilder(connection) { Pooling = false };
        var db = new NpgsqlConnection(settings.ConnectionString);
        try
        {
            await db.OpenAsync(ct);
            await using var cmd = new NpgsqlCommand(
                "SELECT pg_try_advisory_lock(hashtextextended(@scope, 0))",
                db
            );
            cmd.Parameters.AddWithValue("scope", "caps-file-scan:" + table);
            if (await cmd.ExecuteScalarAsync(ct) is true)
            {
                return db;
            }
        }
        catch
        {
            await db.DisposeAsync();
            throw;
        }
        await db.DisposeAsync();
        return null;
    }

    public async Task<long> CountReferencesAsync(CancellationToken ct)
    {
        await using var db = new NpgsqlConnection(connection);
        await db.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand(
            $"""
            SELECT count(*) FROM ({inventory}) AS inventory WHERE object_key IS NOT NULL AND object_key <> ''
            """,
            db
        );
        return (long)(await cmd.ExecuteScalarAsync(ct) ?? 0L);
    }

    public async Task<bool> IsReadyAsync(
        string key,
        string digest,
        long minimum,
        CancellationToken ct
    )
    {
        await using var db = new NpgsqlConnection(connection);
        await db.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand(
            $"""
            SELECT EXISTS (SELECT 1 FROM {table}
            WHERE object_key = @key AND digest = @digest AND outcome = 'ready' AND generation >= @minimum)
            """,
            db
        );
        cmd.Parameters.AddWithValue("key", key);
        cmd.Parameters.AddWithValue("digest", digest);
        cmd.Parameters.AddWithValue("minimum", minimum);
        return await cmd.ExecuteScalarAsync(ct) is true;
    }

    public async Task<bool> RecordAsync(
        string key,
        string digest,
        FileScanManifest manifest,
        bool ready,
        CancellationToken ct
    )
    {
        await using var db = new NpgsqlConnection(connection);
        await db.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand(
            $"""
            INSERT INTO {table} AS existing
                (object_key, digest, generation, revision, engine_version, outcome, scanned_at)
            VALUES (@key, @digest, @generation, @revision, @engine, @outcome, now())
            ON CONFLICT (object_key, digest) DO UPDATE SET generation = EXCLUDED.generation,
                revision = EXCLUDED.revision, engine_version = EXCLUDED.engine_version, outcome = EXCLUDED.outcome, scanned_at = now()
            WHERE existing.outcome <> 'rejected' AND existing.generation <= EXCLUDED.generation
            RETURNING outcome
            """,
            db
        );
        cmd.Parameters.AddWithValue("key", key);
        cmd.Parameters.AddWithValue("digest", digest);
        cmd.Parameters.AddWithValue("generation", manifest.Generation);
        cmd.Parameters.AddWithValue("revision", manifest.Revision);
        cmd.Parameters.AddWithValue("engine", manifest.EngineVersion);
        cmd.Parameters.AddWithValue("outcome", ready ? "ready" : "rejected");
        return await cmd.ExecuteScalarAsync(ct) is string value && value == "ready";
    }

    public async Task RecordErrorAsync(string key, FileScanManifest manifest, CancellationToken ct)
    {
        await using var db = new NpgsqlConnection(connection);
        await db.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand(
            $"""
            INSERT INTO {table} AS existing
                (object_key, digest, generation, revision, engine_version, outcome, scanned_at)
            VALUES (@key, '', @generation, @revision, @engine, 'error', now())
            ON CONFLICT (object_key, digest) DO UPDATE SET generation = EXCLUDED.generation,
                revision = EXCLUDED.revision, engine_version = EXCLUDED.engine_version, scanned_at = now(),
                attempts = CASE WHEN existing.generation = EXCLUDED.generation
                    THEN existing.attempts + 1 ELSE 1 END
            WHERE existing.generation <= EXCLUDED.generation
            """,
            db
        );
        cmd.Parameters.AddWithValue("key", key);
        cmd.Parameters.AddWithValue("generation", manifest.Generation);
        cmd.Parameters.AddWithValue("revision", manifest.Revision);
        cmd.Parameters.AddWithValue("engine", manifest.EngineVersion);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<string[]> GetBatchAsync(
        FileScanManifest manifest,
        string after,
        int limit,
        CancellationToken ct
    )
    {
        await using var db = new NpgsqlConnection(connection);
        await db.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand(
            $"""
            SELECT object_key FROM ({inventory}) AS inventory
            WHERE object_key IS NOT NULL AND object_key <> '' AND object_key COLLATE "C" > @after
                AND NOT EXISTS (SELECT 1 FROM {table} v WHERE v.object_key = inventory.object_key
                    AND (v.outcome = 'rejected' OR (v.outcome = 'ready' AND v.generation >= @minimum)
                        OR (v.outcome = 'error' AND v.generation >= @generation
                            AND (v.attempts >= 3 OR v.scanned_at + make_interval(mins => 5 * v.attempts) > now()))))
            ORDER BY object_key COLLATE "C" LIMIT @limit
            """,
            db
        );
        cmd.Parameters.AddWithValue("minimum", manifest.MinimumGeneration);
        cmd.Parameters.AddWithValue("generation", manifest.Generation);
        cmd.Parameters.AddWithValue("after", after);
        cmd.Parameters.AddWithValue("limit", limit);
        var result = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            result.Add(reader.GetString(0));
        }
        return result.ToArray();
    }
}
