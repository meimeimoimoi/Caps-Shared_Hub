using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Amazon.Runtime;
using Amazon.S3;
using Caps.Common.Domain;
using Caps.Workflow.Infrastructure.Persistence;
using Caps.Workflow.Infrastructure.Storage;
using Npgsql;
using static Caps.Workflow.Application.Features.Documents.DocumentErasure;

namespace Caps.Workflow.Api.Configuration;

internal static partial class SyntheticErasureSetup
{
    private static readonly Guid OwnerId = new("17ca5f00-0000-4000-8000-000000000001");
    private static readonly Staff Assignee = new(
        new Guid("17ca5f00-0000-4000-8000-000000000002"),
        true,
        false
    );
    private static readonly Staff Reviewer = new(
        new Guid("17ca5f00-0000-4000-8000-000000000003"),
        false,
        true
    );

    internal static async Task RunAsync()
    {
        var builder = WebApplication.CreateBuilder();
        if (!builder.Environment.IsDevelopment())
            throw new InvalidOperationException("The synthetic erasure API requires Development.");

        var config = builder.Configuration.GetSection("D03");
        var db = new NpgsqlConnectionStringBuilder(config["Postgres"]);
        if (
            !IPAddress.TryParse(db.Host, out var host)
            || !IPAddress.IsLoopback(host)
            || !FixtureName().IsMatch(db.Database ?? string.Empty)
        )
        {
            throw new InvalidOperationException(
                "The synthetic erasure API requires a dedicated loopback database."
            );
        }
        var bucket = config["Bucket"] ?? string.Empty;
        var endpoint = config["Seaweed"];
        if (
            !FixtureName().IsMatch(bucket)
            || !Uri.TryCreate(endpoint, UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttp
            || !uri.IsLoopback
            || uri.AbsolutePath != "/"
            || uri.UserInfo.Length != 0
            || uri.Query.Length != 0
            || uri.Fragment.Length != 0
        )
        {
            throw new InvalidOperationException(
                "The synthetic erasure API requires a dedicated loopback bucket."
            );
        }
        var tokens = new[]
        {
            config["OwnerToken"],
            config["AssigneeToken"],
            config["ReviewerToken"],
        };
        if (
            tokens.Any(token => token is null || token.Length < 32)
            || tokens.Distinct().Count() != tokens.Length
        )
        {
            throw new InvalidOperationException(
                "Provide distinct fixture tokens for all three actors."
            );
        }

        builder.WebHost.ConfigureKestrel(options =>
            options.Listen(IPAddress.Loopback, config.GetValue("Port", 5328))
        );
        builder.Services.ConfigureHttpJsonOptions(options =>
            options.SerializerOptions.Converters.Add(new JsonStringEnumConverter())
        );
        builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(db.ConnectionString));
        builder.Services.AddSingleton<SyntheticErasureJournal>();
        builder.Services.AddSingleton<IAmazonS3>(_ => new AmazonS3Client(
            new BasicAWSCredentials(
                config["AccessKey"]
                    ?? throw new InvalidOperationException("Missing fixture storage access key."),
                config["SecretKey"]
                    ?? throw new InvalidOperationException("Missing fixture storage secret key.")
            ),
            new AmazonS3Config
            {
                ServiceURL = uri.AbsoluteUri,
                ForcePathStyle = true,
                AuthenticationRegion = "us-east-1",
                MaxErrorRetry = 0,
                RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
                ResponseChecksumValidation = ResponseChecksumValidation.WHEN_REQUIRED,
            }
        ));
        builder.Services.AddSingleton(sp => new SyntheticErasureStorage(
            sp.GetRequiredService<IAmazonS3>(),
            bucket
        ));

        await using var app = builder.Build();
        var journal = app.Services.GetRequiredService<SyntheticErasureJournal>();
        var storage = app.Services.GetRequiredService<SyntheticErasureStorage>();
        await journal.InitializeAsync(app.Lifetime.ApplicationStopping);
        await storage.InitializeAsync(app.Lifetime.ApplicationStopping);

        var api = app.MapGroup("/local/d03");
        var owner = ForActor(api, tokens[0]!);
        var assignee = ForActor(api, tokens[1]!);
        var reviewer = ForActor(api, tokens[2]!);

        owner.MapPost(
            "/fixtures",
            async (CancellationToken ct) =>
            {
                var id = Guid.NewGuid();
                var version = Guid.NewGuid();
                Copy[] copies =
                [
                    new(Guid.NewGuid(), version),
                    new(Guid.NewGuid(), version),
                    new(Guid.NewGuid(), Guid.NewGuid()),
                ];
                foreach (var copy in copies)
                    await storage.PutFixtureAsync(copy.Id, ct);

                var fixture = new SyntheticErasureJournal.Fixture(OwnerId, Guid.NewGuid(), copies);
                await journal.AddAsync(id, fixture, ct);
                return Results.Created(
                    $"/local/d03/fixtures/{id}",
                    new
                    {
                        id,
                        fixture.CaseId,
                        version,
                        copies,
                    }
                );
            }
        );

        owner.MapPost(
            "/fixtures/{id:guid}/request",
            (Guid id, CancellationToken ct) =>
                ChangeAsync(
                    journal,
                    id,
                    (fixture, _) =>
                        Task.FromResult(
                            fixture with
                            {
                                Request =
                                    fixture.Request
                                    ?? Start(
                                        id,
                                        fixture.OwnerId,
                                        OwnerId,
                                        DateTimeOffset.UtcNow,
                                        fixture.Copies
                                    ),
                            }
                        ),
                    ct
                )
        );

        owner.MapGet(
            "/fixtures/{id:guid}/request",
            (Guid id, CancellationToken ct) =>
                ChangeAsync(journal, id, (fixture, _) => Task.FromResult(fixture), ct)
        );

        owner.MapPost(
            "/fixtures/{id:guid}/retry",
            (Guid id, CancellationToken ct) =>
                ChangeAsync(
                    journal,
                    id,
                    async (fixture, token) =>
                    {
                        var request = await ProcessAsync(
                            RequireRequest(fixture),
                            storage.EraseAndConfirmAsync,
                            (_, _) => Task.CompletedTask,
                            token
                        );
                        return fixture with { Request = request };
                    },
                    ct
                )
        );

        assignee.MapPost(
            "/fixtures/{id:guid}/holds/{holdId:guid}",
            (Guid id, Guid holdId, HoldInput input, CancellationToken ct) =>
                ChangeAsync(
                    journal,
                    id,
                    async (fixture, token) =>
                    {
                        var request = RequireRequest(fixture);
                        foreach (
                            var copy in request.Copies.Where(copy =>
                                copy.VersionId == input.VersionId
                                && copy.Status != CopyStatus.Confirmed
                            )
                        )
                        {
                            if (!await storage.ExistsAsync(copy.Id, token))
                            {
                                throw new InvalidOperationException(
                                    "A missing copy cannot be put on hold."
                                );
                            }
                        }
                        var now = DateTimeOffset.UtcNow;
                        var reviewAt = input.Emergency
                            ? WorkCalendar.WeekendsOnly.AddWorkingDays(now, 2)
                            : now.AddDays(30);
                        return fixture with
                        {
                            Request = ProposeHold(
                                request,
                                holdId,
                                fixture.CaseId,
                                Assignee.Id,
                                input.VersionId,
                                Assignee,
                                "Synthetic dispute",
                                input.Emergency,
                                now,
                                reviewAt
                            ),
                        };
                    },
                    ct
                )
        );

        reviewer.MapPost(
            "/fixtures/{id:guid}/holds/{holdId:guid}/approve",
            (Guid id, Guid holdId, CancellationToken ct) =>
                ChangeAsync(
                    journal,
                    id,
                    (fixture, _) =>
                        Task.FromResult(
                            fixture with
                            {
                                Request = ApproveHold(
                                    RequireRequest(fixture),
                                    holdId,
                                    Reviewer,
                                    DateTimeOffset.UtcNow
                                ),
                            }
                        ),
                    ct
                )
        );

        reviewer.MapPost(
            "/fixtures/{id:guid}/holds/{holdId:guid}/release",
            (Guid id, Guid holdId, CancellationToken ct) =>
                ChangeAsync(
                    journal,
                    id,
                    (fixture, _) =>
                        Task.FromResult(
                            fixture with
                            {
                                Request = ReleaseHold(
                                    RequireRequest(fixture),
                                    holdId,
                                    Reviewer,
                                    DateTimeOffset.UtcNow
                                ),
                            }
                        ),
                    ct
                )
        );

        owner.MapGet(
            "/fixtures/{id:guid}/objects",
            async (Guid id, CancellationToken ct) =>
            {
                var fixture = await journal.UpdateAsync(
                    id,
                    (current, _) => Task.FromResult(current),
                    ct
                );
                if (fixture is null)
                    return Results.NotFound();
                var objects = new Dictionary<Guid, bool>();
                foreach (var copy in fixture.Copies)
                    objects.Add(copy.Id, await storage.ExistsAsync(copy.Id, ct));
                return Results.Ok(objects);
            }
        );

        await app.RunAsync();
    }

