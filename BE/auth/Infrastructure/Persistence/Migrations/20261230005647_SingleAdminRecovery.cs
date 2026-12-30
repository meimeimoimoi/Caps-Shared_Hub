using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Auth.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class SingleAdminRecovery : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Method",
                schema: "identity",
                table: "staff_recovery",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ux_single_system_admin",
                schema: "identity",
                table: "user_roles",
                column: "role_id",
                unique: true,
                filter: "role_id = '10000000-0000-0000-0000-000000000005'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_single_system_admin",
                schema: "identity",
                table: "user_roles");

            migrationBuilder.DropColumn(
                name: "Method",
                schema: "identity",
                table: "staff_recovery");
        }
    }
}
