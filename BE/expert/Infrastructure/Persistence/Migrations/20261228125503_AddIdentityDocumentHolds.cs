using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Expert.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddIdentityDocumentHolds : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "identity_document_hold",
                schema: "expert",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    document_id = table.Column<Guid>(type: "uuid", nullable: false),
                    case_code = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    placed_by = table.Column<Guid>(type: "uuid", nullable: false),
                    placed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    released_by = table.Column<Guid>(type: "uuid", nullable: true),
                    released_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_identity_document_hold", x => x.id);
                    table.CheckConstraint("ck_identity_hold_release", "(released_by IS NULL) = (released_at IS NULL) AND (released_at IS NULL OR released_at >= placed_at)");
                    table.ForeignKey(
                        name: "fk_identity_hold_document",
                        column: x => x.document_id,
                        principalSchema: "expert",
                        principalTable: "identity_document",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_identity_hold_document",
                schema: "expert",
                table: "identity_document_hold",
                column: "document_id");

            migrationBuilder.CreateIndex(
                name: "ux_identity_hold_active_case",
                schema: "expert",
                table: "identity_document_hold",
                columns: new[] { "document_id", "case_code" },
                unique: true,
                filter: "released_at IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "identity_document_hold",
                schema: "expert");
        }
    }
}