    private static RouteGroupBuilder ForActor(RouteGroupBuilder api, string token)
    {
        var expected = Encoding.UTF8.GetBytes($"Bearer {token}");
        return api.MapGroup(string.Empty)
            .AddEndpointFilter(
                async (context, next) =>
                {
                    var presented = Encoding.UTF8.GetBytes(
                        context.HttpContext.Request.Headers.Authorization.ToString()
                    );
                    return CryptographicOperations.FixedTimeEquals(presented, expected)
                        ? await next(context)
                        : Results.Unauthorized();
                }
            );
    }

    private static Request RequireRequest(SyntheticErasureJournal.Fixture fixture) =>
        fixture.Request ?? throw new InvalidOperationException("Create the erasure request first.");

    private static async Task<IResult> ChangeAsync(
        SyntheticErasureJournal journal,
        Guid id,
        Func<
            SyntheticErasureJournal.Fixture,
            CancellationToken,
            Task<SyntheticErasureJournal.Fixture>
        > update,
        CancellationToken ct
    )
    {
        try
        {
            var fixture = await journal.UpdateAsync(id, update, ct);
            return fixture?.Request is { } request ? Results.Ok(request) : Results.NotFound();
        }
        catch (InvalidOperationException exception)
        {
            return Results.Conflict(new { exception.Message });
        }
    }

    private sealed record HoldInput(Guid VersionId, bool Emergency);

    [GeneratedRegex("^d03-[a-f0-9]{12}$", RegexOptions.CultureInvariant)]
    private static partial Regex FixtureName();
}
