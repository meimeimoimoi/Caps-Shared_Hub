using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ExtendAiBillingSwitch : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "chat_credit_cost",
                schema: "workspace",
                table: "ai_billing_switch",
                type: "bigint",
                nullable: false,
                defaultValue: 1000L);

            migrationBuilder.AddColumn<long>(
                name: "draft_credit_cost",
                schema: "workspace",
                table: "ai_billing_switch",
                type: "bigint",
                nullable: false,
                defaultValue: 2000L);

            migrationBuilder.AddColumn<bool>(
                name: "free_quota_enabled",
                schema: "workspace",
                table: "ai_billing_switch",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "initial_free_quota",
                schema: "workspace",
                table: "ai_billing_switch",
                type: "integer",
                nullable: false,
                defaultValue: 10);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "chat_credit_cost",
                schema: "workspace",
                table: "ai_billing_switch");

            migrationBuilder.DropColumn(
                name: "draft_credit_cost",
                schema: "workspace",
                table: "ai_billing_switch");

            migrationBuilder.DropColumn(
                name: "free_quota_enabled",
                schema: "workspace",
                table: "ai_billing_switch");

            migrationBuilder.DropColumn(
                name: "initial_free_quota",
                schema: "workspace",
                table: "ai_billing_switch");
        }
    }
}
