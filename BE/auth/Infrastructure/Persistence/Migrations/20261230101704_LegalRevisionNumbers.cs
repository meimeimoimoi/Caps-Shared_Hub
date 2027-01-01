using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Auth.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class LegalRevisionNumbers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_legal_revision_Kind_Version",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.AddColumn<int>(
                name: "RevisionNumber",
                schema: "identity",
                table: "legal_revision",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            // Preserve published contract numbers referenced by signed snapshots.
            migrationBuilder.Sql(
                """
                WITH numbered AS (
                    SELECT "Id", "Version" AS seq,
                        CASE WHEN "Kind" IN ('contract', 'expert-agreement', 'nda')
                            THEN COALESCE(
                                min("Version") FILTER (WHERE "PublishedAt" IS NOT NULL)
                                    OVER (PARTITION BY "Kind" ORDER BY "Version" ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING),
                                1 + COALESCE(max("Version") FILTER (WHERE "PublishedAt" IS NOT NULL)
                                    OVER (PARTITION BY "Kind"), 0))
                            ELSE 1 + count("PublishedAt") OVER (
                                PARTITION BY "Kind" ORDER BY "Version" ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
                        END AS edition
                    FROM identity.legal_revision
                )
                UPDATE identity.legal_revision r
                SET "RevisionNumber" = n.seq, "Version" = n.edition
                FROM numbered n WHERE r."Id" = n."Id";
                ALTER TABLE identity.legal_revision ALTER COLUMN "RevisionNumber" DROP DEFAULT;
                """
            );

            migrationBuilder.CreateIndex(
                name: "IX_legal_revision_Kind_RevisionNumber",
                schema: "identity",
                table: "legal_revision",
                columns: new[] { "Kind", "RevisionNumber" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_legal_revision_Kind_Version",
                schema: "identity",
                table: "legal_revision",
                columns: new[] { "Kind", "Version" },
                unique: true,
                filter: "\"PublishedAt\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_legal_revision_Kind_RevisionNumber",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.DropIndex(
                name: "IX_legal_revision_Kind_Version",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.Sql(
                """UPDATE identity.legal_revision SET "Version" = "RevisionNumber";"""
            );

            migrationBuilder.DropColumn(
                name: "RevisionNumber",
                schema: "identity",
                table: "legal_revision");

            migrationBuilder.CreateIndex(
                name: "IX_legal_revision_Kind_Version",
                schema: "identity",
                table: "legal_revision",
                columns: new[] { "Kind", "Version" },
                unique: true);
        }
    }
}
