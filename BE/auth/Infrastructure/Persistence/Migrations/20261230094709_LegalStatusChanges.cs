using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Auth.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class LegalStatusChanges : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "LastChangeId",
                schema: "identity",
                table: "legal_revision",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Restriction",
                schema: "identity",
                table: "legal_revision",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "WithdrawnEarly",
                schema: "identity",
                table: "legal_revision",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "legal_status_change",
                schema: "identity",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    RevisionId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    Action = table.Column<string>(type: "text", nullable: false),
                    Reason = table.Column<string>(type: "text", nullable: false),
                    ChangedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_legal_status_change", x => x.Id);
                    table.ForeignKey(
                        name: "FK_legal_status_change_legal_revision_RevisionId",
                        column: x => x.RevisionId,
                        principalSchema: "identity",
                        principalTable: "legal_revision",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_legal_status_change_RevisionId",
                schema: "identity",
                table: "legal_status_change",
                column: "RevisionId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "legal_status_change",
                schema: "identity");

            migrationBuilder.DropColumn(
                name: "LastChangeId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "Restriction",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "WithdrawnEarly",
                schema: "identity",
                table: "legal_revision");
        }
    }
}
