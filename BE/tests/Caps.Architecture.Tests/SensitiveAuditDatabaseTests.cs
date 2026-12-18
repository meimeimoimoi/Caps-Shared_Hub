using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Entities;
using Caps.Notification.Features.AuditLogs;
using Caps.Notification.Features.Notifications;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Messaging;
using Caps.Workflow.Infrastructure.Persistence;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Npgsql;

namespace Caps.Architecture.Tests;

public sealed class SensitiveAuditDatabaseTests
{
    private const string ConnectionVariable = "SHAREDHUB_04D_TEST_POSTGRES";
    private static readonly DateTimeOffset Now = new(2026, 12, 15, 10, 0, 0, TimeSpan.Zero);

    [IsolatedPostgresFact]
    public async Task Policies_use_event_time_and_preserve_held_records()
    {
        var connection = new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable(ConnectionVariable)
        );
        Assert.Equal("127.0.0.1", connection.Host);
        Assert.NotEqual(5432, connection.Port);
        Assert.StartsWith("sharedhub_04d_fixture_", connection.Database);

        await using var notification = OpenNotification(connection.ConnectionString);
        Assert.True(await notification.Database.EnsureCreatedAsync());
        var actor = Guid.NewGuid();
        var investigator = Guid.NewGuid();
        var otherRole = Guid.NewGuid();
        var held = Guid.NewGuid();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["SensitiveAudit:DownloadAlertsEnabled"] = "true",
                    ["SensitiveAudit:AlertRecipients:0"] = investigator.ToString(),
                    ["SensitiveAudit:AlertRecipients:1"] = actor.ToString(),
                    ["SensitiveAudit:AlertRecipients:2"] = otherRole.ToString(),
                    ["SensitiveAudit:AlertRecipients:3"] = investigator.ToString(),
                    ["SensitiveAudit:AuthLookupKey"] = "fixture-auth-key",
                    ["SensitiveAudit:HeldRecordIds:0"] = held.ToString(),
                }
            )
            .Build();
        using var auth = new AuthStub([investigator, actor]);
        using var http = new HttpClient(auth, disposeHandler: false)
        {
            BaseAddress = new Uri("http://auth.test/"),
        };
        var accountNames = new AuditAccountNameClient(http, configuration);
        var policy = new SensitiveAuditPolicy(
            notification,
            configuration,
            new Clock(),
            accountNames: accountNames
        );
        var records = Enumerable.Range(0, 6).Select(_ => Guid.NewGuid()).ToArray();
        for (var index = 0; index < 4; index++)
        {
            Assert.Empty(await policy.RecordAsync(Download(actor, records[index], index), default));
        }
        Assert.Empty(await policy.RecordAsync(Download(actor, records[0], 4), default));
        Assert.Empty(
            await policy.RecordAsync(Download(actor, records[4], 4, redacted: true), default)
        );
        Assert.Empty(
            await policy.RecordAsync(Download(actor, records[4], 4, failed: true), default)
        );
        Assert.Empty(await policy.RecordAsync(Download(Guid.NewGuid(), records[4], 4), default));
        var fifth = Download(actor, records[4], 5);
        await using var second = OpenNotification(connection.ConnectionString);
        var concurrent = new SensitiveAuditPolicy(
            second,
            configuration,
            new Clock(),
            accountNames: accountNames
        );
        var results = await Task.WhenAll(
            policy.RecordAsync(fifth, default),
            concurrent.RecordAsync(Download(actor, records[5], 6, workflow: true), default)
        );
        Assert.Equal(investigator, Assert.Single(results.SelectMany(result => result)).UserId);
        Assert.Empty(await policy.RecordAsync(fifth, default));
        Assert.Single(await notification.Notifications.AsNoTracking().ToListAsync());
        Assert.True(await accountNames.CanReceiveAlertsAsync(investigator, default));
        Assert.False(await accountNames.CanReceiveAlertsAsync(otherRole, default));
        var alert = Assert.Single(results.SelectMany(result => result));
        var inbox = new NotificationsController(
            new SignedInAccount(investigator),
            notification,
            new Clock(),
            accountNames
        );
        var visible = Assert
            .IsType<ApiResponse<NotificationListResponse>>(
                Assert.IsType<OkObjectResult>(await inbox.List(default)).Value
            )
            .Data!;
        Assert.Equal(alert.Id, Assert.Single(visible.Items).Id);
        configuration["SensitiveAudit:AlertRecipients:0"] = null;
        configuration["SensitiveAudit:AlertRecipients:3"] = null;
        Assert.False(await accountNames.CanReceiveAlertsAsync(investigator, default));
        var ordinaryNotice = UserNotification.Create(
            investigator,
            Guid.NewGuid(),
            "FIXTURE_NOTICE",
            "{}",
            Now
        );
        notification.Notifications.Add(ordinaryNotice);
        await notification.SaveChangesAsync();
        var afterRemoval = Assert
            .IsType<ApiResponse<NotificationListResponse>>(
                Assert.IsType<OkObjectResult>(await inbox.List(default)).Value
            )
            .Data!;
        Assert.Equal(ordinaryNotice.Id, Assert.Single(afterRemoval.Items).Id);
        Assert.Equal(1, afterRemoval.UnreadCount);
        await Assert.ThrowsAsync<AppException>(() => inbox.MarkRead(alert.Id, default));
        await inbox.MarkAllRead(default);
        Assert.Null(
            await notification
                .Notifications.AsNoTracking()
                .Where(row => row.Id == alert.Id)
                .Select(row => row.ReadAt)
                .SingleAsync()
        );
        Assert.NotNull(
            await notification
                .Notifications.AsNoTracking()
                .Where(row => row.Id == ordinaryNotice.Id)
                .Select(row => row.ReadAt)
                .SingleAsync()
        );
        configuration["SensitiveAudit:AlertRecipients:0"] = investigator.ToString();

        var delayed = Guid.NewGuid();
        foreach (var index in new[] { 1, 2, 3, 4 })
        {
            Assert.Empty(
                await policy.RecordAsync(Download(delayed, records[index], index + 6), default)
            );
        }
        Assert.Empty(await policy.RecordAsync(Download(delayed, records[0], -1), default));
        var delayedNotices = await policy.RecordAsync(Download(delayed, records[0], 0), default);
        Assert.Equal(2, delayedNotices.Count);
        Assert.Contains(delayedNotices, notice => notice.UserId == investigator);
        var precise = Guid.NewGuid();
        for (var index = 0; index < 4; index++)
        {
            Assert.Empty(
                await policy.RecordAsync(Download(precise, records[index], index), default)
            );
        }
        var preciseFifth = Download(precise, records[4], 4) with
        {
            OccurredAt = Now.AddMinutes(4).AddTicks(1),
        };
        Assert.Equal(2, (await policy.RecordAsync(preciseFifth, default)).Count);

        auth.Available = false;
        Assert.False(await accountNames.CanReceiveAlertsAsync(investigator, default));
        var unverifiedActor = Guid.NewGuid();
        for (var index = 0; index < 5; index++)
        {
            Assert.Empty(
                await policy.RecordAsync(Download(unverifiedActor, records[index], index), default)
            );
        }
        Assert.Equal(
            5,
            await notification.Notifications.CountAsync(notice =>
                notice.Type == SensitiveAuditPolicy.DownloadAlert
            )
        );
        Assert.True(
            await notification.AuditLogs.AnyAsync(x =>
                x.Action == SensitiveAuditPolicy.DownloadAlert && x.ActorUserId == unverifiedActor
            )
        );
        Assert.Equal(
            4,
            await notification.AuditLogs.CountAsync(x =>
                x.Action == SensitiveAuditPolicy.DownloadAlert
            )
        );

        var cutoff = Now.AddMonths(-12);
        var expired = Download(actor, Guid.NewGuid(), 0) with { OccurredAt = cutoff.AddHours(-1) };
        var kept = expired with { Id = Guid.NewGuid(), EntityId = held };
        var boundary = expired with { Id = Guid.NewGuid(), OccurredAt = cutoff };
        var decision = expired with { Id = Guid.NewGuid(), Action = "FINAL_APPROVED" };
        foreach (var entry in new[] { expired, kept, boundary, decision })
        {
            await policy.RecordAsync(entry, default);
        }
        Assert.Equal(0, await policy.PurgeAsync(default));
        configuration["SensitiveAudit:RetentionEnabled"] = "true";
        Assert.Equal(1, await policy.PurgeAsync(default));
        await policy.RecordAsync(expired, default);
        Assert.False(await notification.AuditLogs.AnyAsync(x => x.Id == expired.Id));
        Assert.Equal(
            3,
            await notification.AuditLogs.CountAsync(x =>
                x.Id == kept.Id || x.Id == boundary.Id || x.Id == decision.Id
            )
        );

        await using var workflow = new WorkflowDbContext(
            new DbContextOptionsBuilder<WorkflowDbContext>()
                .UseNpgsql(connection.ConnectionString)
                .Options,
            new WorkflowContentProtection(new EphemeralDataProtectionProvider())
        );
        await workflow.GetService<IRelationalDatabaseCreator>().CreateTablesAsync();
        var source = await CreateDisputeAsync(workflow);
        var heldDispute = await CreateDisputeAsync(workflow);
        var accessId = Guid.NewGuid();
        var pendingId = Guid.NewGuid();
        var publishedId = Guid.NewGuid();
        var heldId = Guid.NewGuid();
        var oldTime = cutoff.AddDays(-1);
        workflow.AddRange(
            new DisputeFileEvent(
                accessId,
                source.Id,
                Guid.NewGuid(),
                actor,
                null,
                "SERVER_WRITE_COMPLETED",
                null,
                oldTime
            ),
            new DisputeFileEvent(
                pendingId,
                source.Id,
                Guid.NewGuid(),
                actor,
                null,
                "ALLOW_ORIGINAL",
                null,
                oldTime
            ),
            new DisputeFileEvent(
                publishedId,
                source.Id,
                Guid.NewGuid(),
                actor,
                null,
                "PUBLISH_IMAGE_PREVIEW",
                null,
                oldTime
            ),
            new DisputeFileEvent(
                heldId,
                heldDispute.Id,
                Guid.NewGuid(),
                actor,
                null,
                "DENY_ORIGINAL",
                null,
                oldTime
            ),
            new EventOutboxEntry
            {
                Id = pendingId,
                MessageType = nameof(AuditRecordedEvent),
                Payload = "{}",
                CreatedAt = oldTime,
            }
        );
        await workflow.SaveChangesAsync();
        // Both disputes are closed. The explicitly held case must still be excluded from cleanup.
        await workflow
            .ReviewDisputes.Where(dispute =>
                dispute.Id == source.Id || dispute.Id == heldDispute.Id
            )
            .ExecuteUpdateAsync(set =>
                set.SetProperty(dispute => dispute.Status, ReviewDispute.Resolved)
            );
        Assert.Equal(
            1,
            await DisputeAccessRetentionWorker.PurgeAsync(
                workflow,
                Now,
                [heldDispute.ReviewCaseId],
                default
            )
        );
        var remaining = await workflow
            .Set<DisputeFileEvent>()
            .AsNoTracking()
            .Select(x => x.Id)
            .ToListAsync();
        Assert.Equal(new[] { pendingId, publishedId, heldId }.Order(), remaining.Order());
    }

    private static NotificationDbContext OpenNotification(string connection) =>
        new(new DbContextOptionsBuilder<NotificationDbContext>().UseNpgsql(connection).Options);

    private static AuditRecordedEvent Download(
        Guid actor,
        Guid record,
        int minute,
        bool workflow = false,
        bool redacted = false,
        bool failed = false
    ) =>
        new(
            Guid.NewGuid(),
            workflow || redacted ? "workflow" : "expert",
            workflow || redacted ? "REVIEW_CASE" : "EXPERT_APPLICATION",
            record,
            SensitiveAuditPolicy.Access,
            actor,
            JsonSerializer.Serialize(
                new
                {
                    disclosure = "ORIGINAL",
                    outcome = failed ? "SEND_FAILED" : "SERVER_WRITE_COMPLETED",
                    fileId = Guid.NewGuid(),
                    previewRevision = redacted ? Guid.NewGuid().ToString("N") : null,
                }
            ),
            Now.AddMinutes(minute)
        );

    private static async Task<ReviewDispute> CreateDisputeAsync(WorkflowDbContext db)
    {
        var client = Guid.NewGuid();
        var expert = Guid.NewGuid();
        var profile = Guid.NewGuid();
        var document = new Document
        {
            OwnerUserId = client,
            Title = "Synthetic audit fixture",
            PeriodStart = new DateOnly(2026, 1, 1),
            PeriodEnd = new DateOnly(2026, 12, 31),
        };
        var version = new DocumentVersion
        {
            DocumentId = document.Id,
            VersionNo = 1,
            VersionType = "DRAFT",
            Content = "{}",
            ContentHash = "synthetic",
            CreatedBy = client,
        };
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
            30
        );
        var request = ReviewCase
            .Request(
                client,
                null,
                document.Id,
                version.Id,
                offer,
                "Synthetic review",
                null,
                ReviewCase.ContractVersion,
                Now.AddHours(-2)
            )
            .Case;
        request.ConfirmPayment(Now.AddHours(-2));
        request.Accept(profile, expert, Now.AddHours(-1));
        request.Deliver(
            profile,
            expert,
            ReviewCase.Verified,
            "Synthetic delivery",
            null,
            ["Test"],
            true,
            Now
        );
        var (dispute, _) = request.OpenDispute(
            client,
            "OBLIGATION_NOT_MET",
            "Synthetic dispute",
            Now.AddHours(1)
        );
        db.AddRange(document, version, request, dispute);
        await db.SaveChangesAsync();
        return dispute;
    }

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class SignedInAccount(Guid id) : ICurrentUser
    {
        public string UserId => id.ToString();
        public string? Email => null;
        public string AccountStatus => "ACTIVE";
        public string? TokenId => null;
        public DateTimeOffset? TokenExpiresAt => null;
        public bool IsAuthenticated => true;
    }

    private sealed class AuthStub(Guid[] reviewers) : HttpMessageHandler
    {
        public bool Available { get; set; } = true;

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken ct
        )
        {
            if (!Available)
                return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);

            if (
                request.Method == HttpMethod.Post
                && request.RequestUri?.AbsolutePath == "/internal/audit-accounts/alert-recipients"
            )
            {
                var candidates = await request.Content!.ReadFromJsonAsync<Guid[]>(ct);
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = JsonContent.Create(
                        new { success = true, data = candidates!.Intersect(reviewers).ToArray() }
                    ),
                };
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        }
    }

    private sealed class IsolatedPostgresFactAttribute : FactAttribute
    {
        public IsolatedPostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(ConnectionVariable)))
            {
                Skip = $"Set {ConnectionVariable} to a new isolated fixture database.";
            }
        }
    }
}
