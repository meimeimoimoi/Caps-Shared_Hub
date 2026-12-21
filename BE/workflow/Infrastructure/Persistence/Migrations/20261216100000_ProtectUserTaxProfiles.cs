using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Caps.Workflow.Infrastructure.Persistence.Migrations;

[DbContext(typeof(WorkflowDbContext))]
[Migration("20261216100000_ProtectUserTaxProfiles")]
public sealed class ProtectUserTaxProfiles : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<byte[]>(
            name: "encrypted_profile",
            schema: "workspace",
            table: "user_tax_profiles",
            type: "bytea",
            nullable: true
        );
        migrationBuilder.Sql("""
            ALTER TABLE workspace.user_tax_profiles
            ADD CONSTRAINT ck_user_tax_profiles_protected CHECK (
                encrypted_profile IS NOT NULL AND octet_length(encrypted_profile) BETWEEN 94 AND 4096
                AND default_period_start IS NULL AND default_period_end IS NULL AND revenue_tier IS NULL
                AND business_sector IS NULL
            ) NOT VALID;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            LOCK TABLE workspace.user_tax_profiles IN ACCESS EXCLUSIVE MODE;
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM workspace.user_tax_profiles WHERE encrypted_profile IS NOT NULL) THEN
                    RAISE EXCEPTION 'Cannot remove tax profile protection while protected profiles exist.';
                END IF;
            END $$;
            """);
        migrationBuilder.DropCheckConstraint("ck_user_tax_profiles_protected", "user_tax_profiles", "workspace");
        migrationBuilder.DropColumn("encrypted_profile", "user_tax_profiles", "workspace");
    }
}
