using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Common.Security;

public sealed record StaffPolicy(bool Enabled, long Version)
{
    public string Bind(string scope) => Version == 0 ? scope : $"{scope}:policy:{Version}";

    public static Task<StaffPolicy> ReadAsync(HttpContext http)
    {
        var services = http.RequestServices;
        var source = services.GetService<IStaffPolicy>();
        return source?.ReadAsync(http.RequestAborted)
            ?? Task.FromResult(
                new StaffPolicy(
                    StaffVerification.Enabled(services.GetRequiredService<IConfiguration>()),
                    0
                )
            );
    }
}
