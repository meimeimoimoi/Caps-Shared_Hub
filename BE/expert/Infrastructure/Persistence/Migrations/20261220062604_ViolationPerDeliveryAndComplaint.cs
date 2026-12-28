using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Expert.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ViolationPerDeliveryAndComplaint : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_expert_violation",
                schema: "expert",
                table: "expert_violation");

            migrationBuilder.AddColumn<bool>(
                name: "is_complaint",
                schema: "expert",
                table: "expert_violation",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            // Same split as ViolationRules.IsComplaint
            migrationBuilder.Sql(
                "UPDATE expert.expert_violation SET is_complaint = TRUE WHERE kind IN ('FIX_IGNORED', 'DISPUTE_UPHELD');"
            );

            migrationBuilder.AddPrimaryKey(
                name: "PK_expert_violation",
                schema: "expert",
                table: "expert_violation",
                columns: new[] { "review_case_id", "is_complaint" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Back to one row per case: keep the gravest, as before this migration
            migrationBuilder.Sql(
                """
                DELETE FROM expert.expert_violation a USING expert.expert_violation b
                WHERE a.review_case_id = b.review_case_id AND a.is_complaint <> b.is_complaint
                  AND (a.points < b.points OR (a.points = b.points AND a.is_complaint));
                """
            );

            migrationBuilder.DropPrimaryKey(
                name: "PK_expert_violation",
                schema: "expert",
                table: "expert_violation");

            migrationBuilder.DropColumn(
                name: "is_complaint",
                schema: "expert",
                table: "expert_violation");

            migrationBuilder.AddPrimaryKey(
                name: "PK_expert_violation",
                schema: "expert",
                table: "expert_violation",
                column: "review_case_id");
        }
    }
}
