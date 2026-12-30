using System.Text;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Workflow.Application.Features.Documents;
using Npgsql;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Where the local policy journal keeps its change history (FIX-06.17).</summary>
public sealed record PolicyHistory(Func<byte[]?> Load, Action<byte[]> Save)
{
    /// <summary>One row per change in the D03 fixture database; rows are upserted by version, never removed.</summary>
    public static PolicyHistory Postgres(NpgsqlDataSource source)
    {
        using (
            var create = source.CreateCommand(
                "CREATE TABLE IF NOT EXISTS workspace.privacy_policy_local(version int PRIMARY KEY, change jsonb NOT NULL)"
            )
        )
        {
            create.ExecuteNonQuery();
        }
        return new(
            () =>
            {
                using var read = source.CreateCommand(
                    "SELECT jsonb_agg(change ORDER BY version)::text FROM workspace.privacy_policy_local"
                );
                return read.ExecuteScalar() is string json ? Encoding.UTF8.GetBytes(json) : null;
            },
            rows =>
            {
                using var connection = source.OpenConnection();
                using var transaction = connection.BeginTransaction();
                using var write = new NpgsqlCommand(
                    """
                    INSERT INTO workspace.privacy_policy_local(version, change)
                    SELECT (e->'Input'->>'Version')::int, e FROM jsonb_array_elements($1::jsonb) e
                    ON CONFLICT (version) DO UPDATE SET change = EXCLUDED.change
                    WHERE privacy_policy_local.change IS DISTINCT FROM EXCLUDED.change
                    RETURNING change::text
                    """,
                    connection,
                    transaction
                );
                write.Parameters.Add(new NpgsqlParameter { Value = Encoding.UTF8.GetString(rows) });
                var changes = new List<PrivacyPolicy.Change>();
                using (var reader = write.ExecuteReader())
                {
                    while (reader.Read())
                    {
                        changes.Add(
                            JsonSerializer.Deserialize<PrivacyPolicy.Change>(reader.GetString(0))
                                ?? throw new InvalidDataException("Invalid policy change.")
                        );
                    }
                }
                foreach (var change in changes)
                {
                    var id = UuidV7.NewGuid();
                    var message = ActivityAudit.Event(
                        id,
                        "RETENTION_POLICY",
                        id,
                        change.Reviewer == null ? "POLICY_PROPOSED"
                            : change.Rejected ? "POLICY_REJECTED"
                            : "POLICY_APPROVED",
                        change.Reviewer ?? change.Author,
                        change.ReviewedAt ?? change.CreatedAt,
                        new { version = change.Input.Version, result = "SUCCESS" }
                    );
                    using var enqueue = new NpgsqlCommand(
                        "INSERT INTO review.event_outbox(id, message_type, payload, created_at) VALUES ($1, $2, $3, $4)",
                        connection,
                        transaction
                    );
                    enqueue.Parameters.Add(new NpgsqlParameter { Value = message.Id });
                    enqueue.Parameters.Add(
                        new NpgsqlParameter { Value = typeof(AuditRecordedEvent).FullName! }
                    );
                    enqueue.Parameters.Add(
                        new NpgsqlParameter { Value = JsonSerializer.Serialize(message) }
                    );
                    enqueue.Parameters.Add(new NpgsqlParameter { Value = message.OccurredAt });
                    enqueue.ExecuteNonQuery();
                }
                transaction.Commit();
            }
        );
    }

    /// <summary>A file written atomically; used by unit tests without a database.</summary>
    public static PolicyHistory File(string path) =>
        new(
            () => System.IO.File.Exists(path) ? System.IO.File.ReadAllBytes(path) : null,
            rows =>
            {
                System.IO.File.WriteAllBytes(path + ".new", rows);
                System.IO.File.Move(path + ".new", path, true);
            }
        );
}
