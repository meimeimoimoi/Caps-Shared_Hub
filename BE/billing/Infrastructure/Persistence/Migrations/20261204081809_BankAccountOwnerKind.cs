using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class BankAccountOwnerKind : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "owner_kind",
                schema: "billing",
                table: "bank_account",
                type: "character varying(16)",
                maxLength: 16,
                nullable: false,
                defaultValue: "EXPERT");

            // Existing accounts: owners who were only ever refunded are clients, the rest stay experts
            migrationBuilder.Sql(
                """
                UPDATE billing.bank_account b SET owner_kind = 'CLIENT'
                WHERE EXISTS (SELECT 1 FROM billing.payout_transaction p
                    WHERE p.recipient_user_id = b.user_id AND p.payout_type = 'USER_REFUND')
                AND NOT EXISTS (SELECT 1 FROM billing.payout_transaction p
                    WHERE p.recipient_user_id = b.user_id AND p.payout_type <> 'USER_REFUND')
                """
            );
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "owner_kind",
                schema: "billing",
                table: "bank_account");
        }
    }
}
