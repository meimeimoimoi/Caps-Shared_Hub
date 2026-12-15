using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Expert.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AccountStatusEventOrdering : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "account_status_changed_at",
                schema: "expert",
                table: "expert_profile",
                type: "timestamp with time zone",
                nullable: true);

            // Fence existing restricted profiles against delayed activation events during rollout.
            migrationBuilder.Sql(
                "UPDATE expert.expert_profile SET account_status_changed_at = CURRENT_TIMESTAMP WHERE account_status IS NOT NULL AND account_status <> 'ACTIVE'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "account_status_changed_at",
                schema: "expert",
                table: "expert_profile");
        }
    }
}
