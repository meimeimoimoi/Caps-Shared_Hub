using System.Security.Cryptography;
using System.Text;
using Caps.Common.Application;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Common.Security;

/// <summary>Requires a fresh one-time passkey proof for the exact HTTP request.</summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class RequireStaffActionAttribute
    : Attribute,
        IAsyncAuthorizationFilter,
        IOrderedFilter
{
    private const int MaxBody = 32 * 1024;
    public int Order => 100;
    public bool RequireEnabledPolicy { get; set; }

    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        var http = context.HttpContext;
        var services = http.RequestServices;
        if (!StaffVerification.Enabled(services.GetRequiredService<IConfiguration>()))
        {
            if (RequireEnabledPolicy)
            {
                throw CommonErrors.SessionCheckUnavailable();
            }
            return;
        }
        if (http.Items.ContainsKey(SessionRevocationCheck.UncheckedItem))
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
        var verification =
            services.GetService<StaffVerification>()
            ?? throw CommonErrors.SessionCheckUnavailable();
        var scope = StaffVerification.Scope(http.User);
        var proof = http.Request.Headers["X-Caps-Staff-Proof"];
        if (!await verification.IsVerifiedAsync(scope))
        {
            throw StaffVerification.Required();
        }
        if (proof.Count != 1)
        {
            throw StaffVerification.ActionRequired();
        }
        var request = http.Request;
        if (request.ContentLength > MaxBody)
        {
            throw StaffVerification.ActionRequired();
        }
        request.EnableBuffering(bufferThreshold: MaxBody, bufferLimit: MaxBody + 1);
        var body = new byte[MaxBody + 1];
        var count = await request.Body.ReadAtLeastAsync(
            body,
            body.Length,
            false,
            http.RequestAborted
        );
        request.Body.Position = 0;
        if (count > MaxBody)
        {
            throw StaffVerification.ActionRequired();
        }
        var bodyHash = Convert.ToHexString(SHA256.HashData(body.AsSpan(0, count)));
        var requestHash = Fingerprint(
            request.Method,
            request.Path + request.QueryString.Value,
            bodyHash
        );
        if (!await verification.ConsumeAsync(scope, proof.ToString(), requestHash))
        {
            throw StaffVerification.ActionRequired();
        }
    }

    /// <summary>Fingerprints the method, request target and exact body for a passkey proof.</summary>
    public static string Fingerprint(string method, string target, string bodyHash) =>
        Convert.ToHexString(
            SHA256.HashData(
                Encoding.UTF8.GetBytes(
                    $"{method.ToUpperInvariant()}\n{target}\n{bodyHash.ToUpperInvariant()}"
                )
            )
        );
}
