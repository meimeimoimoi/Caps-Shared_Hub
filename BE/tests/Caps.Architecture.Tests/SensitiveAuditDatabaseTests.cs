using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Caps.Billing.Api.Controllers;
using Caps.Billing.Application.Features.Escrows;
using Caps.Billing.Infrastructure.Persistence;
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
using Caps.Workflow.Infrastructure.Integrations;
using Caps.Workflow.Infrastructure.Messaging;
using Caps.Workflow.Infrastructure.Persistence;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit.Abstractions;

namespace Caps.Architecture.Tests;

public sealed class SensitiveAuditDatabaseTests(ITestOutputHelper output)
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

        configuration["SensitiveAudit:RetentionEnabled"] = "false";
        var chat = expired with
        {
            Id = Guid.NewGuid(),
            Service = "workflow",
            EntityType = "AI_CONVERSATION",
            Action = "AI_ANSWER_FAILED",
            Detail = null,
        };
        var chatBoundary = chat with { Id = Guid.NewGuid(), OccurredAt = cutoff };
        var chatHeld = chat with { Id = Guid.NewGuid(), EntityId = held };
        var caseMove = chat with
        {
            Id = Guid.NewGuid(),
            EntityType = "REVIEW_CASE",
            Action = "CASE_COMPLETED",
        };
        var document = chat with
        {
            Id = Guid.NewGuid(),
            EntityType = "DOCUMENT",
            Action = "DOCUMENT_VERSION_ADDED",
        };
        var unknown = chat with { Id = Guid.NewGuid(), Action = "UNKNOWN_ACTION" };
        foreach (
            var entry in new[] { chat, chatBoundary, chatHeld, caseMove, document, unknown, chat }
        )
        {
            await policy.RecordAsync(entry, default);
        }
        Assert.Equal(1, await notification.AuditLogs.CountAsync(x => x.Id == chat.Id));
        Assert.Equal(0, await policy.PurgeAsync(default));
        configuration["SensitiveAudit:RetentionEnabled"] = "true";
        Assert.Equal(1, await policy.PurgeAsync(default));
        await policy.RecordAsync(chat, default);
        Assert.False(await notification.AuditLogs.AnyAsync(x => x.Id == chat.Id));
        var protectedIds = new[]
        {
            chatBoundary.Id,
            chatHeld.Id,
            caseMove.Id,
            document.Id,
            unknown.Id,
        };
        Assert.Equal(5, await notification.AuditLogs.CountAsync(x => protectedIds.Contains(x.Id)));

        var fresh = chat with
        {
            Id = Guid.NewGuid(),
            OccurredAt = Now.AddMinutes(30),
            Detail = """{"note":"PRIVATE_MARKER","result":"FAILED"}""",
        };
        await policy.RecordAsync(fresh, default);
        await policy.RecordAsync(
            fresh with
            {
                Id = Guid.NewGuid(),
                Service = "auth",
                EntityType = "AUTHENTICATION_LOG",
                Action = "AUTHENTICATION_LOG_INVESTIGATED",
            },
            default
        );
        await SensitiveReadSessionTests.CheckActivityEndpointAsync(connection.ConnectionString);
        var refused = document with { Id = Guid.NewGuid(), Action = "FILE_STORAGE_REFUSED" };
        configuration["SensitiveAudit:RetentionEnabled"] = "false";
        await policy.RecordAsync(refused, default);
        await policy.RecordAsync(refused with { Id = Guid.NewGuid(), EntityId = held }, default);
        await policy.RecordAsync(
            refused with
            {
                Id = Guid.NewGuid(),
                EntityType = "REVIEW_CASE",
            },
            default
        );
        configuration["SensitiveAudit:RetentionEnabled"] = "true";
        Assert.Equal(1, await policy.PurgeAsync(default));
        Assert.Equal(
            2,
            await notification.AuditLogs.CountAsync(x => x.Action == "FILE_STORAGE_REFUSED")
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
        await CheckSettlementRetentionAsync(
            workflow,
            source,
            heldDispute,
            accessId,
            connection.ConnectionString
        );
        var remaining = await workflow
            .Set<DisputeFileEvent>()
            .AsNoTracking()
            .Select(x => x.Id)
            .ToListAsync();
        Assert.Equal(new[] { pendingId, publishedId, heldId }.Order(), remaining.Order());
    }

    private async Task CheckSettlementRetentionAsync(
        WorkflowDbContext db,
        ReviewDispute source,
        ReviewDispute held,
        Guid eventId,
        string connection
    )
    {
        await using var billingDb = new BillingDbContext(
            new DbContextOptionsBuilder<BillingDbContext>().UseNpgsql(connection).Options
        );
        await billingDb.GetService<IRelationalDatabaseCreator>().CreateTablesAsync();
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        const string hold = "SensitiveAudit:HeldRecordIds:1";
        config["SensitiveAudit:HeldRecordIds:0"] = held.ReviewCaseId.ToString();
        var handler = new SettlementEndpoint(
            source.ReviewCaseId,
            new GetCaseSettlementDateHandler(new SettlementRepository(billingDb))
        );
        using var http = new HttpClient(handler) { BaseAddress = new Uri("http://billing.test/") };
        var billing = new BillingServiceClient(http, NullLogger<BillingServiceClient>.Instance);
        var cases = db.ReviewCases.Where(c =>
            c.Id == source.ReviewCaseId || c.Id == held.ReviewCaseId
        );
        var disputes = db.ReviewDisputes.Where(d => d.Id == source.Id || d.Id == held.Id);
        static DateTimeOffset At(int year, int month = 1, int day = 1) =>
            new(year, month, day, 0, 0, 0, TimeSpan.Zero);
        var close = At(2027, 2);
        var early = At(2027, 3);
        var late = At(2028, 9);
        var now = At(2038, 4);
        var former = At(2027, 1, 20);
        var events = db.Set<DisputeFileEvent>();
        var template = await events.AsNoTracking().SingleAsync(e => e.Id == eventId);
        db.ChangeTracker.Clear();

        async Task Check(
            string name,
            DateTimeOffset? settled,
            DateTimeOffset at,
            bool remove,
            DateTimeOffset? closed,
            bool complete = true
        )
        {
            DateTimeOffset? completed = complete ? At(2027) : null;
            await cases.ExecuteUpdateAsync(set =>
                set.SetProperty(c => c.Status, ReviewCaseStatus.Resolved)
                    .SetProperty(c => c.CompletedAt, completed)
            );
            await disputes.ExecuteUpdateAsync(set =>
                set.SetProperty(
                        d => d.Status,
                        closed == null ? ReviewDispute.Open : ReviewDispute.Resolved
                    )
                    .SetProperty(d => d.ClosedAt, closed)
            );
            if (!await events.AnyAsync(e => e.Id == eventId))
            {
                events.Add(template);
                await db.SaveChangesAsync();
                db.ChangeTracker.Clear();
            }
            var before = await events.CountAsync(e => e.Id == eventId);
            await billingDb
                .Settlements.Where(row => row.ReviewCaseId == source.ReviewCaseId)
                .ExecuteDeleteAsync();
            if (settled is { } date)
            {
                var escrow = Caps.Billing.Domain.Escrow.Hold(
                    Guid.NewGuid(),
                    source.ReviewCaseId,
                    100,
                    Now
                );
                billingDb.Settlements.Add(
                    Caps.Billing.Domain.Settlement.ForRelease(escrow, 10, date)
                );
                await billingDb.SaveChangesAsync();
                billingDb.ChangeTracker.Clear();
            }
            var deleted = await DisputeAccessRetentionWorker.PurgeAsync(
                db,
                at,
                config,
                billing,
                default
            );
            var after = await events.CountAsync(e => e.Id == eventId);
            output.WriteLine($"{name}: before={before} deleted={deleted} after={after}");
            Assert.Equal(1, before);
            Assert.Equal(remove ? 1 : 0, deleted);
            Assert.Equal(before - deleted, after);
        }

        await Check("01_missing", null, now, false, close);
        await Check("02_late", late, now, false, close);
        await Check("03_before", late, At(2038, 9).AddSeconds(-1), false, close);
        await Check("04_at", late, At(2038, 9), true, close);
        await Check("05_after", late, At(2038, 9, 2), true, close);
        await Check("06_early", early, now, true, close);
        await Check("07_recent", early, At(2037, 2, 28), false, close);
        await Check("08_closure_controls", former, At(2037, 2).AddSeconds(-1), false, close);
        await Check("09_reopened", early, now, false, null);
        await Check("10_reclosed", early, now, false, At(2036, 3));
        // The schema permits one dispute per case. Multiple closures are covered in ArchiveWindow tests.
        config[hold] = source.ReviewCaseId.ToString();
        await Check("13_hold", early, now, false, close);
        config[hold] = held.ReviewCaseId.ToString();
        await Check("16_missing_completion", early, now, false, close, false);
        await Check("17_closure_last", former, now, true, close);
        await Check("closure_at", former, At(2037, 2), true, close);
        await Check("leap_before", At(2028, 2, 29), At(2038, 2, 28).AddSeconds(-1), false, close);
        await Check("leap_closure", early, At(2038, 2, 28), true, At(2028, 2, 29));
        await Check("leap_day", At(2028, 2, 29), At(2038, 2, 28), true, close);
        handler.Mode = "timeout";
        await Check("timeout", early, now, false, close);
        handler.Mode = "unavailable";
        await Check("unavailable", early, now, false, close);
        handler.Mode = "wrong-case";
        await Check("wrong-case", early, now, false, close);
        handler.Mode = "malformed";
        await Check("malformed", early, now, false, close);
        handler.Mode = "";
        handler.DuringRead = () =>
        {
            config[hold] = source.ReviewCaseId.ToString();
            return Task.CompletedTask;
        };
        await Check("new_hold", early, now, false, close);
        config[hold] = held.ReviewCaseId.ToString();
        handler.DuringRead = () =>
            disputes.ExecuteUpdateAsync(set =>
                set.SetProperty(d => d.Status, ReviewDispute.Open)
                    .SetProperty(d => d.ClosedAt, (DateTimeOffset?)null)
            );
        await Check("reopened_during_lookup", early, now, false, close);
        handler.DuringRead = null;
        // Other rows with a pending outbox message or unrelated action must survive every pass.
        await Check("18_no_extra_year", early, At(2037, 4), true, close);

        // Run the actual hosted worker against a loopback Billing endpoint and a separate EF scope.
        await Check("network_before", early, At(2037, 3).AddSeconds(-1), false, close);
        var key = Guid.NewGuid().ToString("N");
        var builder = WebApplication.CreateBuilder(
            new WebApplicationOptions { EnvironmentName = "Production" }
        );
        builder.Logging.ClearProviders();
        builder.Configuration["InternalApi:Key"] = key;
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
        builder
            .Services.AddControllers()
            .AddApplicationPart(typeof(InternalEscrowsController).Assembly);
        builder.Services.AddDbContext<BillingDbContext>(o => o.UseNpgsql(connection));
        builder.Services.AddScoped<IQueryHandler<GetCaseSettlementDateQuery, DateTimeOffset?>>(
            sp => new GetCaseSettlementDateHandler(
                new SettlementRepository(sp.GetRequiredService<BillingDbContext>())
            )
        );
        await using var app = builder.Build();
        app.Urls.Add("http://127.0.0.1:0");
        app.UseExceptionHandler();
        app.MapControllers();
        await app.StartAsync();
        try
        {
            using var transport = new HttpClient(
                new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false }
            )
            {
                BaseAddress = new Uri(app.Urls.Single()),
                Timeout = TimeSpan.FromSeconds(5),
            };
            var remote = new BillingServiceClient(
                transport,
                NullLogger<BillingServiceClient>.Instance
            );
            Assert.Null(await remote.SettlementAsync(source.ReviewCaseId, default));
            Assert.Equal(
                0,
                await DisputeAccessRetentionWorker.PurgeAsync(db, now, config, remote, default)
            );
            Assert.True(await events.AnyAsync(x => x.Id == eventId));
            transport.DefaultRequestHeaders.Add("X-Internal-Key", key);
            Assert.Equal(early, await remote.SettlementAsync(source.ReviewCaseId, default));
            var services = new ServiceCollection();
            services.AddSingleton(remote);
            services.AddScoped(_ => new WorkflowDbContext(
                new DbContextOptionsBuilder<WorkflowDbContext>().UseNpgsql(connection).Options,
                new WorkflowContentProtection(new EphemeralDataProtectionProvider())
            ));
            await using var provider = services.BuildServiceProvider();
            config["SensitiveAudit:RetentionEnabled"] = "true";
            using var worker = new DisputeAccessRetentionWorker(
                provider.GetRequiredService<IServiceScopeFactory>(),
                config,
                new Clock(now),
                NullLogger<DisputeAccessRetentionWorker>.Instance
            );
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(12));
            await worker.StartAsync(timeout.Token);
            try
            {
                while (await events.AnyAsync(x => x.Id == eventId, timeout.Token))
                    await Task.Delay(50, timeout.Token);
            }
            finally
            {
                await worker.StopAsync(default);
            }
            Assert.False(await events.AnyAsync(x => x.Id == eventId));
            Assert.True(await events.AnyAsync(x => x.DisputeId == held.Id));
            output.WriteLine(
                "Loopback Billing: no key preserves evidence, authenticated worker removes only eligible records."
            );
        }
        finally
        {
            await app.StopAsync();
        }
    }

    // Transport is in-process; exercise the Billing controller, handler and PostgreSQL reader.
    private sealed class SettlementEndpoint(Guid caseId, GetCaseSettlementDateHandler reader)
        : HttpMessageHandler
    {
        public string Mode { get; set; } = "";
        public Func<Task>? DuringRead { get; set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken ct
        )
        {
            Assert.Equal(HttpMethod.Get, request.Method);
            Assert.Equal(
                $"/internal/escrows/{caseId:D}/settlement-date",
                request.RequestUri?.AbsolutePath
            );
            if (DuringRead is not null)
                await DuringRead();
            if (Mode == "timeout")
                throw new TaskCanceledException();
            if (Mode == "unavailable")
                return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
            var controller = new InternalEscrowsController
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new Microsoft.AspNetCore.Http.DefaultHttpContext(),
                },
            };
            var result = await controller.SettlementDate(caseId, reader, ct);
            var body = Assert.IsType<OkObjectResult>(result).Value;
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = Mode switch
                {
                    "malformed" => new StringContent("{"),
                    "wrong-case" => JsonContent.Create(
                        new { CaseId = Guid.NewGuid(), SettledAt = Now }
                    ),
                    _ => JsonContent.Create(body),
                },
            };
        }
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
        // A delivered case must be fixed once first, except for a serious breach.
        var (dispute, _) = request.OpenDispute(
            client,
            ReviewDispute.SeriousBreach,
            "Synthetic dispute",
            Now.AddHours(1)
        );
        db.AddRange(document, version, request, dispute);
        await db.SaveChangesAsync();
        return dispute;
    }

    private sealed class Clock(DateTimeOffset? at = null) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => at ?? Now;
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
