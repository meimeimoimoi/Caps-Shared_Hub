using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Ingestion.Migrations
{
    /// <inheritdoc />
    public partial class AddApprovedByEmail : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "approved_by_email",
                schema: "knowledge",
                table: "knowledge_document",
                type: "character varying(256)",
                maxLength: 256,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "approved_by_email",
                schema: "knowledge",
                table: "knowledge_document");
        }
    }
}
