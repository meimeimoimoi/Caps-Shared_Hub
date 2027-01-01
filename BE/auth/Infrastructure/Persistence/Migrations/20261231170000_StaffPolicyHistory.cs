using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Caps.Auth.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AuthDbContext))]
[Migration("20261231170000_StaffPolicyHistory")]
public sealed class StaffPolicyHistory : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql("""
            CREATE TABLE identity.staff_policy_history (
                version bigint PRIMARY KEY CHECK (version > 0),
                enabled boolean NOT NULL,
                actor uuid NOT NULL,
                reason varchar(500) NOT NULL CHECK (length(trim(reason)) > 0),
                changed_at timestamptz NOT NULL DEFAULT now()
            );
            """);

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql("DROP TABLE identity.staff_policy_history;");
}
