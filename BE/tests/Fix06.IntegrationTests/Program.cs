using System.Net;
using System.Net.Sockets;
using Caps.Auth.Application;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.Features.Passwords;
using Caps.Auth.Domain.Users;
using Caps.Auth.Infrastructure;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Billing.Domain;
using Caps.Billing.Infrastructure;
using Caps.Billing.Infrastructure.Persistence;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Persistence;
using Caps.Contracts;
using Caps.Expert.Application;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Infrastructure;
using Caps.Expert.Infrastructure.Persistence;
using Caps.Expert.Infrastructure.Storage;
using Caps.Notification.Data;
using Caps.Notification.Email;
using Caps.Notification.Entities;
using Caps.Notification.Features.AuthEmails;
using Caps.Notification.Features.ExpertDecisions;
using Caps.Workflow.Infrastructure.Persistence;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Npgsql;

var connection = new NpgsqlConnectionStringBuilder(
    Environment.GetEnvironmentVariable("FIX06_DISPOSABLE_DB")
);
if (
    connection.Host != "127.0.0.1"
    || !System.Text.RegularExpressions.Regex.IsMatch(
        connection.Database ?? "",
        "^d03-[0-9a-f]{12}$"
    )
    || connection.Port == 5432
)
{
    throw new InvalidOperationException("Only an ephemeral local database is allowed.");
}
var clock = TimeProvider.System;
var now = clock.GetUtcNow();
var fixture = new LocalFixturePolicy(Guid.NewGuid(), clock);
fixture.Publish([]);
var owner = Guid.NewGuid();
var reviewer = Guid.NewGuid();
var stranger = Guid.NewGuid();
static void Check(bool ok, string message)
{
    if (!ok)
        throw new InvalidOperationException(message);
    Console.WriteLine("PASS " + message);
}
static async Task Denied(Func<Task> act)
{
    try
    {
        await act();
    }
    catch (AppException)
    {
        return;
    }
    throw new InvalidOperationException("Expected access denied");
}

