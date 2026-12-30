using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Auth.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class LegalLifecycle : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "AppendixTo",
                schema: "identity",
                table: "legal_revision",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PreviousId",
                schema: "identity",
                table: "legal_revision",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Reason",
                schema: "identity",
                table: "legal_revision",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "RequireAcceptance",
                schema: "identity",
                table: "legal_revision",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_legal_revision_AppendixTo",
                schema: "identity",
                table: "legal_revision",
                column: "AppendixTo");

            migrationBuilder.CreateIndex(
                name: "IX_legal_revision_PreviousId",
                schema: "identity",
                table: "legal_revision",
                column: "PreviousId");

            migrationBuilder.AddForeignKey(
                name: "FK_legal_revision_legal_revision_AppendixTo",
                schema: "identity",
                table: "legal_revision",
                column: "AppendixTo",
                principalSchema: "identity",
                principalTable: "legal_revision",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_legal_revision_legal_revision_PreviousId",
                schema: "identity",
                table: "legal_revision",
                column: "PreviousId",
                principalSchema: "identity",
                principalTable: "legal_revision",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_legal_revision_legal_revision_AppendixTo",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropForeignKey(
                name: "FK_legal_revision_legal_revision_PreviousId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropIndex(
                name: "IX_legal_revision_AppendixTo",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropIndex(
                name: "IX_legal_revision_PreviousId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "AppendixTo",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "PreviousId",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "Reason",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropColumn(
                name: "RequireAcceptance",
                schema: "identity",
                table: "legal_revision");
        }
    }
}
