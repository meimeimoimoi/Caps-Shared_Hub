using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class FixRoundAndCaseEvidence : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_review_case_open",
                schema: "review",
                table: "review_case");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "fix_deadline",
                schema: "review",
                table: "review_case",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "fix_draft",
                schema: "review",
                table: "review_case",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "fix_items",
                schema: "review",
                table: "review_case",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "fix_requested_at",
                schema: "review",
                table: "review_case",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "fixed_at",
                schema: "review",
                table: "review_case",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "content_hash",
                schema: "review",
                table: "review_attachment",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "case_file_open",
                schema: "review",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    review_case_id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    file_name = table.Column<string>(type: "text", nullable: false),
                    opened_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_case_file_open", x => x.id);
                    table.ForeignKey(
                        name: "fk_case_file_open_case",
                        column: x => x.review_case_id,
                        principalSchema: "review",
                        principalTable: "review_case",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ux_review_case_open",
                schema: "review",
                table: "review_case",
                column: "source_version_id",
                unique: true,
                filter: "status IN ('AWAITING_PAYMENT', 'PENDING_EXPERT_RESPONSE', 'IN_REVIEW', 'AWAITING_USER_INFORMATION', 'AWAITING_ACCEPTANCE', 'AWAITING_FIX', 'DISPUTED')");

            migrationBuilder.CreateIndex(
                name: "ix_case_file_open_case",
                schema: "review",
                table: "case_file_open",
                columns: new[] { "review_case_id", "opened_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "case_file_open",
                schema: "review");

            migrationBuilder.DropIndex(
                name: "ux_review_case_open",
                schema: "review",
                table: "review_case");

            migrationBuilder.DropColumn(
                name: "fix_deadline",
                schema: "review",
                table: "review_case");

            migrationBuilder.DropColumn(
                name: "fix_draft",
                schema: "review",
                table: "review_case");

            migrationBuilder.DropColumn(
                name: "fix_items",
                schema: "review",
                table: "review_case");

            migrationBuilder.DropColumn(
                name: "fix_requested_at",
                schema: "review",
                table: "review_case");

            migrationBuilder.DropColumn(
                name: "fixed_at",
                schema: "review",
                table: "review_case");

            migrationBuilder.DropColumn(
                name: "content_hash",
                schema: "review",
                table: "review_attachment");

            migrationBuilder.CreateIndex(
                name: "ux_review_case_open",
                schema: "review",
                table: "review_case",
                column: "source_version_id",
                unique: true,
                filter: "status IN ('AWAITING_PAYMENT', 'PENDING_EXPERT_RESPONSE', 'IN_REVIEW', 'AWAITING_USER_INFORMATION', 'AWAITING_ACCEPTANCE', 'DISPUTED')");
        }
    }
}
