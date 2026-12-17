using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Expert.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DocumentTypeOfferHistory : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "document_type_offer_change",
                schema: "expert",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    expert_profile_id = table.Column<Guid>(type: "uuid", nullable: false),
                    service_code = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    document_type = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    old_fee = table.Column<long>(type: "bigint", nullable: true),
                    new_fee = table.Column<long>(type: "bigint", nullable: true),
                    old_accepting = table.Column<bool>(type: "boolean", nullable: false),
                    new_accepting = table.Column<bool>(type: "boolean", nullable: false),
                    changed_by = table.Column<Guid>(type: "uuid", nullable: false),
                    changed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_document_type_offer_change", x => x.id);
                    table.ForeignKey(
                        name: "fk_document_type_offer_change_profile",
                        column: x => x.expert_profile_id,
                        principalSchema: "expert",
                        principalTable: "expert_profile",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_document_type_offer_change_history",
                schema: "expert",
                table: "document_type_offer_change",
                columns: new[] { "expert_profile_id", "service_code", "changed_at" });

            // Like the service price history: reject edits and deletes whatever role runs them
            migrationBuilder.Sql(
                """
                CREATE FUNCTION expert.reject_document_type_change_edit() RETURNS trigger
                LANGUAGE plpgsql AS $$
                BEGIN
                    RAISE EXCEPTION 'document_type_offer_change is append-only';
                END;
                $$;
                CREATE TRIGGER trg_document_type_offer_change_append_only
                    BEFORE UPDATE OR DELETE ON expert.document_type_offer_change
                    FOR EACH ROW EXECUTE FUNCTION expert.reject_document_type_change_edit();
                """
            );
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                "DROP TRIGGER IF EXISTS trg_document_type_offer_change_append_only ON expert.document_type_offer_change;"
            );
            migrationBuilder.Sql("DROP FUNCTION IF EXISTS expert.reject_document_type_change_edit();");
            migrationBuilder.DropTable(
                name: "document_type_offer_change",
                schema: "expert");
        }
    }
}
