using Caps.Expert.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Caps.Expert.Infrastructure.Persistence.Migrations;

[DbContext(typeof(ExpertDbContext))]
[Migration("20261215120000_AddFileScanLedger")]
public sealed class AddFileScanLedger : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE expert.file_scan_verdict (
                object_key text NOT NULL,
                digest text NOT NULL,
                generation bigint NOT NULL,
                revision text NOT NULL,
                engine_version text NOT NULL,
                outcome text NOT NULL CHECK (outcome IN ('ready', 'rejected', 'error')),
                scanned_at timestamptz NOT NULL,
                attempts integer NOT NULL DEFAULT 1,
                PRIMARY KEY (object_key, digest)
            );
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("file_scan_verdict", "expert");
    }
}
