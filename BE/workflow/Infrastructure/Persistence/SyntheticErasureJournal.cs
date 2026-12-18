using System.Text.Json;
using Npgsql;
using static Caps.Workflow.Application.Features.Documents.DocumentErasure;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>PostgreSQL journal for the isolated local D03 API.</summary>
public sealed class SyntheticErasureJournal(NpgsqlDataSource dataSource)
{
    /// <summary>Inventories are created by the fixture and locked along with the request.</summary>
    public sealed record Fixture(Guid OwnerId, Guid CaseId, Copy[] Copies, Request? Request = null);

    /// <summary>Initializes the journal in the dedicated synthetic database.</summary>
    public async Task InitializeAsync(CancellationToken ct)
    {
        await using var command = dataSource.CreateCommand(
            """
            CREATE TABLE IF NOT EXISTS d03_fixture (
                id uuid PRIMARY KEY,
                state jsonb NOT NULL
            );
            """
        );
        await command.ExecuteNonQueryAsync(ct);
    }

    /// <summary>Saves the server-generated inventory before an erasure request can be made.</summary>
    public async Task AddAsync(Guid id, Fixture fixture, CancellationToken ct)
    {
        await using var command = dataSource.CreateCommand(
            "INSERT INTO d03_fixture (id, state) VALUES ($1, CAST($2 AS jsonb))"
        );
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(JsonSerializer.Serialize(fixture));
        await command.ExecuteNonQueryAsync(ct);
    }

    /// <summary>Serializes processing and hold changes, then commits the resulting request.</summary>
    public async Task<Fixture?> UpdateAsync(
        Guid id,
        Func<Fixture, CancellationToken, Task<Fixture>> update,
        CancellationToken ct
    )
    {
        await using var connection = await dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using var select = new NpgsqlCommand(
            "SELECT state::text FROM d03_fixture WHERE id = $1 FOR UPDATE",
            connection,
            transaction
        );
        select.Parameters.AddWithValue(id);
        if (await select.ExecuteScalarAsync(ct) is not string payload)
            return null;

        var current =
            JsonSerializer.Deserialize<Fixture>(payload)
            ?? throw new InvalidOperationException("The fixture state could not be read.");
        var next = await update(current, ct);
        if (!ReferenceEquals(current, next))
        {
            await using var save = new NpgsqlCommand(
                "UPDATE d03_fixture SET state = CAST($2 AS jsonb) WHERE id = $1",
                connection,
                transaction
            );
            save.Parameters.AddWithValue(id);
            save.Parameters.AddWithValue(JsonSerializer.Serialize(next));
            await save.ExecuteNonQueryAsync(ct);
        }

        await transaction.CommitAsync(ct);
        return next;
    }
}
