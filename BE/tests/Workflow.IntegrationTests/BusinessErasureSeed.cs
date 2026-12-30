using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Caps.Common.Domain;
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

internal static partial class BusinessErasureSeed
{
    private static string Env(string name) =>
        Environment.GetEnvironmentVariable(name)
        ?? throw new InvalidOperationException($"Missing {name}.");

    private static (string Connection, string Bucket, Uri Url) FixtureSettings()
    {
        var connection = Env("ConnectionStrings__Postgres");
        var dbSettings = new NpgsqlConnectionStringBuilder(connection);
        var bucket = Env("Storage__Bucket");
        var url = new Uri(Env("Storage__ServiceUrl"));
        if (
            !FixtureName().IsMatch(bucket)
            || bucket != dbSettings.Database
            || !url.IsLoopback
            || !IPAddress.TryParse(dbSettings.Host, out var host)
            || !IPAddress.IsLoopback(host)
        )
        {
            throw new InvalidOperationException("Use an isolated D03 fixture only.");
        }
        return (connection, bucket, url);
    }

    private static AmazonS3Client CreateClient(Uri url) =>
        new(
            new BasicAWSCredentials(Env("Storage__AccessKey"), Env("Storage__SecretKey")),
            new AmazonS3Config
            {
                ServiceURL = url.AbsoluteUri,
                ForcePathStyle = true,
                AuthenticationRegion = "us-east-1",
                RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
            }
        );

    public static async Task ProbeAsync(Guid sourceId, Guid extraId)
    {
        var (_, bucket, url) = FixtureSettings();
        using var client = CreateClient(url);
        var storage = new SyntheticErasureStorage(client, bucket);

        async Task<string?> ReadHashAsync(Guid id)
        {
            if (!await storage.ExistsAsync(id, CancellationToken.None))
                return null;

            using var response = await client.GetObjectAsync(bucket, $"d03/{id:N}");
            return Convert.ToHexString(await SHA256.HashDataAsync(response.ResponseStream));
        }

        Console.WriteLine(
            JsonSerializer.Serialize(
                new
                {
                    SourceHash = await ReadHashAsync(sourceId),
                    ExtraHash = await ReadHashAsync(extraId),
                }
            )
        );
    }

    public static async Task ReplayAsync(string journal)
    {
        var (connection, bucket, url) = FixtureSettings();
        using var configuration = new ConfigurationManager();
        var protection = FixtureProtection();
        var options = new DbContextOptionsBuilder<WorkflowDbContext>()
            .UseNpgsql(connection)
            .Options;
        await using var db = new WorkflowDbContext(options, protection);
        using var storage = new S3ObjectStorage(
            Options.Create(
                new StorageOptions
                {
                    ServiceUrl = url.AbsoluteUri,
                    Bucket = bucket,
                    AccessKey = Env("Storage__AccessKey"),
                    SecretKey = Env("Storage__SecretKey"),
                }
            ),
            NullLogger<S3ObjectStorage>.Instance,
            new ManagedFileScan(configuration, "workspace", "document_version"),
            protection
        );
        var erasure = new BusinessErasure(
            db,
            storage,
            new WorkCalendar([]),
            TimeProvider.System,
            new BusinessErasure.BusinessErasureReviewers(
                new HashSet<Guid>(),
                new Dictionary<Guid, IReadOnlySet<Guid>>()
            )
        );
        await erasure.ReplayConfirmedAsync(
            await File.ReadAllTextAsync(journal),
            CancellationToken.None
        );
    }

    private static WorkflowContentProtection FixtureProtection() =>
        new(
            DataProtectionProvider.Create(
                new DirectoryInfo(Env("ContentProtection__KeyRingPath")),
                builder => builder.SetApplicationName("caps-workflow-content")
            )
        );

