using System.Text.Json;
using static Caps.Workflow.Application.Features.Documents.DocumentErasure;

internal static class DocumentErasureScenario
{
    public static async Task RunAsync()
    {
        var sandbox = Directory.CreateTempSubdirectory("caps-d03-synthetic-");
        var live = sandbox.CreateSubdirectory("live");
        var restored = sandbox.CreateSubdirectory("restore-quarantine");
        var journal = Path.Combine(sandbox.FullName, "request.json");
        var ct = CancellationToken.None;
        var now = new DateTimeOffset(2026, 12, 18, 8, 0, 0, TimeSpan.Zero);
        var owner = Guid.NewGuid();
        var version = Guid.NewGuid();
        var original = new Copy(Guid.NewGuid(), version);
        var preview = new Copy(Guid.NewGuid(), version);
        var export = new Copy(Guid.NewGuid(), Guid.NewGuid());
        var backupCopy = new Copy(Guid.NewGuid(), Guid.NewGuid());
        var inventory = new[] { original, preview, export, backupCopy };

        await using var exclusive = File.Open(
            Path.Combine(sandbox.FullName, "request.lock"),
            FileMode.OpenOrCreate,
            FileAccess.ReadWrite,
            FileShare.None
        );

        foreach (var copy in inventory)
        {
            await File.WriteAllTextAsync(CopyPath(live, copy.Id), "Synthetic D03 content", ct);
            await File.WriteAllTextAsync(CopyPath(restored, copy.Id), "Synthetic older backup", ct);
        }

        ExpectRejected<UnauthorizedAccessException>(() =>
            Start(Guid.NewGuid(), owner, Guid.NewGuid(), now, inventory)
        );
        var request = Start(Guid.NewGuid(), owner, owner, now, inventory);
        await SaveAsync(request, ct);

        var assignee = new Staff(Guid.NewGuid(), CanResolveDisputes: true, CanReviewHolds: false);
        var reviewer = new Staff(Guid.NewGuid(), CanResolveDisputes: false, CanReviewHolds: true);
        var unrelated = new Staff(Guid.NewGuid(), CanResolveDisputes: true, CanReviewHolds: false);
        var firstHold = Guid.NewGuid();
        var secondHold = Guid.NewGuid();
        var firstCase = Guid.NewGuid();
        var secondCase = Guid.NewGuid();

        ExpectRejected<UnauthorizedAccessException>(() =>
            ProposeHold(
                request,
                firstHold,
                firstCase,
                assignee.Id,
                version,
                unrelated,
                "Synthetic dispute",
                true,
                now,
                now.AddDays(2)
            )
        );
        request = ProposeHold(
            request,
            firstHold,
            firstCase,
            assignee.Id,
            version,
            assignee,
            "Synthetic dispute A",
            true,
            now,
            now.AddDays(2)
        );
        request = ProposeHold(
            request,
            secondHold,
            secondCase,
            assignee.Id,
            version,
            assignee,
            "Synthetic dispute B",
            false,
            now,
            now.AddDays(2)
        );
        ExpectRejected<UnauthorizedAccessException>(() =>
            ApproveHold(request, secondHold, assignee with { CanReviewHolds = true }, now)
        );
        request = ApproveHold(request, secondHold, reviewer, now);
        await SaveAsync(request, ct);

        var attempts = new List<Guid>();
        var failOnce = true;
        var confirmBackup = false;
        Task<bool> EraseAsync(Guid id, CancellationToken token)
        {
            attempts.Add(id);
            if (id == export.Id && failOnce)
            {
                failOnce = false;
                return Task.FromResult(false);
            }
            if (id == backupCopy.Id && !confirmBackup)
                return Task.FromResult(false);

            return ConfirmAbsentAsync(live, id, token);
        }

        request = await ProcessAsync(await LoadAsync(), EraseAsync, SaveAsync, ct);
        Check(
            !request.IsComplete && attempts.SequenceEqual([export.Id, backupCopy.Id]),
            "held copies never reach storage"
        );
        Check(
            StatusOf(request, export.Id) == CopyStatus.NeedsRetry,
            "storage failure remains retryable"
        );
        Check(File.Exists(CopyPath(live, export.Id)), "failed removal leaves the copy present");

        ExpectRejected<UnauthorizedAccessException>(() =>
            ReleaseHold(request, firstHold, assignee, now)
        );
        request = ReleaseHold(await LoadAsync(), firstHold, reviewer, now.AddDays(1));
        await SaveAsync(request, ct);
        request = await ProcessAsync(await LoadAsync(), EraseAsync, SaveAsync, ct);
        Check(
            StatusOf(request, original.Id) == CopyStatus.Held,
            "the second case still prevents erasure"
        );
        Check(
            StatusOf(request, export.Id) == CopyStatus.Confirmed,
            "the failed copy is retried and confirmed"
        );

        request = ReleaseHold(await LoadAsync(), secondHold, reviewer, now.AddDays(2));
        await SaveAsync(request, ct);
        File.Delete(CopyPath(live, preview.Id)); // Simulates a restart after deletion and before the journal was saved.
        request = await ProcessAsync(await LoadAsync(), EraseAsync, SaveAsync, ct);
        Check(
            !request.IsComplete && StatusOf(request, preview.Id) == CopyStatus.Confirmed,
            "an absent copy is confirmed on restart"
        );
        Check(attempts.Count(id => id == export.Id) == 2, "confirmed copies are not retried");
        Check(
            File.Exists(CopyPath(live, backupCopy.Id)),
            "an unconfirmed backup keeps the request incomplete"
        );

        confirmBackup = true;
        request = await ProcessAsync(await LoadAsync(), EraseAsync, SaveAsync, ct);
        Check(
            request.IsComplete && inventory.All(copy => !File.Exists(CopyPath(live, copy.Id))),
            "all copies confirmed absent"
        );
        Check(
            request.Holds.All(hold => hold.ReleasedBy == reviewer.Id),
            "hold decisions are retained"
        );

        Check(
            !await ReapplyConfirmedAsync(await LoadAsync(), (_, _) => Task.FromResult(false), ct),
            "failed replay blocks restore access"
        );
        Check(
            await ReapplyConfirmedAsync(
                await LoadAsync(),
                (id, token) => ConfirmAbsentAsync(restored, id, token),
                ct
            ),
            "current journal is applied to a quarantined old backup"
        );
        Check(
            inventory.All(copy => !File.Exists(CopyPath(restored, copy.Id))),
            "restored files do not reappear"
        );
        Console.WriteLine("D03 synthetic erasure scenario passed.");

        async Task SaveAsync(Request state, CancellationToken token)
        {
            var pending = journal + ".next";
            await File.WriteAllTextAsync(pending, JsonSerializer.Serialize(state), token);
            File.Move(pending, journal, overwrite: true);
        }

        async Task<Request> LoadAsync() =>
            JsonSerializer.Deserialize<Request>(await File.ReadAllTextAsync(journal, ct))
            ?? throw new InvalidOperationException("The synthetic journal is empty.");
    }

    private static CopyStatus StatusOf(Request request, Guid id) =>
        request.Copies.Single(copy => copy.Id == id).Status;

    private static string CopyPath(DirectoryInfo directory, Guid id) =>
        Path.Combine(directory.FullName, $"{id:N}.fixture");

    private static Task<bool> ConfirmAbsentAsync(
        DirectoryInfo directory,
        Guid id,
        CancellationToken ct
    )
    {
        ct.ThrowIfCancellationRequested();
        var path = CopyPath(directory, id);
        File.Delete(path);
        return Task.FromResult(!File.Exists(path));
    }

    private static void Check(bool condition, string description)
    {
        if (!condition)
            throw new InvalidOperationException($"FAIL: {description}");
        Console.WriteLine($"PASS: {description}");
    }

    private static void ExpectRejected<TException>(Action action)
        where TException : Exception
    {
        try
        {
            action();
        }
        catch (TException)
        {
            return;
        }

        throw new InvalidOperationException($"Expected {typeof(TException).Name}.");
    }
}
