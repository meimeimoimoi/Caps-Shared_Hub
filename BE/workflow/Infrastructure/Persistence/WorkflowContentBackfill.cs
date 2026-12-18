using Caps.Workflow.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using NpgsqlTypes;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Converts legacy tax content in bounded PostgreSQL transactions.</summary>
public static class WorkflowContentBackfill
{
    private static readonly (string Table, string Column, bool Json)[] Columns =
    [
        ("workspace.conversation", "title", false),
        ("workspace.chat_message", "content", false),
        ("workspace.chat_message", "citations", true),
        ("workspace.document", "title", false),
        ("workspace.input_snapshot", "data", true),
        ("workspace.document_version", "content", true),
        ("workspace.document_version", "citations", true),
        ("workspace.document_version", "draft_assessment", false),
        ("workspace.document_version", "draft_issues", true),
        ("review.review_case", "problem_description", false),
        ("review.review_case", "expected_outcome", false),
        ("review.review_case", "review_summary", false),
        ("review.review_case", "revised_content", true),
    ];

    /// <summary>Replaces legacy values without changing row identifiers, timestamps or fingerprints.</summary>
    public static async Task<int> RunAsync(IServiceProvider services, CancellationToken ct)
    {
        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
        var crypto = scope.ServiceProvider.GetRequiredService<WorkflowContentProtection>();
        await db.Database.OpenConnectionAsync(ct);
        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var count = 0;

        foreach (var (table, column, json) in Columns)
        {
            // These identifiers come only from the static list above. Values always use parameters.
            var matchPrefix = json ? $"{column} #>> '{{}}' LIKE @prefix" : $"{column} LIKE @prefix";
            var select = $"""
                SELECT id, {column}::text FROM {table}
                WHERE {column} IS NOT NULL AND ({matchPrefix}) IS NOT TRUE
                ORDER BY id LIMIT 50 FOR UPDATE
                """;
            var update = $"UPDATE {table} SET {column} = @value WHERE id = @id";
            while (true)
            {
                await using var transaction = await connection.BeginTransactionAsync(ct);
                var batch = new List<(Guid Id, string Value)>();
                await using (var read = new NpgsqlCommand(select, connection, transaction))
                {
                    read.Parameters.AddWithValue(
                        "prefix",
                        WorkflowContentProtection.ColumnPrefix + "%"
                    );
                    await using var rows = await read.ExecuteReaderAsync(ct);
                    while (await rows.ReadAsync(ct))
                    {
                        batch.Add((rows.GetGuid(0), rows.GetString(1)));
                    }
                }
                if (batch.Count == 0)
                {
                    break;
                }
                await using var write = new NpgsqlCommand(update, connection, transaction);
                var parameter = write.Parameters.Add(
                    "value",
                    json ? NpgsqlDbType.Jsonb : NpgsqlDbType.Text
                );
                var id = write.Parameters.Add("id", NpgsqlDbType.Uuid);
                foreach (var row in batch)
                {
                    parameter.Value = crypto.ProtectColumn(row.Value, table + "." + column, json);
                    id.Value = row.Id;
                    count += await write.ExecuteNonQueryAsync(ct);
                }
                await transaction.CommitAsync(ct);
            }
        }
        return count;
    }
}
