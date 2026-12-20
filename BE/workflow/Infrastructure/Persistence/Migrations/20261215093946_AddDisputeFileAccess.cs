using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddDisputeFileAccess : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "assigned_staff_id",
                schema: "review",
                table: "review_dispute",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "file_access_revision",
                schema: "review",
                table: "review_dispute",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "dispute_file_access",
                schema: "review",
                columns: table => new
                {
                    DisputeId = table.Column<Guid>(type: "uuid", nullable: false),
                    FileId = table.Column<Guid>(type: "uuid", nullable: false),
                    PreviewKind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    PreviewAmount = table.Column<long>(type: "bigint", nullable: true),
                    PreviewPage = table.Column<int>(type: "integer", nullable: true),
                    RequesterId = table.Column<Guid>(type: "uuid", nullable: true),
                    AssignmentRevision = table.Column<Guid>(type: "uuid", nullable: true),
                    ReasonCode = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                    RequestId = table.Column<Guid>(type: "uuid", nullable: true),
                    ApproverId = table.Column<Guid>(type: "uuid", nullable: true),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dispute_file_access", x => new { x.DisputeId, x.FileId });
                    table.ForeignKey(
                        name: "FK_dispute_file_access_review_dispute_DisputeId",
                        column: x => x.DisputeId,
                        principalSchema: "review",
                        principalTable: "review_dispute",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "dispute_file_event",
                schema: "review",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    DisputeId = table.Column<Guid>(type: "uuid", nullable: false),
                    FileId = table.Column<Guid>(type: "uuid", nullable: true),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    RequestId = table.Column<Guid>(type: "uuid", nullable: true),
                    Action = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    ReasonCode = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dispute_file_event", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_dispute_file_event_DisputeId_At",
                schema: "review",
                table: "dispute_file_event",
                columns: new[] { "DisputeId", "At" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "dispute_file_access",
                schema: "review");

            migrationBuilder.DropTable(
                name: "dispute_file_event",
                schema: "review");

            migrationBuilder.DropColumn(
                name: "assigned_staff_id",
                schema: "review",
                table: "review_dispute");

            migrationBuilder.DropColumn(
                name: "file_access_revision",
                schema: "review",
                table: "review_dispute");
        }
    }
}
