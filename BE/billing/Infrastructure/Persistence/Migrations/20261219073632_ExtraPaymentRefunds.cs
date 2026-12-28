using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ExtraPaymentRefunds : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<Guid>(
                name: "settlement_id",
                schema: "billing",
                table: "payout_transaction",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AddColumn<Guid>(
                name: "payment_id",
                schema: "billing",
                table: "payout_transaction",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "payer_email",
                schema: "billing",
                table: "payment_transaction",
                type: "character varying(256)",
                maxLength: 256,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_payout_transaction_payment_id",
                schema: "billing",
                table: "payout_transaction",
                column: "payment_id");

            migrationBuilder.AddForeignKey(
                name: "fk_payout_transaction_payment",
                schema: "billing",
                table: "payout_transaction",
                column: "payment_id",
                principalSchema: "billing",
                principalTable: "payment_transaction",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_payout_transaction_payment",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.DropIndex(
                name: "IX_payout_transaction_payment_id",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.DropColumn(
                name: "payment_id",
                schema: "billing",
                table: "payout_transaction");

            migrationBuilder.DropColumn(
                name: "payer_email",
                schema: "billing",
                table: "payment_transaction");

            migrationBuilder.AlterColumn<Guid>(
                name: "settlement_id",
                schema: "billing",
                table: "payout_transaction",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"),
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);
        }
    }
}
