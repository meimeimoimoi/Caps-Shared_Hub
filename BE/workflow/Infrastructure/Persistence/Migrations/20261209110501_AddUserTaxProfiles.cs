using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddUserTaxProfiles : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "user_tax_profiles",
                schema: "workspace",
                columns: table => new
                {
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    default_period_start = table.Column<DateOnly>(type: "date", nullable: true),
                    default_period_end = table.Column<DateOnly>(type: "date", nullable: true),
                    revenue_tier = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                    business_sector = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_user_tax_profiles", x => x.user_id);
                    table.CheckConstraint("ck_user_tax_profiles_period", "(default_period_start IS NULL AND default_period_end IS NULL) OR (default_period_start IS NOT NULL AND default_period_end IS NOT NULL AND default_period_start <= default_period_end)");
                    table.CheckConstraint("ck_user_tax_profiles_revenue_tier", "revenue_tier IS NULL OR revenue_tier IN ('UNDER_3B', 'FROM_3B_TO_50B', 'OVER_50B')");
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "user_tax_profiles",
                schema: "workspace");
        }
    }
}
