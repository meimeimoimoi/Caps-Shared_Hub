using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Messaging;
using Caps.Expert.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.Features.Identity;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Infrastructure;
using Caps.Expert.Infrastructure.Jobs;
using Caps.Expert.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

internal static class IdentityHoldFixture
{
    private sealed class TestStore(IIdentityDocumentStorage inner) : IIdentityDocumentStorage
    {
        public string? FailKey { get; set; }
        public int Puts { get; private set; }

        public Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct)
        {
            Puts++;
            return inner.PutAsync(key, content, contentType, ct);
        }

        public Task<Stream> OpenAsync(string key, CancellationToken ct) => inner.OpenAsync(key, ct);

        public Task DeleteAsync(string key, CancellationToken ct) =>
            key == FailKey ? throw new IOException("Fixture outage") : inner.DeleteAsync(key, ct);

        public Task DeleteQuietlyAsync(string key) => inner.DeleteQuietlyAsync(key);
    }

    private sealed class BeforeLock(ExpertDbContext db, Func<Task> before) : IApplicantLock
    {
        public async Task AcquireAsync(Guid userId, CancellationToken ct)
        {
            await before();
            await new ApplicantLock(db).AcquireAsync(userId, ct);
        }
    }

    public static async Task RunAsync(
        string connection,
        IIdentityDocumentStorage inner,
        byte[] image,
        Action<bool, string> check
    )
    {
        var now = TimeProvider.System.GetUtcNow();
        var owner = Guid.NewGuid();
        var admin = Guid.NewGuid();
        var applicant = new Applicant(owner, "hold@example.invalid", true);
        var profile = ExpertProfile.Create(owner, "Fixture", now.AddDays(-3));
        var app = ExpertApplication.Open(profile.Id, null, owner, now.AddDays(-3)).Application;
        var store = new TestStore(inner);
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddExpertInfrastructure(connection);
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton(new ExpertPolicyOptions());
        services.AddSingleton<IIdentityDocumentStorage>(store);
        services.AddScoped<IApplicationLoader, ApplicationLoader>();
        services.AddScoped<IApplicationDescriber, ApplicationDescriber>();
        services.AddScoped<IReapplicationChecker, ReapplicationChecker>();
        services.AddScoped<IRealtimeNotifier, NoRealtimeNotifier>();
        services.AddScoped<ChangeIdentityHoldHandler>();
        services.AddScoped<UploadIdentityDocumentHandler>();
        services.AddScoped<RemoveIdentityDocumentHandler>();
        await using var provider = services.BuildServiceProvider();
        await using var scope = provider.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ExpertDbContext>();
        db.ExpertProfiles.Add(profile);
        db.ExpertApplications.Add(app);
        IdentityDocument Version(string kind) =>
            IdentityDocument.Create(app, owner, kind, "image/png", image.Length, now.AddDays(-2));
        var front = Version(IdentityDocument.Front);
        var back = Version(IdentityDocument.Back);
        var residence = Version(IdentityDocument.Residence);
        var passport = Version(IdentityDocument.Passport);
        foreach (var doc in new[] { front, back, residence, passport })
        {
            await inner.PutAsync(doc.StorageKey, image, "image/png", default);
            db.IdentityDocuments.Add(doc);
        }
        await db.SaveChangesAsync();

        var decision = ExpertApplicationEvent.Record(
            app.Id,
            admin,
            "SUBMITTED",
            "NOT_ELIGIBLE",
            "PRIVATE_NOTE",
            now
        );
        db.ExpertApplicationEvents.Add(decision);
        scope
            .ServiceProvider.GetRequiredService<IAuditTrail>()
            .Record(
                AuditActions.Application,
                app.Id,
                AuditActions.EligibilityDecided,
                admin,
                now,
                new { note = "PRIVATE_NOTE" }
            );
        await db.SaveChangesAsync();
        var decisions = await db
            .NotificationOutbox.Where(x => x.Payload.Contains(app.Id.ToString()))
            .ToListAsync();
        check(
            decisions.Count == 1
                && decisions[0].Id == decision.Id
                && decisions[0].Payload.Contains("ELIGIBILITY_DECIDED")
                && !decisions[0].Payload.Contains("PRIVATE_NOTE"),
            "one Gate 1 decision receipt, no duplicate transition or private note"
        );

        async Task<Guid> Change(
            IdentityDocument doc,
            string code,
            Guid? release = null,
            Guid? actor = null
        )
        {
            await using var action = provider.CreateAsyncScope();
            var reference =
                release == null
                    ? null
                    : await db
                        .IdentityDocumentHolds.Where(h => h.Id == release)
                        .Select(h => h.CaseCode)
                        .SingleAsync();
            return await action
                .ServiceProvider.GetRequiredService<ChangeIdentityHoldHandler>()
                .HandleAsync(
                    new(
                        actor ?? admin,
                        app.Id,
                        doc.Id,
                        reference,
                        release,
                        release == null ? code : null
                    ),
                    default
                );
        }
        async Task Expect(string error, Func<Task> action)
        {
            try
            {
                await action();
            }
            catch (AppException e) when (e.Code == error)
            {
                return;
            }
            throw new InvalidOperationException("Expected " + error);
        }
        async Task<bool> Live(IdentityDocument doc)
        {
            await db.Entry(doc).ReloadAsync();
            if (doc.IsErased)
                return false;
            await using var content = await inner.OpenAsync(doc.StorageKey, default);
            return content.ReadByte() == image[0];
        }
        var first = await Change(front, "KN-01");
        var second = await Change(front, "DT-02");
        await Expect("IDENTITY_HOLD_CONFLICT", () => Change(front, "kn-01"));
        await Expect("IDENTITY_HOLD_CONFLICT", () => Change(residence, "DT-02", first));
        await Expect("SELF_REVIEW_NOT_ALLOWED", () => Change(front, "DT-02", second, owner));
        await using (var attempt = provider.CreateAsyncScope())
        {
            await Expect(
                "EVIDENCE_LOCKED",
                () =>
                    attempt
                        .ServiceProvider.GetRequiredService<RemoveIdentityDocumentHandler>()
                        .HandleAsync(new(applicant, front.Kind), default)
            );
        }
        await using (var attempt = provider.CreateAsyncScope())
        {
            await Expect(
                "EVIDENCE_LOCKED",
                () =>
                    attempt
                        .ServiceProvider.GetRequiredService<UploadIdentityDocumentHandler>()
                        .HandleAsync(new(applicant, front.Kind, image), default)
            );
        }
        check(
            store.Puts == 0 && await Live(front),
            "EV-01 rejects duplicate, mismatched and self holds; manual removal and replacement leave the held version intact"
        );

        // Pause after inventory and place a hold through an independent transaction before deletion.
        Guid? late = null;
        services.AddScoped<IApplicantLock>(sp => new BeforeLock(
            sp.GetRequiredService<ExpertDbContext>(),
            async () =>
            {
                late ??= await Change(residence, "KN-LATE");
            }
        ));
        await using var sweepProvider = services.BuildServiceProvider();
        var sweep = new IdentityDocumentSweepJob(
            sweepProvider.GetRequiredService<IServiceScopeFactory>(),
            TimeProvider.System,
            NullLogger<IdentityDocumentSweepJob>.Instance
        );
        await Change(front, "KN-01", first);
        store.FailKey = back.StorageKey;
        passport.MarkSubmitted(passport.UploadedAt);
        db.Entry(app).Property(x => x.Status).CurrentValue = ExpertApplicationStatus.NotEligible;
        db.Entry(app).Property(x => x.EarliestReapplyAt).CurrentValue = now.AddDays(1);
        await db.SaveChangesAsync();
        await sweep.SweepAsync(default);
        check(
            late != null
                && await Live(residence)
                && await Live(front)
                && await Live(back)
                && await Live(passport),
            "EV-01 rechecks a late hold, a second case, a failed delete and the explanation window"
        );
        store.FailKey = null;
        await Change(residence, "KN-LATE", late);
        await Change(front, "DT-02", second);
        check(await Live(front), "releasing the final hold does not delete the image");
        var again = await Change(front, "KN-01");
        await Expect("IDENTITY_HOLD_CONFLICT", () => Change(front, "KN-01", first));
        var passportHold = await Change(passport, "DT-03");
        db.Entry(app).Property(x => x.EarliestReapplyAt).CurrentValue = now.AddMinutes(-1);
        await db.SaveChangesAsync();
        await sweep.SweepAsync(default);
        check(
            await Live(front)
                && await Live(passport)
                && !await Live(back)
                && !await Live(residence),
            "EV-01 retry removes only due versions; a reopened case and held passport survive expiry"
        );
        await Change(front, "KN-01", again);
        await Change(passport, "DT-03", passportHold);
        await sweep.SweepAsync(default);
        await sweep.SweepAsync(default);
        await Expect("EVIDENCE_LOCKED", () => Change(passport, "KN-04"));
        check(
            !await Live(front)
                && !await Live(passport)
                && IdentityDocument.CompletesLegalEvidence([passport], now)
                && await db.IdentityDocumentHolds.CountAsync(x =>
                    x.DocumentId == front.Id
                    && x.ReleasedAt != null
                    && x.ReleasedBy == admin
                    && x.PlacedBy == admin
                ) == 3,
            "EV-01 cleanup is repeatable and retains submission and hold receipts without reviving erased versions"
        );
        var trail = await db
            .NotificationOutbox.AsNoTracking()
            .Where(x => x.Payload.Contains(app.Id.ToString()))
            .Select(x => x.Payload)
            .ToListAsync();
        check(
            trail.Count(x => x.Contains("IDENTITY_HOLD_PLACED")) == 5
                && trail.Count(x => x.Contains("IDENTITY_HOLD_RELEASED")) == 5
                && trail.Count(x => x.Contains("IDENTITY_ERASED")) == 4
                && trail.All(x =>
                    !x.Contains("KN-") && !x.Contains("DT-") && !x.Contains("identity/")
                ),
            "hold, release and cleanup receipts contain no case reference or storage key"
        );
    }
}
