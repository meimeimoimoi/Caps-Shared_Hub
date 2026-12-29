using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Auth.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class LegalWordSources : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "SourceEnId",
                schema: "identity",
                table: "legal_revision",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "SourceViId",
                schema: "identity",
                table: "legal_revision",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "legal_word_source",
                schema: "identity",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "text", nullable: false),
                    Bytes = table.Column<byte[]>(type: "bytea", nullable: false),
                    Digest = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_legal_word_source", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_legal_revision_SourceEnId",
                schema: "identity",
                table: "legal_revision",
                column: "SourceEnId");

            migrationBuilder.CreateIndex(
                name: "IX_legal_revision_SourceViId",
                schema: "identity",
                table: "legal_revision",
                column: "SourceViId");

            migrationBuilder.AddForeignKey(
                name: "FK_legal_revision_legal_word_source_SourceEnId",
                schema: "identity",
                table: "legal_revision",
                column: "SourceEnId",
                principalSchema: "identity",
                principalTable: "legal_word_source",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_legal_revision_legal_word_source_SourceViId",
                schema: "identity",
                table: "legal_revision",
                column: "SourceViId",
                principalSchema: "identity",
                principalTable: "legal_word_source",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_legal_revision_legal_word_source_SourceEnId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropForeignKey(
                name: "FK_legal_revision_legal_word_source_SourceViId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropTable(
                name: "legal_word_source",
                schema: "identity");

            migrationBuilder.DropIndex(
                name: "IX_legal_revision_SourceEnId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropIndex(
                name: "IX_legal_revision_SourceViId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "SourceEnId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "SourceViId",
                schema: "identity",
                table: "legal_revision");
        }
    }
}
