using Caps.Common.Domain;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Requests;
using Caps.Ingestion.DTOs.Responses;
using Caps.Ingestion.Entities;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.UnitTests;

public sealed class VbplSelectionTests
{
    [Fact]
    public void Selection_only_targets_distinct_vbpl_ids()
    {
        var request = new CrawlVbplSelectionRequest(["150958", "a1-b2", "150958"]);
        var command = request.ToCommand(Guid.NewGuid());
        Assert.Equal(["vbpl"], command.Sources);
        Assert.Equal(["150958", "a1-b2"], command.VbplDocumentIds);
        Assert.Null(command.TopN);
        Assert.False(command.All);
        Assert.False(command.KeywordSet);
    }

    [Fact]
    public void Only_indirect_documents_are_flagged_in_the_review_queue()
    {
        var doc = new KnowledgeDocument();
        var source = new LegalSource();
        Assert.False(DocumentSummaryResponse.From(doc, source).IsIndirectTndnMatch);
        doc.Metadata = """{"scope":{"classification":"RELATED"}}""";
        Assert.True(DocumentSummaryResponse.From(doc, source).IsIndirectTndnMatch);
        doc.Metadata = """{"scope":{"classification":"DIRECT"}}""";
        Assert.False(DocumentSummaryResponse.From(doc, source).IsIndirectTndnMatch);

        using var db = new IngestionDbContext(
            new DbContextOptionsBuilder<IngestionDbContext>()
                .UseNpgsql("Host=unused;Database=unused")
                .Options
        );
        var sql = db.KnowledgeDocuments.Select(DocumentSummaryResponse.Projection).ToQueryString();
        Assert.Contains("@>", sql);
    }

    [Fact]
    public void Invalid_selections_cannot_start_a_default_crawl()
    {
        string[][] invalid =
        [
            [],
            ["../1"],
            ["https://vbpl.vn"],
            [""],
            new string[51],
        ];
        foreach (var ids in invalid)
        {
            var request = new CrawlVbplSelectionRequest(ids);
            Assert.Throws<AppException>(() => request.ToCommand(Guid.NewGuid()));
        }
    }
}
