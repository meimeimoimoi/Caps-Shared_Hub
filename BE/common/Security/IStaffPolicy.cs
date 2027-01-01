namespace Caps.Common.Security;

public interface IStaffPolicy
{
    Task<StaffPolicy> ReadAsync(CancellationToken ct);
}
