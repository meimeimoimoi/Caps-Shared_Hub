using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Caps.Expert.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ClientAnswersInOneWorkingDay : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Decision of 2026-12-18: the client answers the expert's question within 1 working day (was 3). Each
            // service gets a new row copied from the rate in force, so the other rules an admin set stay, and booked
            // cases keep the deadline frozen on them.
            migrationBuilder.Sql(
                """
                INSERT INTO expert.platform_fee (id, service_code, percent, late_penalty_hours, late_penalty_percent,
                    late_cancel_hours, no_response_days, no_response_refund_percent, no_response_expert_percent,
                    no_delivery_refund_percent, effective_from, set_by, reason)
                SELECT gen_random_uuid(), f.service_code, f.percent, f.late_penalty_hours, f.late_penalty_percent,
                    f.late_cancel_hours, 1, f.no_response_refund_percent, f.no_response_expert_percent,
                    f.no_delivery_refund_percent, now(), '00000000-0000-0000-0000-000000000000',
                    'Rút hạn khách bổ sung hồ sơ xuống 1 ngày làm việc (18/12/2026).'
                FROM (
                    SELECT DISTINCT ON (service_code) * FROM expert.platform_fee
                    WHERE cancelled_at IS NULL AND effective_from <= now()
                    ORDER BY service_code, effective_from DESC
                ) f
                WHERE f.no_response_days > 1
                """
            );
            // A rate already announced for later must not bring the old deadline back
            migrationBuilder.Sql(
                """
                UPDATE expert.platform_fee SET no_response_days = 1
                WHERE cancelled_at IS NULL AND effective_from > now() AND no_response_days > 1
                """
            );
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                """
                DELETE FROM expert.platform_fee
                WHERE reason = 'Rút hạn khách bổ sung hồ sơ xuống 1 ngày làm việc (18/12/2026).'
                """
            );
        }
    }
}
