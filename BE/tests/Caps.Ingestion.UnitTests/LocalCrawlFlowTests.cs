using System.Text.Json;
using Caps.Common.Domain;
using Caps.Common.Persistence;
using Caps.Ingestion.Constants;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Requests;
using Caps.Ingestion.Entities;
using Caps.Ingestion.Features.Documents;
using Caps.Ingestion.Services;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Caps.Ingestion.UnitTests;

public sealed class LocalCrawlFactAttribute : FactAttribute
{
    public LocalCrawlFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("FIX06_CRAWL_LOOPBACK") != "1")
            Skip = "Run ai-service/tests/unit/run_fix06_crawl.py with disposable PostgreSQL.";
    }
}

public sealed class LocalCrawlFlowTests
{
    private static string Setting(string key) =>
        Environment.GetEnvironmentVariable($"FIX06_CRAWL_{key}")
        ?? throw new InvalidOperationException(key);

    [LocalCrawlFact]
    public async Task Synthetic_export_is_reviewed_indexed_and_not_duplicated()
    {
        var database = Setting("DATABASE");
        Assert.Matches("^fix06-[0-9a-f]{12}$", database);
        var port = int.Parse(Setting("PORT"));
        var aiPort = int.Parse(Setting("AI_PORT"));
        Assert.InRange(port, 1024, 65535);
        Assert.NotEqual(5432, port);
        Assert.InRange(aiPort, 1024, 65535);
        var connection = new NpgsqlConnectionStringBuilder
        {
            Host = "127.0.0.1",
            Port = port,
            Database = database,
            Username = "postgres",
            Password = Setting("PASSWORD"),
            Pooling = false,
        };
        await using var db = new IngestionDbContext(
            new DbContextOptionsBuilder<IngestionDbContext>()
                .UseNpgsql(connection.ConnectionString)
                .Options
        );
        await db.Database.MigrateAsync();
        var job = new CrawlJob { TriggerType = "MANUAL", TriggeredBy = Guid.NewGuid() };
        db.CrawlJobs.Add(job);
        await db.SaveChangesAsync();
        var work = new EfUnitOfWork<IngestionDbContext>(db);
        var request = JsonSerializer.Deserialize<CrawledDocumentRequest>(Setting("EXPORT"))!;
        Assert.Equal(2, request.SchemaVersion);
        var importer = new ImportCrawledDocumentHandler(db, work, TimeProvider.System);
        var command = request.ToCommand(job.Id);
        var imported = await importer.HandleAsync(command, default);
        Assert.True(imported.Imported);
        var duplicate = await importer.HandleAsync(command, default);
        Assert.False(duplicate.Imported);
        Assert.Equal(imported.DocumentId, duplicate.DocumentId);
        var draft = await db.KnowledgeDocuments.SingleAsync();
        Assert.Equal(DocumentStatuses.Pending, draft.Status);
        Assert.False(await db.KbChunks.AnyAsync());
        var review = new MarkUnitsReviewedHandler(db, work);
        await Assert.ThrowsAsync<AppException>(() =>
            review.HandleAsync(new(draft.Id, ["d10-0", "missing"]), default)
        );
        await review.HandleAsync(new(draft.Id, ["d10-0", "d10-1", "d10-2", "d11-0"]), default);
        db.ChangeTracker.Clear();

        using var http = new HttpClient(
            new HttpClientHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
                UseProxy = false,
            }
        )
        {
            BaseAddress = new Uri($"http://127.0.0.1:{aiPort}"),
            Timeout = TimeSpan.FromSeconds(30),
        };
        http.DefaultRequestHeaders.Add("X-Internal-Key", Setting("KEY"));
        var service = new KnowledgeDocumentService(
            new EfKnowledgeDocumentStore(db),
            new AiServiceClient(http),
            TimeProvider.System
        );
        var admin = Guid.NewGuid();
        var indexed = await service.ApproveAsync(draft.Id, admin, "fixture@example.invalid");
        Assert.Equal(DocumentStatuses.Indexed, indexed.Status);
        Assert.Equal(4, indexed.TotalChunksIndexed);
        await Assert.ThrowsAsync<AppException>(() =>
            service.ApproveAsync(draft.Id, admin, "fixture@example.invalid")
        );
        db.ChangeTracker.Clear();
        var saved = await db.KnowledgeDocuments.SingleAsync();
        Assert.Equal(admin, saved.ApprovedBy);
        Assert.Equal(DocumentStatuses.Indexed, saved.Status);
        var chunks = await db.KbChunks.ToListAsync();
        Assert.Equal(4, chunks.Select(c => c.QdrantPointId).Distinct().Count());
        Assert.All(chunks, c => Assert.Equal(saved.Id, c.KnowledgeDocumentId));
    }
}
