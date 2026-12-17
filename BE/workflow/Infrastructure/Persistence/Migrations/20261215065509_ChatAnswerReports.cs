using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ChatAnswerReports : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "chat_answer_report",
                schema: "workspace",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    message_id = table.Column<Guid>(type: "uuid", nullable: false),
                    conversation_id = table.Column<Guid>(type: "uuid", nullable: false),
                    reporter_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    reason = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    reason_note = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    citation_index = table.Column<int>(type: "integer", nullable: true),
                    quoted_text = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    suggested_source = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    snapshot = table.Column<string>(type: "jsonb", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    resolved_by = table.Column<Guid>(type: "uuid", nullable: true),
                    resolved_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    admin_reply = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_chat_answer_report", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "ix_chat_answer_report_status",
                schema: "workspace",
                table: "chat_answer_report",
                columns: new[] { "status", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ux_chat_answer_report_message_reporter",
                schema: "workspace",
                table: "chat_answer_report",
                columns: new[] { "message_id", "reporter_user_id" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "chat_answer_report",
                schema: "workspace");
        }
    }
}
