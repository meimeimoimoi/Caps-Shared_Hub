using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class MoneyCheckConstraints : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddCheckConstraint(
                name: "ck_settlement_parts",
                schema: "billing",
                table: "settlement",
                sql: "user_refund_amount >= 0 AND expert_payout_amount >= 0 AND platform_fee_amount >= 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_payout_transaction_amount",
                schema: "billing",
                table: "payout_transaction",
                sql: "amount > 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_payment_transaction_amount",
                schema: "billing",
                table: "payment_transaction",
                sql: "amount > 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_escrow_amount",
                schema: "billing",
                table: "escrow",
                sql: "amount > 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_credit_wallet_balance",
                schema: "billing",
                table: "credit_wallet",
                sql: "balance >= 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_credit_wallet_held",
                schema: "billing",
                table: "credit_wallet",
                sql: "held >= 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_settlement_parts",
                schema: "billing",
                table: "settlement");

            migrationBuilder.DropCheckConstraint(
                name: "ck_payout_transaction_amount",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.DropCheckConstraint(
                name: "ck_payment_transaction_amount",
                schema: "billing",
                table: "payment_transaction");

            migrationBuilder.DropCheckConstraint(
                name: "ck_escrow_amount",
                schema: "billing",
                table: "escrow");

            migrationBuilder.DropCheckConstraint(
                name: "ck_credit_wallet_balance",
                schema: "billing",
                table: "credit_wallet");

            migrationBuilder.DropCheckConstraint(
                name: "ck_credit_wallet_held",
                schema: "billing",
                table: "credit_wallet");
        }
    }
}