var expertServices = new ServiceCollection();
expertServices.AddLogging();
expertServices.AddExpertInfrastructure(connection.ConnectionString);
await using (var provider = expertServices.BuildServiceProvider())
{
    var db = provider.GetRequiredService<ExpertDbContext>();
    await db.Database.MigrateAsync();
    var profile = ExpertProfile.Create(owner, "Fixture", now);
    var app = ExpertApplication.Open(profile.Id, null, owner, now).Application;
    db.ExpertProfiles.Add(profile);
    db.ExpertApplications.Add(app);
    await db.SaveChangesAsync();
    var staleProfile = ExpertProfile.Create(
        Guid.NewGuid(),
        "Synthetic inactive application",
        now.AddDays(-100)
    );
    var stale = ExpertApplication
        .Open(staleProfile.Id, null, staleProfile.UserId, now.AddDays(-100))
        .Application;
    var cv = ExpertEvidence.Create(
        stale,
        staleProfile.UserId,
        ApplicationRules.CvCode,
        "synthetic.pdf",
        "application/pdf",
        10,
        now.AddDays(-100)
    );
    cv.MarkExtracted("{}", now.AddDays(-99));
    db.ExpertProfiles.Add(staleProfile);
    db.ExpertApplications.Add(stale);
    db.ExpertEvidences.Add(cv);
    await db.SaveChangesAsync();
    var port = int.Parse(
        Environment.GetEnvironmentVariable("FIX06_S3")!,
        System.Globalization.CultureInfo.InvariantCulture
    );
    var storageOptions = Options.Create(
        new StorageOptions
        {
            ServiceUrl = $"http://127.0.0.1:{port}",
            AccessKey = connection.Database!,
            SecretKey = connection.Password!,
            Bucket = connection.Database!,
            CreateBucket = true,
        }
    );
    using var scanner = new ManagedFileScan(new ConfigurationBuilder().Build(), "expert", "");
    using var storage = new S3ObjectStorage(
        storageOptions,
        NullLogger<S3ObjectStorage>.Instance,
        scanner,
        new ExpertEvidenceProtection(new EphemeralDataProtectionProvider())
    );
    await storage.PutAsync(cv.FileUrl, "%PDF-1.7 x"u8.ToArray(), "application/pdf", default);
    var maintenance = new LocalEvidenceMaintenance(db, storage, fixture, clock);
    await maintenance.SweepAsync(default);
    Check(
        await db.ExpertEvidences.AnyAsync(e => e.Id == cv.Id),
        "evidence inventory saved before object deletion"
    );
    await db.Database.ExecuteSqlInterpolatedAsync(
        $"""
        INSERT INTO expert.evidence_basis_local(evidence_id,application_updated,held)
        VALUES({cv.Id},{stale.UpdatedAt},true)
        """
    );
    await maintenance.SweepAsync(default);
    Check(
        await db.ExpertEvidences.AnyAsync(e => e.Id == cv.Id),
        "a new hold blocks the second purge pass"
    );
    await db.Database.ExecuteSqlInterpolatedAsync(
        $"""
        UPDATE expert.evidence_basis_local SET held=false, withdrawn_at={now.AddDays(
            -40
        )} WHERE evidence_id={cv.Id}
        """
    );
    await maintenance.SweepAsync(default);
    Check(
        await db.ExpertEvidences.AnyAsync(e => e.Id == cv.Id),
        "changed evidence basis requires a fresh inventory"
    );
    var settingsPath = Path.Combine(fixture.Folder, "settings.json");
    fixture.Publish([new("sweep", 7, now.AddDays(-1), false)]);
    Check(fixture.Get("sweep", 5, 1, 15) == 7, "approved sweep interval");
    await File.WriteAllTextAsync(settingsPath, "{");
    try
    {
        await maintenance.SweepAsync(default);
        throw new InvalidOperationException("Erasure must pause on malformed configuration.");
    }
    catch (InvalidDataException)
    {
        Check(
            !fixture.IsAvailable()
                && fixture.Get("sweep", 5, 1, 15) == 7
                && await db.ExpertEvidences.AnyAsync(e => e.Id == cv.Id),
            "unreadable policy blocks evidence erasure while preserving the last schedule"
        );
    }
    fixture.Publish([]);
    await maintenance.SweepAsync(default);
    Check(
        !await db.ExpertEvidences.AnyAsync(e => e.Id == cv.Id),
        "expired CV and extraction cleared after SeaweedFS confirmation"
    );
    // An identity image stored before a restart opens afterwards with the same key ring, never with another one.
    var keyRing = Directory.CreateTempSubdirectory("fix06-keys-");
    var otherRing = Directory.CreateTempSubdirectory("fix06-keys-");
    static ExpertEvidenceProtection Keys(DirectoryInfo ring) =>
        ExpertEvidenceProtection.FromConfiguration(
            new ConfigurationBuilder()
                .AddInMemoryCollection(
                    new Dictionary<string, string?>
                    {
                        ["EvidenceProtection:KeyRingPath"] = ring.FullName,
                    }
                )
                .Build(),
            new Microsoft.Extensions.Hosting.Internal.HostingEnvironment
            {
                EnvironmentName = "Development",
            }
        );
    IdentityDocumentStorage IdentityStore(ExpertEvidenceProtection keys) =>
        new(
            Options.Create(
                new StorageOptions
                {
                    ServiceUrl = storageOptions.Value.ServiceUrl,
                    AccessKey = storageOptions.Value.AccessKey,
                    SecretKey = storageOptions.Value.SecretKey,
                    IdentityBucket = connection.Database + "-identity",
                    CreateBucket = true,
                    AllowUnscannedIdentity = true,
                }
            ),
            NullLogger<S3ObjectStorage>.Instance,
            scanner,
            keys
        );
    var identityKey = $"identity/{Guid.NewGuid():N}";
    var identityImage = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3 };
    using (var beforeRestart = IdentityStore(Keys(keyRing)))
    {
        await beforeRestart.PutAsync(identityKey, identityImage, "image/png", default);
    }
    using (var afterRestart = IdentityStore(Keys(keyRing)))
    {
        await using var reopened = await afterRestart.OpenAsync(identityKey, default);
        using var copy = new MemoryStream();
        await reopened.CopyToAsync(copy);
        Check(
            copy.ToArray().AsSpan().SequenceEqual(identityImage),
            "an identity image saved before a restart opens again with the same key ring"
        );
    }
    using (var wrongKeys = IdentityStore(Keys(otherRing)))
    {
        var refused = false;
        try
        {
            await using var _ = await wrongKeys.OpenAsync(identityKey, default);
        }
        catch (AppException error) when (error.Code == "EXPERT_EVIDENCE_PROTECTION_UNAVAILABLE")
        {
            refused = true;
        }
        Check(refused, "another key ring cannot open the identity image and stops safely");
    }
    // The reviewer opens a submitted image only while holding the application; unsent or erased ones stay closed.
    using (var reviewStore = IdentityStore(Keys(keyRing)))
    {
        var applicantId = Guid.NewGuid();
        var reviewProfile = ExpertProfile.Create(applicantId, "Identity review fixture", now);
        var reviewApp = ExpertApplication
            .Open(reviewProfile.Id, null, applicantId, now)
            .Application;
        var sent = IdentityDocument.Create(
            reviewApp,
            applicantId,
            IdentityDocument.Passport,
            "image/png",
            identityImage.Length,
            now
        );
        var unsent = IdentityDocument.Create(
            reviewApp,
            applicantId,
            IdentityDocument.Residence,
            "image/png",
            identityImage.Length,
            now
        );
        await reviewStore.PutAsync(sent.StorageKey, identityImage, "image/png", default);
        db.ExpertProfiles.Add(reviewProfile);
        db.ExpertApplications.Add(reviewApp);
        db.ExpertApplicationEvents.Add(reviewApp.Submit(applicantId, now));
        sent.MarkSubmitted(now);
        db.IdentityDocuments.AddRange(sent, unsent);
        db.Entry(reviewApp).Property(x => x.ClaimedAt).CurrentValue = now;
        db.Entry(reviewApp).Property(x => x.ClaimedByUserId).CurrentValue = reviewer;
        await db.SaveChangesAsync();
        var openForReview =
            new Caps.Expert.Application.Features.Identity.OpenIdentityDocumentForReviewHandler(
                new ExpertApplicationRepository(db),
                new IdentityDocumentRepository(db),
                reviewStore,
                new ExpertPolicyProvider(db, new ExpertPolicyOptions()),
                clock
            );
        async Task<string?> Refusal(Guid documentId, Guid who)
        {
            try
            {
                var file = await openForReview.HandleAsync(
                    new(reviewApp.Id, documentId, who),
                    default
                );
                await file.Content.DisposeAsync();
                return null;
            }
            catch (AppException error)
            {
                return error.Code;
            }
        }
        var opened = await openForReview.HandleAsync(new(reviewApp.Id, sent.Id, reviewer), default);
        using var shown = new MemoryStream();
        await opened.Content.CopyToAsync(shown);
        await opened.Content.DisposeAsync();
        Check(
            shown.ToArray().AsSpan().SequenceEqual(identityImage),
            "the reviewer holding the application opens the submitted identity image"
        );
        Check(
            await Refusal(sent.Id, stranger) == "REVIEW_NOT_CLAIMED"
                && await Refusal(unsent.Id, reviewer) == "EVIDENCE_NOT_FOUND",
            "another reviewer and an unsent identity image are refused"
        );
        sent.MarkErased(IdentityDocument.EraseReasons.PurposeEnded, now);
        db.IdentityDocuments.Update(sent);
        await db.SaveChangesAsync();
        Check(
            await Refusal(sent.Id, reviewer) == "EVIDENCE_NOT_FOUND",
            "an erased identity image cannot be opened, even by the reviewer"
        );
        await reviewStore.DeleteAsync(sent.StorageKey, default);
    }
    using (var holdStore = IdentityStore(Keys(keyRing)))
    {
        await IdentityHoldFixture.RunAsync(
            connection.ConnectionString,
            holdStore,
            identityImage,
            Check
        );
    }
    using (var cleanup = IdentityStore(Keys(keyRing)))
    {
        await cleanup.DeleteAsync(identityKey, default);
    }
    keyRing.Delete(true);
    otherRing.Delete(true);
    var options = new StorageOptions();
    var identityProtection = new ExpertEvidenceProtection(new EphemeralDataProtectionProvider());
    LocalIdentityVault Vault(TimeProvider providerClock) =>
        new(
            db,
            new ExpertPolicyProvider(db, new ExpertPolicyOptions()),
            fixture,
            identityProtection,
            Options.Create(options),
            providerClock
        );
    var vault = Vault(clock);
    const string kind = EvidenceRetention.Front;
    var image = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWioAAAAASUVORK5CYII="
    );
    await Denied(() => vault.UploadAsync(app.Id, stranger, kind, image, default));
    await Denied(() => vault.UploadAsync(app.Id, owner, kind, image, default));
    // Simulate only the transport response for the one exact generated image on a random loopback port.
    async Task<Guid> Upload(string side = kind)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        options.LocalFileScanPort = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var uploading = vault.UploadAsync(app.Id, owner, side, image, deadline.Token);
        using var peer = await listener.AcceptTcpClientAsync(deadline.Token);
        await using var stream = peer.GetStream();
        var bytes = new byte[image.Length + 14];
        await stream.ReadExactlyAsync(bytes, deadline.Token);
        if (!bytes.AsSpan(10, image.Length).SequenceEqual(image))
            throw new InvalidDataException();
        await stream.WriteAsync("stream: OK\0"u8.ToArray(), deadline.Token);
        return await uploading;
    }
    var old = await Upload();
    var version = await Upload();
    var path = Path.Combine(fixture.Folder, "fix06-identity", $"{app.Id:N}-{kind}.json");
    Check(
        old != version
            && File.Exists(Path.Combine(Path.GetDirectoryName(path)!, $"{old:N}.receipt"))
            && !File.ReadAllText(path)
                .Contains(Convert.ToBase64String(image), StringComparison.Ordinal),
        "encrypted replacement and receipt"
    );
    var draft = await vault.PreviewAsync(app.Id, owner, kind, false, default);
    await draft.Image.DisposeAsync();
    const string back = EvidenceRetention.Back;
    var second = await Upload(back);
    var secondPath = Path.Combine(Path.GetDirectoryName(path)!, $"{app.Id:N}-{back}.json");
    var submittedEvent = app.Submit(owner, clock.GetUtcNow());
    db.ExpertApplicationEvents.Add(submittedEvent);
    db.Entry(app).Property(x => x.ClaimedAt).CurrentValue = clock.GetUtcNow();
    db.Entry(app).Property(x => x.ClaimedByUserId).CurrentValue = reviewer;
    await db.SaveChangesAsync();
    var queued = await db
        .NotificationOutbox.AsNoTracking()
        .SingleOrDefaultAsync(x => x.Id == submittedEvent.Id);
    Check(
        queued?.MessageType == nameof(AuditRecordedEvent)
            && queued.Payload.Contains(
                "\"APPLICATION_" + submittedEvent.ToStatus + "\"",
                StringComparison.Ordinal
            ),
        "a Gate 1 submission queues one activity event under its history row's id (4C)"
    );
    await Denied(() => vault.PreviewAsync(app.Id, owner, kind, false, default));
    await Denied(() => vault.PreviewAsync(app.Id, stranger, kind, true, default));
    var view = await vault.PreviewAsync(app.Id, reviewer, kind, true, default);
    await view.Image.DisposeAsync();
    var hold = Guid.NewGuid();
    await vault.HoldAsync(app.Id, reviewer, kind, version, hold, false, default);
    await Denied(() => vault.VerifyAsync(app.Id, reviewer, kind, version, default));
    await Denied(() => vault.HoldAsync(app.Id, reviewer, kind, version, hold, true, default));
    await Denied(() => vault.HoldAsync(app.Id, owner, kind, version, hold, true, default));
    await vault.HoldAsync(app.Id, stranger, kind, version, hold, true, default);
    db.Entry(app).Property(x => x.ClaimedByUserId).CurrentValue = stranger;
    db.Entry(app).Property(x => x.ClaimedAt).CurrentValue = clock.GetUtcNow();
    await db.SaveChangesAsync();
    await Denied(() => vault.PreviewAsync(app.Id, reviewer, kind, true, default));
    await Denied(() => vault.VerifyAsync(app.Id, stranger, kind, version, default));
    view = await vault.PreviewAsync(app.Id, stranger, kind, true, default);
    await view.Image.DisposeAsync();
    await vault.VerifyAsync(app.Id, stranger, kind, version, default);
    await Denied(() => vault.PreviewAsync(app.Id, stranger, kind, true, default));
    Check(
        File.ReadAllText(path).Contains("\"Sealed\":null", StringComparison.Ordinal)
            && !await db.ExpertEvidences.AnyAsync(),
        "claim change, hold, verification, image removal and isolation from EV-01"
    );
    var audit = File.ReadAllText(path);
    Check(
        audit.Split("review-open", StringSplitOptions.None).Length == 3
            && audit.Contains("release", StringComparison.Ordinal)
            && !audit.Contains(Convert.ToBase64String(image), StringComparison.Ordinal),
        "two successful staff opens and independent release retained without image data"
    );
    var submitted = app.SubmittedAt!.Value;
    var later = Vault(new FixtureClock(submitted.AddDays(7)));
    await later.SweepAsync(default);
    Check(
        File.ReadAllText(secondPath).Contains("pending-warning", StringComparison.Ordinal),
        "identity waiting seven days is flagged"
    );
    later = Vault(new FixtureClock(submitted.AddDays(30)));
    await later.SweepAsync(default);
    Check(
        File.ReadAllText(secondPath).Contains("review-required", StringComparison.Ordinal),
        "identity awaiting review survives the 30-day checkpoint"
    );
    var warning = (await later.ReviewQueueAsync(reviewer, default)).Single();
    Check(
        warning.Stage == "review-required"
            && !warning.CanRecord
            && warning.Version == second
            && (await later.ReviewQueueAsync(owner, default)).Count == 0,
        "only outstanding identity metadata is listed, without applicant self-review"
    );
    var decision = new DateTimeOffset(submitted.AddDays(31).Ticks / 10 * 10, TimeSpan.Zero);
    db.Entry(app).Property(a => a.Status).CurrentValue =
        ExpertApplicationStatus.NeedMoreInformation;
    app.Touch(decision);
    await db.SaveChangesAsync();
    var response = decision.AddDays(2);
    later = Vault(new FixtureClock(decision));
    var item = (await later.ReviewQueueAsync(reviewer, default)).Single();
    Check(
        item.Stage == "response-required"
            && item.CanRecord
            && item.Anchor == decision
            && !(await later.ReviewQueueAsync(stranger, default)).Single().CanRecord,
        "the assigned reviewer cannot record their own response deadline"
    );
    await Denied(() =>
        later.RecordResponseAsync(app.Id, stranger, back, second, decision, response, default)
    );
    await Denied(() =>
        later.RecordResponseAsync(
            app.Id,
            reviewer,
            back,
            second,
            decision.AddSeconds(-1),
            response,
            default
        )
    );
    await Denied(() =>
        later.RecordResponseAsync(app.Id, owner, back, second, decision, response, default)
    );
    await Denied(() =>
        later.RecordResponseAsync(app.Id, reviewer, back, version, decision, response, default)
    );
    await later.RecordResponseAsync(app.Id, reviewer, back, second, decision, response, default);
    await Denied(() =>
        later.RecordResponseAsync(app.Id, reviewer, back, second, decision, decision, default)
    );
    var recorded = (await later.ReviewQueueAsync(reviewer, default)).Single();
    Check(
        !recorded.CanRecord
            && recorded.Deadline == response
            && recorded.Stage == "awaiting-response",
        "confirmed response deadline is immutable in the queue"
    );
    db.ExpertApplicationEvents.Add(app.Resubmit(owner, null, decision.AddDays(1)));
    await db.SaveChangesAsync();
    await Vault(new FixtureClock(response)).SweepAsync(default);
    Check(
        !File.ReadAllText(secondPath).Contains("\"Sealed\":null", StringComparison.Ordinal),
        "resubmission retains a valid first upload and invalidates the old response deadline"
    );
    db.Entry(app).Property(a => a.Status).CurrentValue = ExpertApplicationStatus.NotEligible;
    app.Touch(response);
    await db.SaveChangesAsync();
    later = Vault(new FixtureClock(response));
    await later.SweepAsync(default);
    Check(
        File.ReadAllText(secondPath).Contains("response-required", StringComparison.Ordinal),
        "no automatic erasure without a matching decision and response deadline"
    );
    await later.RecordResponseAsync(
        app.Id,
        reviewer,
        back,
        second,
        response,
        response.AddDays(3),
        default
    );
    await Vault(new FixtureClock(response.AddDays(3).AddTicks(-1))).SweepAsync(default);
    Check(
        !File.ReadAllText(secondPath).Contains("\"Sealed\":null", StringComparison.Ordinal),
        "rejected proof remains until its response window ends"
    );
    await Vault(new FixtureClock(response.AddDays(3))).SweepAsync(default);
    Check(
        File.ReadAllText(secondPath).Contains("\"Sealed\":null", StringComparison.Ordinal),
        "matching response expiry clears only its own version"
    );
}
var billingServices = new ServiceCollection();
billingServices.AddLogging();
billingServices.AddBillingInfrastructure(connection.ConnectionString);
await using (var provider = billingServices.BuildServiceProvider())
{
    var db = provider.GetRequiredService<BillingDbContext>();
    await db.Database.MigrateAsync();
    var payment = PaymentTransaction.StartTopup(owner, 50000, 1234567890, now);
    payment.SetCheckout("https://example.invalid/checkout", now.AddMinutes(15));
    db.PaymentTransactions.Add(payment);
    await db.SaveChangesAsync();
    var failed = PaymentTransaction.StartTopup(stranger, 50000, 1234567891, now.AddDays(-55));
    failed.MarkFailed();
    db.PaymentTransactions.Add(failed);
    await db.SaveChangesAsync();
    var financial = new LocalFinancialReview(db, fixture, clock);
    await financial.SweepAsync(default);
    var support = Guid.NewGuid();
    await db.Database.ExecuteSqlInterpolatedAsync(
        $"""
        INSERT INTO billing.support_review_local (id,payment,purpose,held,movement,reconciled)
        VALUES({support},{failed.Id},{(int)
            FinancialRetention.Purpose.NoMovement},false,false,{now.AddDays(-50)})
        """
    );
    async Task<string> Stage()
    {
        await financial.SweepAsync(default);
        return await db
            .Database.SqlQuery<string>(
                $"""SELECT stage AS "Value" FROM billing.support_review_local WHERE id={support}"""
            )
            .SingleAsync();
    }
    fixture.Publish([new("failed", 30, now.AddDays(-1), false)]);
    Check(await Stage() == "Retain", "an older payment keeps its original schedule");
    fixture.Publish([new("failed", 30, now.AddDays(-60), false)]);
    Check(
        await Stage() == "ReviewAncillary",
        "approved no-movement window applied to reconciled support only"
    );
    failed.MarkSucceeded(50000, now);
    await db.SaveChangesAsync();
    Check(await Stage() == "NeedsClassification", "late funds invalidate a no-movement decision");
    fixture.Publish([]);
    var repository = new PaymentTransactionRepository(db);
    Check(
        await repository.FindActiveAsync(owner, null, 50000, now, default) == payment.Id
            && await repository.FindActiveAsync(stranger, null, 50000, now, default) == null
            && await repository.FindActiveAsync(owner, null, 10000, now, default) == null
            && await repository.FindActiveAsync(owner, null, 50000, now.AddMinutes(15), default)
                == null,
        "pending lookup is bound to owner, amount and server expiry"
    );
    payment.MarkSucceeded(50000, now.AddMinutes(16));
    await db.SaveChangesAsync();
    db.ChangeTracker.Clear();
    var paid = await db.PaymentTransactions.SingleAsync(p => p.Id == payment.Id);
    Check(
        paid.CheckoutUrl is null
            && paid.IsSucceeded
            && await repository.FindActiveAsync(owner, null, 50000, now, default) == null,
        "late payment persists success and clears checkout in PostgreSQL"
    );
}
var authServices = new ServiceCollection();
authServices.AddLogging();
authServices.AddSingleton(clock);
authServices.AddSingleton<IRequestOrigin, NoRequestOrigin>();
authServices.AddAuthInfrastructure(connection.ConnectionString);
await using (var provider = authServices.BuildServiceProvider())
{
    var db = provider.GetRequiredService<AuthDbContext>();
    await db.Database.MigrateAsync();
    await LocalClosureJournal.InitializeAsync(db, default);
    var hasher = provider.GetRequiredService<IPasswordHasher>();
    var password = Guid.NewGuid().ToString("N");
    var user = User.Register("fixture@example.invalid", "Sample", hasher.Hash(password), now);
    user.VerifyEmail(now);
    db.Users.Add(user);
    await db.SaveChangesAsync();
    var journal = new LocalClosureJournal(
        db,
        user.Id,
        operators: [owner],
        reviewers: [owner, reviewer]
    );
    var options = new AuthOptions();
    var sessions = new SessionIssuer(
        null!,
        null!,
        provider.GetRequiredService<IRefreshTokenRepository>(),
        provider.GetRequiredService<ISessionRevocationOutbox>(),
        provider.GetRequiredService<IAuthenticationLog>(),
        options,
        clock
    );
    var revocations = new TestRevocations();
    var handler = new RequestLocalClosureHandler(
        [journal],
        provider.GetRequiredService<IUserRepository>(),
        hasher,
        sessions,
        revocations,
        provider.GetRequiredService<IUnitOfWork>(),
        options,
        clock
    );
    var key = Guid.NewGuid();
    await Denied(() => handler.HandleAsync(new(user.Id, "wrong", key, true), default));
    var receipt = await handler.HandleAsync(new(user.Id, password, key, true), default);
    await Denied(() => handler.HandleAsync(new(user.Id, password, Guid.NewGuid(), true), default));
    await Denied(() => sessions.IssueAsync(user, default));
    var track = new TrackLocalClosureHandler([journal]);
    await Denied(() => track.HandleAsync(new(Guid.NewGuid()), default));
    var noticeOptions = new DbContextOptionsBuilder<NotificationDbContext>()
        .UseNpgsql(
            connection.ConnectionString,
            options =>
                options.MigrationsHistoryTable("__EFMigrationsHistory_Notification", "notification")
        )
        .Options;
    await using var inbox = new NotificationDbContext(noticeOptions);
    await inbox.Database.MigrateAsync();
    inbox.Notifications.Add(UserNotification.Create(user.Id, Guid.NewGuid(), "fixture", "{}", now));
    inbox.Notifications.Add(
        UserNotification.Create(stranger, Guid.NewGuid(), "fixture", "{}", now)
    );
    await inbox.SaveChangesAsync();
    var notice = new NotificationClosureStep(inbox);
    Check(
        await FixtureClosure.RunAsync(inbox, notice, user.Id, clock, default)
            && !await FixtureClosure.RunAsync(inbox, notice, user.Id, clock, default)
            && !await inbox.Notifications.AnyAsync(n => n.UserId == user.Id)
            && await inbox.Notifications.AnyAsync(n => n.UserId == stranger),
        "inbox cleanup is owner-scoped and repeated delivery is safe"
    );
    await using var billingProvider = billingServices.BuildServiceProvider();
    var billing = billingProvider.GetRequiredService<BillingDbContext>();
    var balance = CreditWallet.Open(user.Id, now);
    balance.Credit(50000, now);
    billing.CreditWallets.Add(balance);
    await billing.SaveChangesAsync();
    await FixtureClosure.RunAsync(
        billing,
        new BillingClosureStep(billing),
        user.Id,
        clock,
        default
    );
    await using var expertProvider = expertServices.BuildServiceProvider();
    var expert = expertProvider.GetRequiredService<ExpertDbContext>();
    await FixtureClosure.RunAsync(expert, new ExpertClosureStep(expert), user.Id, clock, default);
    var first = await track.HandleAsync(new(key), default);
    var next =
        first.Receipts.Single(r => r.Service == "Billing").Recheck
        ?? throw new InvalidOperationException();
    var step = new BillingClosureStep(billing);
    Check(
        !await FixtureClosure.RunAsync(
            billing,
            step,
            user.Id,
            new FixtureClock(next.AddSeconds(-1)),
            default
        ) && await FixtureClosure.RunAsync(billing, step, user.Id, new FixtureClock(next), default),
        "held balance is checked exactly at the scheduled retry without another request"
    );
    var result = await track.HandleAsync(new(key), default);
    Check(
        result.Pending.Contains("Recovery")
            && !result.Pending.Contains("Notification")
            && !result.Pending.Contains("Expert")
            && result.Status == "AwaitingObligations"
            && result.AcknowledgeBy == WorkCalendar.WeekendsOnly.AddWorkingDays(result.Received, 2)
            && result.CompleteBy == result.Received.AddDays(20)
            && result.Receipts.Single(r => r.Service == "Billing").Recheck == next.AddDays(1)
            && result.Receipts.Any(r => r.Service == "Billing" && r.State == "Held")
            && await billing
                .CreditWallets.AsNoTracking()
                .AnyAsync(w => w.UserId == user.Id && w.Balance == 50000),
        "independent receipts, missing recovery confirmation and preserved balance"
    );
    await Denied(() => journal.WorkAsync(stranger, default));
    var extension = new ClosureReview(
        default,
        "Extension",
        Guid.NewGuid(),
        "ComplexReview",
        10,
        default,
        default
    );
    await Denied(() =>
        journal.ReviewAsync(owner, result.Ticket, extension with { Days = 21 }, null, default)
    );
    await Denied(() =>
        journal.ReviewAsync(
            owner,
            result.Ticket,
            extension with
            {
                Service = "Recovery",
                Days = 0,
                Reason = "RestoreVerified",
            },
            null,
            default
        )
    );
    await journal.ReviewAsync(owner, result.Ticket, extension, null, default);
    var request = (await journal.WorkAsync(reviewer, default))!.Reviews.Single();
    await Denied(() => journal.ReviewAsync(owner, result.Ticket, request, true, default));
    await journal.ReviewAsync(reviewer, result.Ticket, request with { Days = 20 }, true, default);
    await Denied(() =>
        journal.ReviewAsync(
            owner,
            result.Ticket,
            extension with
            {
                Evidence = Guid.NewGuid(),
            },
            null,
            default
        )
    );
    var extended = await track.HandleAsync(new(key), default);
    Check(
        extended.CompleteBy == result.CompleteBy.AddDays(10)
            && extended.ExtendedDays == 10
            && extended.Pending.Contains("Recovery"),
        "delegated extension is immutable, independently reviewed and applied only once"
    );
    db.ChangeTracker.Clear();
    Check(
        result.Ticket == receipt.Ticket
            && result.Pending.Contains("Billing")
            && !(await db.Users.SingleAsync(u => u.Id == user.Id)).CanSignIn
            && revocations.Version > 0
            && await db.SessionRevocations.AnyAsync(),
        "closure reauthentication, sign-in block, revocation outbox, private tracking and pending obligations"
    );

    // Keep the retry and its receipt before the real storage proof timestamp.
    var intakeAt = now.AddDays(-2);
    var plain = User.Register(
        "empty-account@example.invalid",
        "Synthetic",
        hasher.Hash(password),
        intakeAt.AddDays(-2)
    );
    plain.VerifyEmail(intakeAt.AddDays(-2));
    db.Users.Add(plain);
    var avatar = UserAvatar.Create(plain.Id);
    avatar.Replace(
        Convert.FromBase64String(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWioAAAAASUVORK5CYII="
        ),
        intakeAt.AddDays(-2)
    );
    db.UserAvatars.Add(avatar);
    await db.SaveChangesAsync();
    var probe = new ClosureProbe(connection, plain.Id);
    await probe.CaptureAsync();
    var clean = new LocalClosureJournal(
        db,
        plain.Id,
        external: true,
        operators: [owner],
        reviewers: [reviewer]
    );
    var intake = new RequestLocalClosureHandler(
        [clean],
        provider.GetRequiredService<IUserRepository>(),
        hasher,
        sessions,
        revocations,
        provider.GetRequiredService<IUnitOfWork>(),
        options,
        new FixtureClock(intakeAt)
    );
    var tracking = Guid.NewGuid();
    var started = await intake.HandleAsync(new(plain.Id, password, tracking, true), default);
    var lookup = new TrackLocalClosureHandler([clean]);
    Check(
        started.CompleteBy == started.Received.AddDays(30),
        "third-party intake has one 30 day deadline"
    );
    var workflowProtection = new Caps.Workflow.Infrastructure.Security.WorkflowContentProtection(
        new EphemeralDataProtectionProvider()
    );
    await using var workflow = new WorkflowDbContext(
        new DbContextOptionsBuilder<WorkflowDbContext>()
            .UseNpgsql(
                connection.ConnectionString,
                o => o.MigrationsHistoryTable("__EFMigrationsHistory_Workflow", "workspace")
            )
            .Options,
        workflowProtection
    );
    await workflow.Database.MigrateAsync();
    // 4C: an AI chat turn and its deletion reach the activity log as ids and codes, never as the text typed
    var chat = new Caps.Workflow.Domain.Workspace.Conversation
    {
        UserId = plain.Id,
        Title = "Secret title 4C",
    };
    var asked = Caps.Workflow.Domain.Workspace.ChatMessage.CreateUserMessage(
        chat.Id,
        "My tax code 0312345678",
        null,
        null,
        DateTimeOffset.UtcNow
    );
    workflow.Conversations.Add(chat);
    workflow.ChatMessages.Add(asked);
    await workflow.SaveChangesAsync();
    workflow.Conversations.Remove(chat);
    await workflow.SaveChangesAsync();
    var chatEvents = await workflow
        .EventOutbox.AsNoTracking()
        .Where(x =>
            x.MessageType == typeof(AuditRecordedEvent).FullName
            && x.Payload.Contains(chat.Id.ToString())
        )
        .ToListAsync();
    Check(
        chatEvents.Count == 3
            && chatEvents.Any(x => x.Id == chat.Id)
            && chatEvents.Any(x => x.Id == asked.Id && x.Payload.Contains("AI_QUESTION_SENT"))
            && chatEvents.Any(x => x.Payload.Contains("AI_CONVERSATION_DELETED"))
            && chatEvents.All(x =>
                !x.Payload.Contains("0312345678") && !x.Payload.Contains("Secret title")
            ),
        "an AI chat question and its deletion are logged without the question or the title (4C)"
    );
    await ArchiveFixture.RunAsync(
        workflow,
        workflowProtection,
        connection,
        Check,
        Denied,
        plain.Id,
        started.Received
    );
    await FixtureClosure.RunAsync(billing, step, plain.Id, clock, default);
    await FixtureClosure.RunAsync(inbox, notice, plain.Id, clock, default);
    await FixtureClosure.RunAsync(expert, new ExpertClosureStep(expert), plain.Id, clock, default);
    var unverified = await lookup.HandleAsync(new(tracking), default);
    Check(
        unverified.Pending.SequenceEqual(["Storage", "Recovery"]) && unverified.Status == "Partial",
        "all four services confirmed but storage and recovery remain pending"
    );
    async Task Attest(string service, string reason)
    {
        var proof = new ClosureReview(
            default,
            service,
            Guid.NewGuid(),
            reason,
            0,
            default,
            default
        );
        await Denied(() => clean.ReviewAsync(owner, started.Ticket, proof, null, default));
        var evidence = await probe.VerifyAsync(db, started.Ticket, service);
        var available = (await clean.WorkAsync(owner, default))!.Proofs.Single();
        Check(
            available.Service == service && available.Evidence == evidence,
            service + " offers only a verified receipt for the current ticket"
        );
        proof = proof with { Evidence = evidence };
        await clean.ReviewAsync(owner, started.Ticket, proof, null, default);
        var pending = (await clean.WorkAsync(reviewer, default))!.Reviews.Single();
        if (service == "Storage")
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE identity.closure_proof_local SET revoked_at=now() WHERE evidence={evidence}"
            );
            await Denied(() => clean.ReviewAsync(reviewer, started.Ticket, pending, true, default));
            await clean.ReviewAsync(reviewer, started.Ticket, pending, false, default);
            proof = proof with { Evidence = await probe.VerifyAsync(db, started.Ticket, service) };
            await clean.ReviewAsync(owner, started.Ticket, proof, null, default);
            pending = (await clean.WorkAsync(reviewer, default))!.Reviews.Single();
        }
        await clean.ReviewAsync(reviewer, started.Ticket, pending, true, default);
        await Denied(() => clean.ReviewAsync(reviewer, started.Ticket, pending, true, default));
    }
    await Attest("Storage", "InventoryVerified");
    Check(
        (await lookup.HandleAsync(new(tracking), default)).Pending.SequenceEqual(["Recovery"]),
        "storage proof does not substitute for recovery proof"
    );
    await Attest("Recovery", "RestoreVerified");
    var completed = await lookup.HandleAsync(new(tracking), default);
    var closed = await db.Users.AsNoTracking().SingleAsync(u => u.Id == plain.Id);
    Check(
        completed.Status == "Completed"
            && completed.Receipts.Length == 7
            && closed.Status == UserStatus.Closed
            && !closed.CanSignIn
            && closed.Email != "empty-account@example.invalid"
            && closed.EmailVerifiedAt == null,
        "verified object inventory, isolated avatar recovery replay and dual review complete the empty account"
    );
}

