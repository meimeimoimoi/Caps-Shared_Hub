using System.Diagnostics;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Caps.Auth.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

internal sealed class ClosureProbe(NpgsqlConnectionStringBuilder connection, Guid subject)
{
    private const string RestoreTarget = "closure_rehearsal";
    private const string Dump = "/var/lib/postgresql/data/closure-avatars.dump";

    private static async Task ContainerAsync(params string[] arguments)
    {
        var id = Environment.GetEnvironmentVariable("FIX06_POSTGRES_CONTAINER");
        if (id is not { Length: 64 } || !id.All(char.IsAsciiHexDigit))
            throw new InvalidOperationException("Missing isolated container.");
        var info = new ProcessStartInfo("docker")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        foreach (var value in new[] { "exec", id }.Concat(arguments))
            info.ArgumentList.Add(value);
        using var child = Process.Start(info) ?? throw new InvalidOperationException();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        await child.WaitForExitAsync(timeout.Token);
        if (child.ExitCode != 0)
            throw new InvalidOperationException("Closure restore drill failed.");
    }

    public async Task CaptureAsync()
    {
        // Capture before closure. Only the fixture's avatar table is part of this probe.
        await ContainerAsync(
            "pg_dump",
            "-U",
            "postgres",
            "-d",
            connection.Database!,
            "-t",
            "identity.user_avatar",
            "--section=pre-data",
            "--section=data",
            "-Fc",
            "-f",
            Dump
        );
    }

    public async Task CheckRestoredAsync(AuthDbContext db, Guid ticket)
    {
        if (
            !await db
                .Database.SqlQuery<Guid>(
                    $"""
                    SELECT c.ticket AS "Value" FROM identity.closure_local c
                    JOIN identity.closure_receipt_local r ON c.ticket=r.ticket
                    WHERE c.subject={subject} AND c.ticket={ticket}
                      AND r.service='AuthProfile' AND r.state='Confirmed'
                    """
                )
                .AnyAsync() || await db.UserAvatars.AnyAsync(a => a.UserId == subject)
        )
        {
            throw new InvalidOperationException("Missing current erasure decision.");
        }
        await ContainerAsync("createdb", "-U", "postgres", RestoreTarget);
        await ContainerAsync(
            "psql",
            "-U",
            "postgres",
            "-d",
            RestoreTarget,
            "-v",
            "ON_ERROR_STOP=1",
            "-c",
            "CREATE SCHEMA identity"
        );
        await ContainerAsync(
            "pg_restore",
            "-U",
            "postgres",
            "--exit-on-error",
            "-d",
            RestoreTarget,
            Dump
        );
        var isolated = new NpgsqlConnectionStringBuilder(connection.ConnectionString)
        {
            Database = RestoreTarget,
        };
        await using var restored = new NpgsqlConnection(isolated.ConnectionString);
        await restored.OpenAsync();
        await using var command = new NpgsqlCommand(
            "DELETE FROM identity.user_avatar WHERE user_id=$1",
            restored
        );
        command.Parameters.AddWithValue(subject);
        if (await command.ExecuteNonQueryAsync() != 1)
            throw new InvalidOperationException("Missing pre-erasure fixture in quarantine.");
        command.CommandText = "SELECT count(*) FROM identity.user_avatar WHERE user_id=$1";
        if (await command.ExecuteScalarAsync() is not 0L)
            throw new InvalidOperationException("Avatar survived erasure replay.");
    }

    public async Task CheckStorageAsync(Guid ticket)
    {
        var port = int.Parse(
            Environment.GetEnvironmentVariable("FIX06_S3")!,
            System.Globalization.CultureInfo.InvariantCulture
        );
        var bucket = connection.Database!;
        using var client = new AmazonS3Client(
            new BasicAWSCredentials(bucket, connection.Password),
            new AmazonS3Config
            {
                ServiceURL = $"http://127.0.0.1:{port}",
                ForcePathStyle = true,
                AuthenticationRegion = "us-east-1",
                RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
            }
        );
        var prefix = $"closure/{subject:N}/{ticket:N}/";
        async Task<string[]> Inventory()
        {
            var page = await client.ListObjectsV2Async(
                new ListObjectsV2Request { BucketName = bucket, Prefix = prefix }
            );
            if (page.IsTruncated == true || page.HttpStatusCode != System.Net.HttpStatusCode.OK)
                throw new InvalidOperationException("Inventory incomplete.");
            return (page.S3Objects ?? []).Select(o => o.Key).Order().ToArray();
        }
        string[] keys = [prefix + "original", prefix + "preview"];
        foreach (var key in keys)
        {
            await using var content = new MemoryStream("Synthetic fixture"u8.ToArray());
            await client.PutObjectAsync(
                new PutObjectRequest
                {
                    BucketName = bucket,
                    Key = key,
                    InputStream = content,
                    UseChunkEncoding = false,
                }
            );
        }
        if (!(await Inventory()).SequenceEqual(keys))
            throw new InvalidOperationException("Initial inventory mismatch.");
        await client.DeleteObjectAsync(bucket, keys[0]);
        if (!(await Inventory()).SequenceEqual([keys[1]]))
            throw new InvalidOperationException("Unconfirmed derivative.");
        await client.DeleteObjectAsync(bucket, keys[1]);
        if ((await Inventory()).Length != 0)
            throw new InvalidOperationException("Storage still contains a copy.");
    }

    public async Task<Guid> VerifyAsync(AuthDbContext db, Guid ticket, string service)
    {
        if (service == "Storage")
            await CheckStorageAsync(ticket);
        else if (service == "Recovery")
            await CheckRestoredAsync(db, ticket);
        else
            throw new ArgumentException("Unexpected service.", nameof(service));
        var evidence = Guid.NewGuid();
        var checkedAt = TimeProvider.System.GetUtcNow();
        var added = await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO identity.closure_proof_local(evidence,ticket,service,checked_at)
            SELECT {evidence},ticket,{service},{checkedAt} FROM identity.closure_local
            WHERE ticket={ticket} AND subject={subject} AND {service}=ANY(pending)
            """
        );
        if (added != 1)
            throw new InvalidOperationException("Unexpected proof scope.");
        return evidence;
    }
}