    public static async Task ProbeLegacyAsync(Guid documentId, Guid caseId)
    {
        var (_, bucket, url) = FixtureSettings();
        using var client = CreateClient(url);
        var hashes = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (var prefix in new[] { $"documents/{documentId}/", $"review-cases/{caseId}/" })
        {
            var reply = await client.ListObjectsV2Async(
                new ListObjectsV2Request { BucketName = bucket, Prefix = prefix }
            );
            foreach (var item in reply.S3Objects ?? [])
            {
                using var response = await client.GetObjectAsync(bucket, item.Key);
                hashes.Add(
                    item.Key,
                    Convert.ToHexString(await SHA256.HashDataAsync(response.ResponseStream))
                );
            }
        }
        Console.WriteLine(JsonSerializer.Serialize(hashes));
    }

    private static async Task PutLegacyObjectAsync(AmazonS3Client client, string bucket, string key)
    {
        await using var content = new MemoryStream(
            "%PDF-1.7\nSynthetic legacy D03 fixture"u8.ToArray()
        );
        await client.PutObjectAsync(
            new PutObjectRequest
            {
                BucketName = bucket,
                Key = key,
                InputStream = content,
                ContentType = "application/pdf",
                UseChunkEncoding = false,
            }
        );
    }

    public static async Task RunAsync(bool legacy = false)
    {
        var (connection, bucket, url) = FixtureSettings();

        var owner = Guid.Parse(Env("D03_FIXTURE_OWNER"));
        var assignee = Guid.Parse(Env("D03_FIXTURE_ASSIGNEE"));
        var now = legacy
            ? new DateTimeOffset(2026, 12, 1, 12, 0, 0, TimeSpan.Zero)
            : DateTimeOffset.UtcNow;
        var document = Document.Upload(
            owner,
            "Synthetic D03",
            new(2026, 1, 1),
            new(2026, 12, 31),
            "synthetic-d03.pdf",
            "%PDF-1.7\nsynthetic D03"u8.ToArray(),
            now
        );
        var source = document.Versions.Single();
        source.FileUrl = legacy ? $"documents/{document.Id}/{source.Id}" : $"d03/{source.Id:N}";
        var extra = Document
            .Upload(
                owner,
                "Synthetic unheld copy",
                new(2026, 1, 1),
                new(2026, 12, 31),
                "synthetic-extra.pdf",
                "%PDF-1.7\nsynthetic unheld"u8.ToArray(),
                now
            )
            .Versions.Single();
        extra.DocumentId = document.Id;
        extra.VersionNo = 2;
        extra.FileUrl = legacy ? $"documents/{document.Id}/{extra.Id}" : $"d03/{extra.Id:N}";
        document.Versions.Add(extra);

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
        var attachment = legacy
            ? review.AddAttachment(
                expert,
                "synthetic-legacy-attachment.pdf",
                "%PDF-1.7\nSynthetic legacy D03 fixture"u8.ToArray(),
                [],
                now.AddMinutes(-15)
            )
            : null;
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
        // A delivered case must be fixed once first, except for a serious breach.
        var (dispute, _) = review.OpenDispute(
            owner,
            ReviewDispute.SeriousBreach,
            "Synthetic dispute for erasure",
            now
        );
        dispute.ChangeAssignment(assignee, false);
        DisputeFileAccess? originalGrant = null;
        Guid? grantRequest = null;
        if (Environment.GetEnvironmentVariable("D03_ORIGINAL_GRANT") == "true")
        {
            originalGrant = new DisputeFileAccess(dispute.Id, source.Id);
            var id = originalGrant.Request(
                assignee,
                dispute.FileAccessRevision!.Value,
                "CHECK_ORIGINAL"
            );
            originalGrant.Approve(Guid.Parse(Env("D03__Reviewers__0")), id, dispute, now);
            grantRequest = id;
        }

        using var s3 = CreateClient(url);
        var storage = new SyntheticErasureStorage(s3, bucket);
        await storage.InitializeAsync(CancellationToken.None);
        if (attachment is not null)
        {
            foreach (var key in new[] { source.FileUrl!, extra.FileUrl!, attachment.FileUrl })
                await PutLegacyObjectAsync(s3, bucket, key);
        }
        else
        {
            await storage.PutFixtureAsync(source.Id, CancellationToken.None);
            await storage.PutFixtureAsync(extra.Id, CancellationToken.None);
        }

        var options = new DbContextOptionsBuilder<WorkflowDbContext>()
            .UseNpgsql(connection)
            .Options;
        await using var db = new WorkflowDbContext(options, FixtureProtection());
        var draft = Document.Upload(
            owner,
            "Synthetic unsubmitted draft",
            new(2026, 1, 1),
            new(2026, 12, 31),
            "synthetic-unsubmitted.pdf",
            "%PDF-1.7\nsynthetic D03"u8.ToArray(),
            now.AddDays(-80)
        );
        if (Environment.GetEnvironmentVariable("Fix06__Enabled") == "true")
        {
            db.Documents.Add(draft);
            var expired = Document.Upload(
                owner,
                "Expired",
                new(2026, 1, 1),
                new(2026, 12, 31),
                "expired.pdf",
                "%PDF-1.7\nsynthetic D03"u8.ToArray(),
                now.AddDays(-92)
            );
            var version = expired.Versions.Single();
            version.FileUrl = $"d03/{version.Id:N}";
            await storage.PutFixtureAsync(version.Id, CancellationToken.None);
            db.Documents.Add(expired);
            foreach (var days in new[] { 86, 92 })
            {
                var chat = Conversation.Create(owner, "Synthetic", now.AddDays(-days));
                db.Conversations.Add(chat);
                db.ChatMessages.Add(
                    ChatMessage.CreateUserMessage(
                        chat.Id,
                        "Synthetic",
                        null,
                        null,
                        now.AddDays(-days)
                    )
                );
                chat.Touch(now);
            }
        }
        db.Documents.Add(document);
        db.ReviewCases.Add(review);
        db.ReviewDisputes.Add(dispute);
        if (attachment is not null)
            db.ReviewAttachments.Add(attachment);
        if (originalGrant is not null)
            db.Set<DisputeFileAccess>().Add(originalGrant);
        await db.SaveChangesAsync();
        if (Environment.GetEnvironmentVariable("Fix06__Enabled") == "true")
        {
            // Probe the service in a transaction without changing the gateway scenario.
            await using var tx = await db.Database.BeginTransactionAsync();
            var stranger = Guid.NewGuid();
            db.Conversations.Add(Conversation.Create(stranger, "Control", now));
            await db.SaveChangesAsync();
            var step = new WorkflowClosureStep(db, [], []);
            var result = await step.ProcessAsync(owner, default);
            if (
                result is not { State: "Held", Reason: "ActiveReview" }
                || await db.Conversations.AnyAsync(c => c.UserId == owner)
                || !await db.Conversations.AnyAsync(c => c.UserId == stranger)
                || !await db.ReviewDisputes.AnyAsync(d => d.Id == dispute.Id)
                || !await db.Documents.AnyAsync(d => d.Id == document.Id)
                || await step.ProcessAsync(owner, default) != result
            )
            {
                throw new InvalidOperationException(
                    "Closure must preserve disputed material and unrelated conversations."
                );
            }
            await tx.RollbackAsync();
        }
        Console.WriteLine(
            JsonSerializer.Serialize(
                new
                {
                    document.Id,
                    DraftId = draft.Id,
                    CaseId = review.Id,
                    SourceId = source.Id,
                    ExtraId = extra.Id,
                    AttachmentId = attachment?.Id,
                    DisputeId = dispute.Id,
                    GrantRequest = grantRequest,
                }
            )
        );
    }

    [GeneratedRegex("^d03-[a-f0-9]{12}$", RegexOptions.CultureInvariant)]
    private static partial Regex FixtureName();
}
