using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Workflow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class TemplateApproval : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "proposal",
                schema: "workspace",
                table: "template_version",
                type: "jsonb",
                nullable: true);

            // Released versions, also older years' deprecated ones: only a published checklist proves the requirement.
            migrationBuilder.Sql(
                """
                UPDATE workspace.template_version AS v
                SET proposal = jsonb_build_object(
                    'name', t.name, 'description', t.description,
                    'expertFields', t.expert_fields, 'revision', v.id,
                    'requiresChecklist', true, 'items', c.items, 'checklistId', c.id)
                FROM workspace.template AS t
                JOIN review.review_checklist AS c
                  ON c.document_type = t.code AND c.status = 'PUBLISHED'
                WHERE v.template_id = t.id AND v.tax_year = c.tax_year
                  AND v.status IN ('PUBLISHED', 'DEPRECATED');
                """
            );
            // Released templates with expert fields but no paper list stay bookable for the
            // document alone (decision 20/12); without this they would close at deploy.
            migrationBuilder.Sql(
                """
                UPDATE workspace.template_version AS v
                SET proposal = jsonb_build_object(
                    'name', t.name, 'description', t.description,
                    'expertFields', t.expert_fields, 'revision', v.id,
                    'requiresChecklist', false)
                FROM workspace.template AS t
                WHERE v.template_id = t.id AND v.status IN ('PUBLISHED', 'DEPRECATED')
                  AND v.proposal IS NULL AND cardinality(t.expert_fields) > 0;
                """
            );
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "proposal",
                schema: "workspace",
                table: "template_version");
        }
    }
}