if (
    int.TryParse(Environment.GetEnvironmentVariable("FIX06_MAILPIT"), out var smtpPort)
    && smtpPort > 1024
)
{
    const string recipient = "fixture@example.invalid";
    const string marker = "PRIVATE_MARKER_06";
    var mailer = new SmtpEmailSender(
        Options.Create(
            new SmtpOptions
            {
                Host = "127.0.0.1",
                Port = smtpPort,
                EnableSsl = false,
                From = "sender@example.invalid",
            }
        )
    );
    var business = ExpertDecisionEmailTemplate.Build(
        new ReviewCaseInfoRequestedEvent(
            Guid.NewGuid(),
            Guid.NewGuid(),
            owner,
            recipient,
            marker,
            now.AddDays(1),
            now
        ),
        recipient,
        "https://example.invalid/me"
    );
    var account = AuthEmailTemplate.Build(
        new AuthEmailRequestedEvent(
            Guid.NewGuid(),
            recipient,
            "VERIFY_EMAIL",
            "https://example.invalid/verify",
            now.AddDays(1),
            "123456",
            now.AddMinutes(5),
            marker
        )
    );
    var decision = ExpertDecisionEmailTemplate.Build(
        new ReviewCaseStatusChangedEvent(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "REQUESTED",
            "EXPERT_DECLINED",
            marker,
            owner,
            recipient,
            Guid.NewGuid(),
            now
        ),
        recipient,
        "https://example.invalid/me"
    );
    var messages = new List<EmailMessage>
    {
        new(recipient, business.Subject, business.Text, business.Html, []),
        new(recipient, account.Subject, account.Text, account.Html, []),
        new(recipient, decision.Subject, decision.Text, decision.Html, []),
    };
    foreach (
        var purpose in new[] { "RESET_PASSWORD", "APPEAL", "APPEAL_ANSWERED", "ACCOUNT_REINSTATED" }
    )
    {
        var notice = AuthEmailTemplate.Build(
            new AuthEmailRequestedEvent(
                Guid.NewGuid(),
                recipient,
                purpose,
                "https://example.invalid/account",
                now.AddDays(1),
                "123456",
                now.AddMinutes(5),
                marker
            )
        );
        messages.Add(new(recipient, notice.Subject, notice.Text, notice.Html, []));
    }
    Check(
        messages.Select(x => x.Subject).Distinct().Count() == 7,
        "distinct synthetic email templates"
    );
    foreach (var message in messages)
    {
        if (
            (message.Subject + message.Text + message.Html).Contains(
                marker,
                StringComparison.Ordinal
            )
        )
        {
            throw new InvalidDataException("Email exposed a private field");
        }
        await mailer.SendAsync(message, default);
    }
    Check(
        account.Html.Contains("123456", StringComparison.Ordinal)
            && account.Text.Contains("123456", StringComparison.Ordinal)
            && messages
                .Where(x => x.Subject != account.Subject)
                .All(x => !(x.Text + x.Html).Contains("123456", StringComparison.Ordinal)),
        "verification code present only in intended synthetic mail"
    );
}

internal sealed class FixtureClock(DateTimeOffset instant) : TimeProvider
{
    public override DateTimeOffset GetUtcNow() => instant;
}

/// <summary>Outside a request there is no client address, port or trace.</summary>
internal sealed class NoRequestOrigin : IRequestOrigin
{
    public IPAddress? IpAddress => null;
    public int? SourcePort => null;
    public string? CorrelationId => null;
}

internal sealed class TestRevocations : ISessionRevocationStore
{
    internal int Version { get; private set; }

    public Task RevokeAllAsync(Guid userId, int tokenVersion, CancellationToken ct)
    {
        Version = tokenVersion;
        return Task.CompletedTask;
    }

    public Task RevokeTokenAsync(string tokenId, DateTimeOffset expiresAt, CancellationToken ct) =>
        throw new NotSupportedException();

    public Task<bool?> IsRevokedAsync(
        Guid userId,
        int tokenVersion,
        string? tokenId,
        CancellationToken ct
    ) => throw new NotSupportedException();
}
