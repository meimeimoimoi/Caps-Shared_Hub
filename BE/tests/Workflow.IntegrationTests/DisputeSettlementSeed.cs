using System.Text.Json;
using Caps.Common.Persistence;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Persistence;
using Caps.Workflow.Infrastructure.Security;
using Caps.Workflow.Infrastructure.Storage;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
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

        var protection = new WorkflowContentProtection(
            DataProtectionProvider.Create(
                new DirectoryInfo(Setting("ContentProtection__KeyRingPath")),
                builder => builder.SetApplicationName("caps-workflow-content")
            )
        );
        using var scan = new ManagedFileScan(new ConfigurationBuilder().Build(), "workspace", "");
        using var storage = new S3ObjectStorage(
            Options.Create(
                new StorageOptions
                {
                    ServiceUrl = origin.AbsoluteUri,
                    AccessKey = Setting("Storage__AccessKey"),
                    SecretKey = Setting("Storage__SecretKey"),
                    Bucket = bucket,
                    CreateBucket = true,
                }
            ),
            NullLogger<S3ObjectStorage>.Instance,
            scan,
            protection
        );

        var options = new DbContextOptionsBuilder<WorkflowDbContext>()
            .UseNpgsql(connection.ConnectionString)
            .Options;
        await using var db = new WorkflowDbContext(options, protection);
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
            await storage.PutAsync(
                source.FileUrl,
                "%PDF-1.7\nSynthetic FIX-04 original"u8.ToArray(),
                "application/pdf",
                CancellationToken.None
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
            // A complaint other than a serious breach needs the one fix round used first
            review.RequestFix(owner, ["Synthetic error"], now.AddMinutes(-4));
            review.Deliver(
                profile,
                expert,
                ReviewCase.Verified,
                "Synthetic review",
                null,
                ["Synthetic citation"],
                true,
                now.AddMinutes(-3),
                fixReplies: [new(false, "The result stands")]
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
