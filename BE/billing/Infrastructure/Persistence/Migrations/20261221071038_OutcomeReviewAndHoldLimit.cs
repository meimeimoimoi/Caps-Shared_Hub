using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class OutcomeReviewAndHoldLimit : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_payout_transaction_settlement_id_payout_type",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.AddColumn<int>(
                name: "held_days",
                schema: "billing",
                table: "payout_transaction",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "send_from",
                schema: "billing",
                table: "payout_transaction",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "under_review",
                schema: "billing",
                table: "payout_transaction",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_payout_transaction_settlement_id_payout_type",
                schema: "billing",
                table: "payout_transaction",
                columns: new[] { "settlement_id", "payout_type" },
                unique: true,
                filter: "status IN ('PENDING', 'PROCESSING', 'FAILED')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_payout_transaction_settlement_id_payout_type",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.DropColumn(
                name: "held_days",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.DropColumn(
                name: "send_from",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.DropColumn(
                name: "under_review",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.CreateIndex(
                name: "IX_payout_transaction_settlement_id_payout_type",
                schema: "billing",
                table: "payout_transaction",
                columns: new[] { "settlement_id", "payout_type" },
                unique: true);
        }
    }
}
