using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class RevenueSourceAndPaging : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "outcome",
                schema: "billing",
                table: "settlement",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "service_code",
                schema: "billing",
                table: "settlement",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_settlement_settled_at_id",
                schema: "billing",
                table: "settlement",
                columns: new[] { "settled_at", "id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_settlement_settled_at_id",
                schema: "billing",
                table: "settlement");

            migrationBuilder.DropColumn(
                name: "outcome",
                schema: "billing",
                table: "settlement");

            migrationBuilder.DropColumn(
                name: "service_code",
                schema: "billing",
                table: "settlement");
        }
    }
}
