using System.Net;
using System.Text.RegularExpressions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Infrastructure.Integrations;
using Caps.Workflow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Caps.Workflow.Api.Configuration;

internal static partial class BusinessErasureSetup
{
    internal static void ConfigureBusinessErasure(
        this WebApplicationBuilder builder,
        string connectionString
    )
    {
        if (!builder.Configuration.GetValue<bool>("D03:BusinessEnabled"))
            return;

        var pg = new NpgsqlConnectionStringBuilder(connectionString);
        var bucket = builder.Configuration["Storage:Bucket"] ?? string.Empty;
        if (
            !builder.Environment.IsDevelopment()
            || !IPAddress.TryParse(pg.Host, out var host)
            || !IPAddress.IsLoopback(host)
            || !FixtureName().IsMatch(pg.Database ?? string.Empty)
            || !string.Equals(pg.Database, bucket, StringComparison.Ordinal)
            || !Uri.TryCreate(
                builder.Configuration["Storage:ServiceUrl"],
                UriKind.Absolute,
                out var storage
            )
            || !storage.IsLoopback
            || storage.Scheme != Uri.UriSchemeHttp
        )
        {
            throw new InvalidOperationException(
                "D03 requires a dedicated local fixture database and bucket."
            );
        }

        var reviewers = builder.Configuration.GetSection("D03:Reviewers").Get<Guid[]>() ?? [];
        if (reviewers.Length == 0 || reviewers.Contains(Guid.Empty))
        {
            throw new InvalidOperationException(
                "D03 requires explicit fixture reviewer delegation."
            );
        }

        var holdAssignments = builder
            .Configuration.GetSection("D03:HoldReviewAssignments")
            .GetChildren()
            .Select(assignment =>
                (
                    CaseId: assignment.GetValue<Guid>("CaseId"),
                    ReviewerId: assignment.GetValue<Guid>("ReviewerId")
                )
            )
            .ToArray();
        if (
            holdAssignments.Any(assignment =>
                assignment.CaseId == Guid.Empty || assignment.ReviewerId == Guid.Empty
            )
        )
        {
            throw new InvalidOperationException(
                "D03 hold review assignments require a case and reviewer ID."
            );
        }

        var holdCasesByReviewer = holdAssignments
            .GroupBy(assignment => assignment.ReviewerId)
            .ToDictionary(
                group => group.Key,
                group =>
                    (IReadOnlySet<Guid>)group.Select(assignment => assignment.CaseId).ToHashSet()
            );
        builder.Services.AddSingleton(
            new BusinessErasure.BusinessErasureReviewers(reviewers.ToHashSet(), holdCasesByReviewer)
        );
        builder.Services.AddScoped<IBusinessErasure, BusinessErasure>();
        builder
            .Services.AddHttpClient<ID03SourcePreview, D03SourcePreview>(http =>
            {
                http.Timeout = TimeSpan.FromSeconds(3);
                http.MaxResponseContentBufferSize = 256 * 1024;
            })
            .ConfigurePrimaryHttpMessageHandler(() =>
                new HttpClientHandler
                {
                    AllowAutoRedirect = false,
                    UseCookies = false,
                    UseProxy = false,
                }
            );
    }

    internal static async Task InitializeBusinessErasureAsync(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("D03:BusinessEnabled"))
            return;

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
        await db.Database.ExecuteSqlRawAsync(
            """
            CREATE TABLE IF NOT EXISTS workspace.document_erasure_local (
                id uuid PRIMARY KEY REFERENCES workspace.document(id) ON DELETE RESTRICT,
                state jsonb NOT NULL
            );
            """,
            app.Lifetime.ApplicationStopping
        );
    }

    [GeneratedRegex("^d03-[a-f0-9]{12}$", RegexOptions.CultureInvariant)]
    private static partial Regex FixtureName();
}
