using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ExpertReportPerReporter : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_expert_report_case",
                schema: "review",
                table: "expert_report");

            migrationBuilder.CreateIndex(
                name: "ux_expert_report_case_reporter",
                schema: "review",
                table: "expert_report",
                columns: new[] { "review_case_id", "reporter_user_id" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_expert_report_case_reporter",
                schema: "review",
                table: "expert_report");

            migrationBuilder.CreateIndex(
                name: "ux_expert_report_case",
                schema: "review",
                table: "expert_report",
                column: "review_case_id",
                unique: true);
        }
    }
}
