using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCompensationClaim : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "claim_open",
                schema: "review",
                table: "review_case",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "compensation_claim",
                schema: "review",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    review_case_id = table.Column<Guid>(type: "uuid", nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    description = table.Column<string>(type: "text", nullable: false),
                    fine_amount = table.Column<long>(type: "bigint", nullable: false),
                    late_interest_amount = table.Column<long>(type: "bigint", nullable: false),
                    fixing_cost_amount = table.Column<long>(type: "bigint", nullable: false),
                    document_id = table.Column<Guid>(type: "uuid", nullable: false),
                    document_name = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    submitted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    checked_by = table.Column<Guid>(type: "uuid", nullable: true),
                    checked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    check_note = table.Column<string>(type: "text", nullable: true),
                    reply_due_by = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    expert_reply = table.Column<string>(type: "text", nullable: true),
                    expert_reply_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    second_opinion = table.Column<string>(type: "text", nullable: true),
                    second_opinion_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    negotiate_by = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    agreed = table.Column<bool>(type: "boolean", nullable: true),
                    outcome_note = table.Column<string>(type: "text", nullable: true),
                    closed_by = table.Column<Guid>(type: "uuid", nullable: true),
                    closed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_compensation_claim", x => x.id);
                    table.CheckConstraint("ck_compensation_claim_amounts", "fine_amount >= 0 AND late_interest_amount >= 0 AND fixing_cost_amount >= 0 AND fine_amount + late_interest_amount + fixing_cost_amount > 0");
                    table.ForeignKey(
                        name: "fk_compensation_claim_case",
                        column: x => x.review_case_id,
                        principalSchema: "review",
                        principalTable: "review_case",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_compensation_claim_document",
                        column: x => x.document_id,
                        principalSchema: "review",
                        principalTable: "review_attachment",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_compensation_claim_document_id",
                schema: "review",
                table: "compensation_claim",
                column: "document_id");

            migrationBuilder.CreateIndex(
                name: "ux_compensation_claim_case",
                schema: "review",
                table: "compensation_claim",
                column: "review_case_id",
                unique: true,
                filter: "status <> 'REJECTED'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "compensation_claim",
                schema: "review");

            migrationBuilder.DropColumn(
                name: "claim_open",
                schema: "review",
                table: "review_case");
        }
    }
}
