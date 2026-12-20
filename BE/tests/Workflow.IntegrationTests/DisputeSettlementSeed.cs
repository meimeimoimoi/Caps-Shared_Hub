using System.Text.Json;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

internal static class DisputeSettlementSeed
{
    public static async Task RunAsync()
    {
        var connection = new NpgsqlConnectionStringBuilder(Setting("ConnectionStrings__Postgres"));
        var bucket = Setting("Storage__Bucket");
        var origin = new Uri(Setting("Storage__ServiceUrl"));
        if (
            connection.Host != "127.0.0.1"
            || connection.Database != bucket
            || !bucket.StartsWith("fix04-", StringComparison.Ordinal)
            || !origin.IsLoopback
        )
        {
            throw new InvalidOperationException("Use the isolated loopback FIX-04 fixture.");
        }

        using var storage = new AmazonS3Client(
            new BasicAWSCredentials(Setting("Storage__AccessKey"), Setting("Storage__SecretKey")),
            new AmazonS3Config
            {
                ServiceURL = origin.AbsoluteUri,
                ForcePathStyle = true,
                AuthenticationRegion = "us-east-1",
            }
        );
        await storage.PutBucketAsync(new PutBucketRequest { BucketName = bucket });

        var options = new DbContextOptionsBuilder<WorkflowDbContext>()
            .UseNpgsql(connection.ConnectionString)
            .Options;
        await using var db = new WorkflowDbContext(options);
        var owner = Guid.Parse(Setting("FIX04_OWNER"));
        var admin = Guid.Parse(Setting("FIX04_ADMIN"));
        var result = new List<Seed>();
        for (var index = 0; index < 2; index++)
        {
            var now = DateTimeOffset.UtcNow;
            var document = Document.Upload(
                owner,
                "Synthetic FIX-04",
                new(2026, 1, 1),
                new(2026, 12, 31),
                "original.pdf",
                "%PDF-1.7\nSynthetic FIX-04 original"u8.ToArray(),
                now.AddHours(-1)
            );
            var source = document.Versions.Single();
            source.FileUrl = $"documents/{document.Id}/{source.Id}";
            await using var content = new MemoryStream(
                "%PDF-1.7\nSynthetic FIX-04 original"u8.ToArray()
            );
            await storage.PutObjectAsync(
                new PutObjectRequest
                {
                    BucketName = bucket,
                    Key = source.FileUrl,
                    InputStream = content,
                    ContentType = "application/pdf",
                    UseChunkEncoding = false,
                }
            );

            var profile = Guid.NewGuid();
            var expert = Guid.NewGuid();
            var offer = new ReviewOffer(
                profile,
                expert,
                Guid.NewGuid(),
                "HUMAN_VERIFICATION",
                1_000_000,
                20,
                48,
                24,
                30,
                72,
                3,
                50,
                30,
                ExpertEmail: "expert@caps.test"
            );
            var review = ReviewCase
                .Request(
                    owner,
                    "owner@caps.test",
                    document.Id,
                    source.Id,
                    offer,
                    "Synthetic review",
                    null,
                    ReviewCase.ContractVersion,
                    now.AddMinutes(-30)
                )
                .Case;
            review.ConfirmPayment(now.AddMinutes(-25));
            review.Accept(profile, expert, now.AddMinutes(-20));
            review.Deliver(
                profile,
                expert,
                ReviewCase.Verified,
                "Synthetic review",
                null,
                ["Synthetic citation"],
                true,
                now.AddMinutes(-5)
            );
            var (dispute, _) = review.OpenDispute(
                owner,
                "DELIVERABLE_INCOMPLETE",
                "Synthetic dispute",
                now.AddMinutes(-2)
            );
            dispute.ChangeAssignment(admin, false);

            db.Documents.Add(document);
            db.ReviewCases.Add(review);
            db.ReviewDisputes.Add(dispute);
            result.Add(new(review.Id, dispute.Id, source.Id));
        }

        await db.SaveChangesAsync();
        Console.WriteLine(JsonSerializer.Serialize(result));
    }

    private static string Setting(string name) =>
        Environment.GetEnvironmentVariable(name)
        ?? throw new InvalidOperationException($"Missing {name}.");

    private sealed record Seed(Guid CaseId, Guid DisputeId, Guid SourceId);
}
