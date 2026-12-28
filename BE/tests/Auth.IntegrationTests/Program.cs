using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Caps.Auth.Api;
using Caps.Auth.Application;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Application.Features.EmailVerification;
using Caps.Auth.Application.Features.Sessions;
using Caps.Auth.Infrastructure;
using Caps.Auth.Infrastructure.Email;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Auth.Infrastructure.Security;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Contracts;
using Caps.Notification;
using MassTransit;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;

// Runs only against a dedicated test DB. Sends no real email; reads the encrypted outbox with the test key.
var connection =
    Environment.GetEnvironmentVariable("AUTH_TEST_CONNECTION")
    ?? throw new Exception("AUTH_TEST_CONNECTION required.");
var keyPath =
    Environment.GetEnvironmentVariable("AUTH_TEST_KEYS")
    ?? throw new Exception("AUTH_TEST_KEYS required.");
var baseUrl = Environment.GetEnvironmentVariable("AUTH_TEST_URL") ?? "http://127.0.0.1:55190";
var authUrl = Environment.GetEnvironmentVariable("AUTH_TEST_AUTH_URL") ?? "http://127.0.0.1:55194";
var jwtKeyPath =
    Environment.GetEnvironmentVariable("AUTH_TEST_JWT_KEY")
    ?? throw new Exception("AUTH_TEST_JWT_KEY required.");
if (!new Npgsql.NpgsqlConnectionStringBuilder(connection).Database!.EndsWith("_test"))
    throw new Exception("Use a dedicated database ending _test.");
var options = new DbContextOptionsBuilder<AuthDbContext>().UseNpgsql(connection).Options;
var protector = DataProtectionProvider
    .Create(new DirectoryInfo(keyPath), x => x.SetApplicationName("caps-auth"))
    .CreateProtector("AuthEmailOutbox.v1");

// Stands in for workflow: the expert service asks it for the applicant's open cases before an application is sent
using var workflowStub = new HttpListener();
workflowStub.Prefixes.Add(
    Environment.GetEnvironmentVariable("AUTH_TEST_WORKFLOW_STUB") ?? "http://127.0.0.1:55197/"
);
workflowStub.Start();
_ = Task.Run(async () =>
{
    while (workflowStub.IsListening)
    {
        var context = await workflowStub.GetContextAsync();
        var openCases = context.Request.Url!.AbsolutePath.EndsWith("/open-cases");
        context.Response.StatusCode = openCases ? 200 : 404;
        if (openCases)
        {
            context.Response.ContentType = "application/json";
            await context.Response.OutputStream.WriteAsync(
                """{"data":{"asClient":0,"asExpert":0}}"""u8.ToArray()
            );
        }
        context.Response.Close();
    }
});
var passed = 0;
void Check(bool condition, string description)
{
    if (!condition)
        throw new Exception("FAIL: " + description);
    Console.WriteLine("PASS: " + description);
    passed++;
}
HttpClient Client()
{
    var c = new HttpClient(new HttpClientHandler { UseCookies = false })
    {
        BaseAddress = new Uri(baseUrl),
    };
    c.DefaultRequestHeaders.Add("X-Caps-Client", "spa");
    c.DefaultRequestHeaders.Add("Origin", "http://localhost:5173");
    return c;
}
async Task<(HttpResponseMessage Response, JsonElement Json)> Post(
    HttpClient c,
    string path,
    object body
)
{
    var r = await c.PostAsJsonAsync(path, body);
    var json = JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.Clone();
    return (r, json);
}
string Access(JsonElement j) => j.GetProperty("data").GetProperty("accessToken").GetString()!;
string Refresh(HttpResponseMessage r) =>
    string.Join("; ", r.Headers.GetValues("Set-Cookie").Select(cookie => cookie.Split(';')[0]));
void Bearer(HttpClient c, string access) =>
    c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", access);
async Task<string> EmailToken(string email, string purpose)
{
    await using var db = new AuthDbContext(options);
    var rows = await db.EmailOutbox.OrderByDescending(x => x.CreatedAt).ToListAsync();
    foreach (var row in rows)
    {
        var m = JsonSerializer.Deserialize<AuthEmailRequestedEvent>(
            protector.Unprotect(row.ProtectedPayload)
        )!;
        if (m.Email == email && m.Purpose == purpose)
            return new Uri(m.Link).Fragment.Split("token=")[1];
    }
    throw new Exception("Email outbox not found.");
}
async Task<string> EmailCode(string email)
{
    await using var db = new AuthDbContext(options);
    var rows = await db.EmailOutbox.OrderByDescending(x => x.CreatedAt).ToListAsync();
    foreach (var row in rows)
    {
        var m = JsonSerializer.Deserialize<AuthEmailRequestedEvent>(
            protector.Unprotect(row.ProtectedPayload)
        )!;
        if (m.Email == email && m.Code != null)
            return m.Code;
    }
    throw new Exception("Verification code not found.");
}
using var c = Client();
var email = "flow-" + Guid.NewGuid().ToString("N") + "@caps.test";
var password = "Caps-auth-test-123!";
var reg = await Post(
    c,
    "/api/v1/auth/register",
    new
    {
        email,
        password,
        displayName = "Test User",
        role = "SYSTEM_ADMIN",
    }
);
Check(reg.Response.StatusCode == HttpStatusCode.OK, "register through YARP");
var userId = Guid.Parse(
    reg.Json.GetProperty("data").GetProperty("user").GetProperty("userId").GetString()!
);
var initialAccess = Access(reg.Json);
Bearer(c, initialAccess);
var initialRefresh = Refresh(reg.Response);
Check(
    reg.Response.Headers.GetValues("Set-Cookie")
        .Single(cookie => cookie.StartsWith("caps_refresh="))
        .Contains("httponly", StringComparison.OrdinalIgnoreCase),
    "refresh cookie HttpOnly"
);
await using (var db = new AuthDbContext(options))
{
    var u = await db.Users.FindAsync(userId);
    Check(
        u!.PasswordHash != password && u.PasswordHash!.Length != 64,
        "password uses Identity hasher"
    );
    Check(
        await db.UserRoles.Where(x => x.UserId == userId).Select(x => x.Role.Code).SingleAsync()
            == "USER",
        "register cannot self-assign admin"
    );
    Check(
        (await db.RefreshTokens.SingleAsync(x => x.UserId == userId)).TokenHash
            != initialRefresh.Split('=')[1],
        "refresh token stored as hash"
    );
}
var dup = await Post(
    c,
    "/api/v1/auth/register",
    new { email = email.ToUpperInvariant(), password }
);
Check(dup.Response.StatusCode == HttpStatusCode.Conflict, "normalized duplicate rejected");
Check(
    (await c.GetAsync("/api/v1/users/me")).IsSuccessStatusCode,
    "pending user can view own profile"
);
Check(
    (await c.PutAsJsonAsync("/api/v1/users/me", new { displayName = "Changed" })).StatusCode
        == HttpStatusCode.Forbidden,
    "pending user denied business mutation"
);
var verify = await EmailToken(email, "VERIFY_EMAIL");
Check(
    (await Post(c, "/api/v1/auth/verify-email", new { token = verify }))
        .Response
        .IsSuccessStatusCode,
    "email verify activates user"
);
Check(
    (await Post(c, "/api/v1/auth/verify-email", new { token = verify })).Response.StatusCode
        == HttpStatusCode.Unauthorized,
    "verification single use"
);
var login = await Post(c, "/api/v1/auth/login", new { email, password });
Check(login.Response.IsSuccessStatusCode, "active login");
var access = Access(login.Json);
var cookie = Refresh(login.Response);
Bearer(c, access);

// RS256: the header names the key, auth publishes only its public part, forged tokens are rejected
var tokenHeader = JsonDocument
    .Parse(Base64UrlEncoder.Decode(access.Split('.')[0]))
    .RootElement.Clone();
Check(tokenHeader.GetProperty("alg").GetString() == "RS256", "access token signed with RS256");
var kid = tokenHeader.GetProperty("kid").GetString();
using (var direct = new HttpClient { BaseAddress = new Uri(authUrl) })
{
    var jwks = JsonDocument
        .Parse(await direct.GetStringAsync("/.well-known/jwks.json"))
        .RootElement.Clone();
    Check(
        jwks.GetProperty("keys")
            .EnumerateArray()
            .Any(k => k.GetProperty("kid").GetString() == kid && !k.TryGetProperty("d", out _)),
        "JWKS publishes the signing key without private parts"
    );
}
string Forge(string alg, string signature) =>
    Base64UrlEncoder.Encode($"{{\"alg\":\"{alg}\",\"typ\":\"JWT\",\"kid\":\"{kid}\"}}")
    + "."
    + access.Split('.')[1]
    + "."
    + signature;
var unsigned = Forge("none", "");
var hs256Body = Forge("HS256", "").TrimEnd('.');

// Signed with the former shared HS256 key that every service used to hold
var hs256 =
    hs256Body
    + "."
    + Base64UrlEncoder.Encode(
        new System.Security.Cryptography.HMACSHA256(
            System.Text.Encoding.UTF8.GetBytes("CHANGE_ME_dev_only_min_32_chars_1234567890")
        ).ComputeHash(System.Text.Encoding.ASCII.GetBytes(hs256Body))
    );
foreach (var (forged, name) in new[] { (hs256, "HS256"), (unsigned, "alg none") })
{
    using var attacker = Client();
    Bearer(attacker, forged);
    Check(
        (await attacker.GetAsync("/api/v1/users/me")).StatusCode == HttpStatusCode.Unauthorized,
        $"{name} token rejected by auth"
    );
    Check(
        (await attacker.GetAsync("/api/v1/experts/me/application")).StatusCode
            == HttpStatusCode.Unauthorized,
        $"{name} token rejected on the expert route"
    );
}
Check(
    (
        await c.PutAsJsonAsync(
            "/api/v1/users/me",
            new { displayName = "Updated", phone = "+84901234567" }
        )
    ).IsSuccessStatusCode,
    "update own profile"
);
Check(
    (await c.GetAsync("/api/v1/users/me/business-profile")).IsSuccessStatusCode,
    "get empty business profile"
);
Check(
    (
        await c.PutAsJsonAsync(
            "/api/v1/users/me/business-profile",
            new
            {
                companyName = "Caps",
                taxCode = "0123456789",
                address = "Test",
            }
        )
    ).IsSuccessStatusCode,
    "upsert business profile"
);
var bp = JsonDocument
    .Parse(await c.GetStringAsync("/api/v1/users/me/business-profile"))
    .RootElement;
Check(
    bp.GetProperty("data").GetProperty("companyName").GetString() == "Caps",
    "read business profile"
);
c.DefaultRequestHeaders.Remove("Cookie");
c.DefaultRequestHeaders.Add("Cookie", cookie);
var refresh = await Post(c, "/api/v1/auth/refresh-token", new { });
Check(
    refresh.Response.IsSuccessStatusCode && Refresh(refresh.Response) != cookie,
    "refresh rotation"
);
var replay = await Post(c, "/api/v1/auth/refresh-token", new { });
Check(replay.Response.StatusCode == HttpStatusCode.Unauthorized, "refresh replay rejected");
Check(
    (await c.GetAsync("/api/v1/users/me")).StatusCode == HttpStatusCode.Unauthorized,
    "replay revokes access via token version in auth service"
);
c.DefaultRequestHeaders.Remove("Cookie");
c.DefaultRequestHeaders.Authorization = null;
login = await Post(c, "/api/v1/auth/login", new { email, password });
Bearer(c, Access(login.Json));
cookie = Refresh(login.Response);
c.DefaultRequestHeaders.Add("Cookie", cookie);
const string expertMe = "/api/v1/experts/me/application";
Check(
    (await c.GetAsync(expertMe)).StatusCode != HttpStatusCode.Unauthorized,
    "expert accepts the session before logout"
);
Check((await Post(c, "/api/v1/auth/logout", new { })).Response.IsSuccessStatusCode, "logout");

// Revocation is shared through Redis: expert rejects the signed-out token without asking auth
Check(
    (await c.GetAsync(expertMe)).StatusCode == HttpStatusCode.Unauthorized,
    "logout revokes the access token at expert immediately"
);
Check(
    (await c.GetAsync("/api/v1/users/me")).StatusCode == HttpStatusCode.Unauthorized,
    "logout revokes the access token at auth immediately"
);
Check(
    (await Post(c, "/api/v1/auth/refresh-token", new { })).Response.StatusCode
        == HttpStatusCode.Unauthorized,
    "logout refresh invalid"
);
c.DefaultRequestHeaders.Remove("Cookie");
c.DefaultRequestHeaders.Authorization = null;
Check(
    (await Post(c, "/api/v1/auth/forgot-password", new { email })).Response.IsSuccessStatusCode,
    "forgot password"
);
var reset = await EmailToken(email, "RESET_PASSWORD");
Check(
    (
        await Post(
            c,
            "/api/v1/auth/reset-password",
            new { token = reset, password = "New-caps-password-123!" }
        )
    )
        .Response
        .IsSuccessStatusCode,
    "reset password"
);
Check(
    (await Post(c, "/api/v1/auth/reset-password", new { token = reset, password }))
        .Response
        .StatusCode == HttpStatusCode.Unauthorized,
    "reset single use"
);
Check(
    (await Post(c, "/api/v1/auth/login", new { email, password })).Response.StatusCode
        == HttpStatusCode.Unauthorized,
    "old password rejected"
);
Check(
    (await Post(c, "/api/v1/auth/login", new { email, password = "New-caps-password-123!" }))
        .Response
        .IsSuccessStatusCode,
    "new password works"
);

// Change password: other devices are signed out, but an old device refreshing must not kick out the new session.
const string changedPassword = "Changed-caps-password-123!";
using var deviceA = Client();
using var deviceB = Client();
var loginA = await Post(
    deviceA,
    "/api/v1/auth/login",
    new { email, password = "New-caps-password-123!" }
);
var loginB = await Post(
    deviceB,
    "/api/v1/auth/login",
    new { email, password = "New-caps-password-123!" }
);
Bearer(deviceA, Access(loginA.Json));
deviceA.DefaultRequestHeaders.Add("Cookie", Refresh(loginA.Response));
Check(
    (
        await Post(
            deviceA,
            "/api/v1/auth/change-password",
            new { currentPassword = "Wrong-caps-password-1!", newPassword = changedPassword }
        )
    )
        .Response
        .StatusCode == HttpStatusCode.BadRequest,
    "change password requires current password"
);
var change = await Post(
    deviceA,
    "/api/v1/auth/change-password",
    new { currentPassword = "New-caps-password-123!", newPassword = changedPassword }
);
Check(change.Response.IsSuccessStatusCode, "change password");
Bearer(deviceB, Access(loginB.Json));
Check(
    (await deviceB.GetAsync(expertMe)).StatusCode == HttpStatusCode.Unauthorized,
    "change password revokes other devices' access tokens at expert"
);
using (var changed = Client())
{
    Bearer(changed, Access(change.Json));
    Check(
        (await changed.GetAsync(expertMe)).StatusCode != HttpStatusCode.Unauthorized,
        "the new session after a password change works at expert"
    );
}
deviceB.DefaultRequestHeaders.Authorization = null;
deviceB.DefaultRequestHeaders.Add("Cookie", Refresh(loginB.Response));
Check(
    (await Post(deviceB, "/api/v1/auth/refresh-token", new { })).Response.StatusCode
        == HttpStatusCode.Unauthorized,
    "change password signs out other devices"
);
deviceA.DefaultRequestHeaders.Remove("Cookie");
deviceA.DefaultRequestHeaders.Add("Cookie", Refresh(change.Response));
Check(
    (await Post(deviceA, "/api/v1/auth/refresh-token", new { })).Response.IsSuccessStatusCode,
    "stale device refresh does not revoke the new session"
);

// Avatar: format detected from content, served publicly through a versioned URL.
Bearer(deviceA, Access(change.Json));
var png = Convert.FromBase64String(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
);
async Task<HttpResponseMessage> PutAvatar(byte[] bytes)
{
    var file = new ByteArrayContent(bytes);
    file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
    var form = new MultipartFormDataContent { { file, "file", "avatar.png" } };
    return await deviceA.PutAsync("/api/v1/users/me/avatar", form);
}
var avatar = await PutAvatar(png);
var avatarUrl = JsonDocument
    .Parse(await avatar.Content.ReadAsStringAsync())
    .RootElement.GetProperty("data")
    .GetProperty("avatarUrl")
    .GetString()!;
Check(
    avatar.IsSuccessStatusCode && avatarUrl.StartsWith($"/api/v1/users/{userId}/avatar"),
    "upload avatar"
);
using var anonymous = Client();
var served = await anonymous.GetAsync(avatarUrl);
Check(
    served.IsSuccessStatusCode
        && served.Content.Headers.ContentType?.MediaType == "image/png"
        && (await served.Content.ReadAsByteArrayAsync()).SequenceEqual(png),
    "avatar served anonymously"
);
Check(
    (await PutAvatar("<svg onload=alert(1)>"u8.ToArray())).StatusCode == HttpStatusCode.BadRequest,
    "avatar type sniffed from content, not trusted from header"
);
Check(
    (await deviceA.DeleteAsync("/api/v1/users/me/avatar")).IsSuccessStatusCode
        && (await anonymous.GetAsync(avatarUrl)).StatusCode == HttpStatusCode.NotFound,
    "remove avatar"
);

// Expert application (applicant side): files live in private storage; submitting requires a verified email.
const string expertBase = "/api/v1/experts/me/application";
var pdf = "%PDF-1.4\n%%EOF\n"u8.ToArray();
async Task<(HttpStatusCode Status, JsonElement Json)> ExpertCall(Task<HttpResponseMessage> request)
{
    var response = await request;
    var body = await response.Content.ReadAsStringAsync();
    return (
        response.StatusCode,
        body.Length == 0 ? default : JsonDocument.Parse(body).RootElement.Clone()
    );
}
Task<HttpResponseMessage> Upload(
    HttpClient client,
    string code,
    byte[] bytes,
    string fileName = "evidence.pdf"
)
{
    var file = new ByteArrayContent(bytes);
    file.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
    var form = new MultipartFormDataContent
    {
        { new StringContent(code), "code" },
        { file, "file", fileName },
    };
    return client.PostAsync(expertBase + "/evidence", form);
}
string Code(JsonElement j) => j.TryGetProperty("code", out var c) ? c.GetString() ?? "" : "";

using var applicant = Client();
var pendingReg = await Post(
    applicant,
    "/api/v1/auth/register",
    new { email = "applicant-" + Guid.NewGuid().ToString("N") + "@caps.test", password }
);
Bearer(applicant, Access(pendingReg.Json));
var pendingUpload = await ExpertCall(Upload(applicant, "CV", pdf));
Check(
    pendingUpload.Status == HttpStatusCode.Forbidden
        && Code(pendingUpload.Json) == "EMAIL_NOT_VERIFIED",
    "changing the expert application requires a verified email"
);

var fakeUpload = await ExpertCall(Upload(deviceA, "EV-01", "<svg onload=alert(1)>"u8.ToArray()));
Check(
    fakeUpload.Status == HttpStatusCode.BadRequest
        && Code(fakeUpload.Json) == "EVIDENCE_INVALID_TYPE",
    "evidence type sniffed from content"
);
Check(
    (await ExpertCall(deviceA.PostAsync(expertBase + "/submit", null))).Status
        == HttpStatusCode.NotFound,
    "submit without an application returns not found"
);
await deviceA.PutAsJsonAsync(expertBase, new { yearsExperience = 8 });
var draftSupplement = await ExpertCall(Upload(deviceA, "SUPPLEMENT", pdf));
Check(
    draftSupplement.Status == HttpStatusCode.BadRequest
        && Code(draftSupplement.Json) == "SUPPLEMENT_NOT_REQUESTED",
    "supplementary files are only accepted when more information is requested"
);
var incomplete = await ExpertCall(deviceA.PostAsync(expertBase + "/submit", null));
Check(
    incomplete.Status == HttpStatusCode.BadRequest
        && Code(incomplete.Json) == "APPLICATION_INCOMPLETE",
    "expert application requires CV and mandatory fields"
);
var cv = await ExpertCall(Upload(deviceA, "CV", pdf));
var cvId = cv.Json.GetProperty("data").GetProperty("evidence")[0].GetProperty("id").GetString();
var duplicateCv = await ExpertCall(Upload(deviceA, "CV", pdf));
Check(
    duplicateCv.Status == HttpStatusCode.Conflict && Code(duplicateCv.Json) == "EVIDENCE_DUPLICATE",
    "uploading the same CV twice is rejected"
);
var renamedCv = await ExpertCall(Upload(deviceA, "CV", pdf, "renamed-cv.pdf"));
Check(
    renamedCv.Status == HttpStatusCode.Conflict && Code(renamedCv.Json) == "EVIDENCE_DUPLICATE",
    "renaming a duplicate CV does not bypass content checks"
);
var changedCv = await ExpertCall(Upload(deviceA, "CV", "%PDF-1.5\n%%EOF\n"u8.ToArray()));
Check(
    changedCv.Status == HttpStatusCode.OK
        && changedCv.Json.GetProperty("data").GetProperty("evidence").GetArrayLength() == 2,
    "a CV with the same name and size but different content is accepted without storing duplicates"
);
var parallelCvUploads = await Task.WhenAll(
    ExpertCall(Upload(deviceA, "CV", "%PDF-1.6\n%%EOF\n"u8.ToArray())),
    ExpertCall(Upload(deviceA, "CV", "%PDF-1.6\n%%EOF\n"u8.ToArray(), "parallel-copy.pdf"))
);
Check(
    parallelCvUploads.Count(x => x.Status == HttpStatusCode.OK) == 1
        && parallelCvUploads.Count(x =>
            x.Status == HttpStatusCode.Conflict && Code(x.Json) == "EVIDENCE_DUPLICATE"
        ) == 1,
    "concurrent duplicate CV uploads store only one file"
);

// Submitting also needs the legal eligibility (EV-01) and tax qualification (EV-02) evidence
await ExpertCall(Upload(deviceA, "EV-01", "%PDF-1.4 ev01"u8.ToArray()));
await ExpertCall(Upload(deviceA, "EV-02", "%PDF-1.4 ev02"u8.ToArray()));
var draft = await ExpertCall(
    deviceA.PutAsJsonAsync(
        expertBase,
        new
        {
            displayName = "Integration Expert",
            phone = "0901234567",
            yearsExperience = 8,
            fields = new[] { "CORPORATE_INCOME_TAX" },
        }
    )
);
Check(
    draft.Status == HttpStatusCode.OK
        && draft.Json.GetProperty("data").GetProperty("canSubmit").GetBoolean(),
    "complete draft can be submitted"
);
var submitted = await ExpertCall(
    deviceA.PostAsJsonAsync(
        expertBase + "/submit",
        new { declarationCodes = new[] { "ACCURACY", "PROFESSIONAL_CONDUCT" }, language = "vi" }
    )
);
Check(
    submitted.Status == HttpStatusCode.OK
        && submitted.Json.GetProperty("data").GetProperty("status").GetString() == "SUBMITTED",
    "submit expert application"
);
var lockedEdit = await ExpertCall(deviceA.PutAsJsonAsync(expertBase, new { yearsExperience = 1 }));
Check(
    lockedEdit.Status == HttpStatusCode.Conflict && Code(lockedEdit.Json) == "APPLICATION_LOCKED",
    "submitted application cannot be edited"
);
var ownFile = await deviceA.GetAsync($"{expertBase}/evidence/{cvId}/file");
Check(
    ownFile.IsSuccessStatusCode
        && (await ownFile.Content.ReadAsByteArrayAsync()).SequenceEqual(pdf),
    "applicant can download own evidence"
);
Check(
    (await applicant.GetAsync($"{expertBase}/evidence/{cvId}/file")).StatusCode
        == HttpStatusCode.NotFound,
    "another user cannot open the evidence"
);

// Verify email with the 6-digit code (applicant is still pending verification)
var applicantEmail = pendingReg
    .Json.GetProperty("data")
    .GetProperty("user")
    .GetProperty("email")
    .GetString()!;
var otp = await EmailCode(applicantEmail);
var wrongCode = await Post(
    applicant,
    "/api/v1/auth/verify-email-code",
    new { code = otp == "000000" ? "111111" : "000000" }
);
Check(
    wrongCode.Response.StatusCode == HttpStatusCode.BadRequest
        && Code(wrongCode.Json) == "CODE_INVALID",
    "wrong verification code rejected"
);
var rightCode = await Post(applicant, "/api/v1/auth/verify-email-code", new { code = otp });
Check(
    rightCode.Response.IsSuccessStatusCode
        && rightCode.Json.GetProperty("data").GetProperty("user").GetProperty("status").GetString()
            == "ACTIVE",
    "verification code activates the account and returns an active session"
);

// Expertise fields after approval: added through a short review, removed at once. The service approval itself is
// written straight to the test DB, and the applicant account becomes the reviewer.
await using (var db = new AuthDbContext(options))
{
    await db.Database.ExecuteSqlAsync(
        $"""
        INSERT INTO expert.expert_service_qualification
            (id, expert_profile_id, service_code, application_id, status, submitted_at, created_at, updated_at)
        SELECT gen_random_uuid(), a.expert_profile_id, 'HUMAN_VERIFICATION', a.id, 'APPROVED_FOR_SERVICE', now(), now(), now()
        FROM expert.expert_application a JOIN expert.expert_profile p ON p.id = a.expert_profile_id
        WHERE p.user_id = {userId}
        """
    );
    var reviewerId = Guid.Parse(
        pendingReg.Json.GetProperty("data").GetProperty("user").GetProperty("userId").GetString()!
    );
    var reviewerRole = await db.Roles.SingleAsync(x => x.Code == "AUTHOR_REVIEWER");
    await db.UserRoles.Where(x => x.UserId == reviewerId).ExecuteDeleteAsync();
    db.UserRoles.Add(new() { UserId = reviewerId, RoleId = reviewerRole.Id });
    await db.SaveChangesAsync();
}
var reviewerLogin = await Post(
    applicant,
    "/api/v1/auth/login",
    new { email = applicantEmail, password }
);
Bearer(applicant, Access(reviewerLogin.Json));
const string fieldsBase = "/api/v1/experts/me/fields";
const string fieldQueue = "/api/v1/admin/experts/field-changes";
Task<HttpResponseMessage> RequestField(string field, string? replaces, byte[] bytes)
{
    var form = new MultipartFormDataContent
    {
        { new StringContent(field), "field" },
        { new StringContent("Ten years in this field"), "explanation" },
        { new ByteArrayContent(bytes), "files", "certificate.pdf" },
    };
    if (replaces != null)
        form.Add(new StringContent(replaces), "replaces");
    return deviceA.PostAsync(fieldsBase + "/requests", form);
}
string? lastSubmittedAt = null;
async Task<(HttpStatusCode Status, JsonElement Json)> FieldCall(Task<HttpResponseMessage> call)
{
    // Remembers the submission the reviewer is looking at: the newest request of the latest answer
    var result = await ExpertCall(call);
    lastSubmittedAt = result
        .Json.GetProperty("data")
        .GetProperty("requests")[0]
        .GetProperty("submittedAt")
        .GetString();
    return result;
}
Task<(HttpStatusCode Status, JsonElement Json)> DecideField(
    string id,
    string result,
    string? submittedAt = null
) =>
    ExpertCall(
        applicant.PostAsJsonAsync(
            $"{fieldQueue}/{id}/decision",
            new
            {
                competencies = new[]
                {
                    new
                    {
                        code = "C1",
                        result = "PASS",
                        note = "Certificate covers it",
                    },
                    new
                    {
                        code = "C4",
                        result,
                        note = "Checked the sample work",
                    },
                },
                submittedAt = submittedAt ?? lastSubmittedAt,
            }
        )
    );
string[] FieldsOf(JsonElement j) =>
    j.GetProperty("data")
        .GetProperty("fields")
        .EnumerateArray()
        .Select(x => x.GetString()!)
        .ToArray();
string RequestId(JsonElement j) =>
    j.GetProperty("data").GetProperty("requests")[0].GetProperty("id").GetString()!;

var audit = await FieldCall(RequestField("AUDIT", null, pdf));
Check(
    audit.Status == HttpStatusCode.OK
        && FieldsOf(audit.Json).SequenceEqual(new[] { "CORPORATE_INCOME_TAX" }),
    "a requested field does not show before the review"
);
var auditId = RequestId(audit.Json);
var auditFile = audit
    .Json.GetProperty("data")
    .GetProperty("requests")[0]
    .GetProperty("files")[0]
    .GetProperty("id")
    .GetString();
Check(
    (await ExpertCall(deviceA.GetAsync(fieldQueue))).Status == HttpStatusCode.Forbidden
        && (
            await applicant.GetAsync($"{fieldsBase}/requests/{auditId}/files/{auditFile}")
        ).StatusCode == HttpStatusCode.NotFound,
    "experts cannot open the field queue or another expert's evidence"
);
var queued = await ExpertCall(applicant.GetAsync(fieldQueue));
Check(
    queued.Status == HttpStatusCode.OK
        && queued
            .Json.GetProperty("data")
            .EnumerateArray()
            .Any(x => x.GetProperty("request").GetProperty("id").GetString() == auditId)
        && (
            await (
                await applicant.GetAsync($"{fieldQueue}/{auditId}/files/{auditFile}")
            ).Content.ReadAsByteArrayAsync()
        ).SequenceEqual(pdf),
    "the reviewer sees the field request and its evidence"
);
await DecideField(auditId, "NEED_MORE_INFORMATION");
var supplement = new MultipartFormDataContent { { new StringContent("Two more clients"), "note" } };
var firstSubmission = lastSubmittedAt;
await FieldCall(deviceA.PostAsync($"{fieldsBase}/requests/{auditId}/supplement", supplement));
var stale = await DecideField(auditId, "FAIL", firstSubmission);
Check(
    stale.Status == HttpStatusCode.Conflict && Code(stale.Json) == "FIELD_CHANGE_UPDATED",
    "a reviewer who has not seen the latest supplement cannot decide"
);
await using var db2 = new AuthDbContext(options);
Task SetService(string status) =>
    db2.Database.ExecuteSqlAsync(
        $"""
        UPDATE expert.expert_service_qualification SET status = {status}
        WHERE expert_profile_id = (SELECT id FROM expert.expert_profile WHERE user_id = {userId})
        """
    );
await SetService("SUSPENDED");
var onHold = await DecideField(auditId, "PASS");
var held = await ExpertCall(applicant.GetAsync(fieldQueue));
await SetService("APPROVED_FOR_SERVICE");
Check(
    onHold.Status == HttpStatusCode.Conflict
        && Code(onHold.Json) == "FIELD_CHANGE_ON_HOLD"
        && !held.Json.ToString().Contains(auditId),
    "a suspended expert gets no new field, and the request waits outside the queue"
);
var malformed = await ExpertCall(
    applicant.PostAsJsonAsync(
        $"{fieldQueue}/{auditId}/decision",
        new { competencies = new object?[] { null, null }, submittedAt = lastSubmittedAt }
    )
);
Check(malformed.Status == HttpStatusCode.BadRequest, "empty criteria are refused, not a crash");
var decisions = await Task.WhenAll(DecideField(auditId, "PASS"), DecideField(auditId, "PASS"));
var afterPass = await ExpertCall(deviceA.GetAsync(fieldsBase));
Check(
    decisions
        .Select(x => x.Status)
        .Order()
        .SequenceEqual(new[] { HttpStatusCode.NoContent, HttpStatusCode.Conflict })
        && FieldsOf(afterPass.Json).SequenceEqual(new[] { "CORPORATE_INCOME_TAX", "AUDIT" }),
    "of two concurrent field decisions one counts, and the field shows on the profile"
);
var races = await Task.WhenAll(
    ExpertCall(RequestField("TAX_ADVISORY", null, pdf)),
    ExpertCall(RequestField("TAX_FINALIZATION", null, pdf))
);
Check(
    races.Count(x => x.Status == HttpStatusCode.OK) == 1
        && races.Count(x => Code(x.Json) == "FIELD_LIMIT") == 1,
    "concurrent field requests cannot pass the limit of 3"
);
var swap = await FieldCall(RequestField("FINANCIAL_REPORTING", "AUDIT", pdf));
await DecideField(RequestId(swap.Json), "FAIL");
await using (var db = new AuthDbContext(options))
{
    var payload = await db
        .Database.SqlQuery<string>(
            $"""
            SELECT payload AS "Value" FROM expert.notification_outbox
            WHERE message_type = 'ExpertFieldChangeDecidedEvent' ORDER BY created_at DESC LIMIT 1
            """
        )
        .SingleAsync();
    var decided = JsonSerializer.Deserialize<ExpertFieldChangeDecidedEvent>(payload)!;
    var mail = Caps.Notification.Features.ExpertDecisions.ExpertDecisionEmailTemplate.Build(
        decided,
        "http://localhost/expert/bio"
    );
    Check(
        decided.UserId == userId
            && decided.Outcome == "REJECTED"
            && mail.Subject.Contains("Báo cáo tài chính")
            && mail.Text.Contains("Checked the sample work")
            && !mail.Text.Contains("Certificate covers it"),
        "a field decision is queued for the expert with only the unmet criterion in the email"
    );
}
var again = await ExpertCall(RequestField("FINANCIAL_REPORTING", "AUDIT", pdf));
var removed = await ExpertCall(deviceA.DeleteAsync(fieldsBase + "/AUDIT"));
Check(
    Code(again.Json) == "REAPPLY_TOO_EARLY"
        && FieldsOf(removed.Json).SequenceEqual(new[] { "CORPORATE_INCOME_TAX" }),
    "a failed swap keeps the old field, starts the waiting time, and the old field can be removed"
);
Check(
    Code((await ExpertCall(deviceA.DeleteAsync(fieldsBase + "/CORPORATE_INCOME_TAX"))).Json)
        == "FIELD_LAST",
    "the last field stays"
);

var disposable = await Post(
    applicant,
    "/api/v1/auth/register",
    new { email = "someone@mailinator.com", password }
);
Check(
    disposable.Response.StatusCode == HttpStatusCode.BadRequest
        && Code(disposable.Json) == "EMAIL_DISPOSABLE",
    "disposable email domains are rejected at registration"
);
using var csrf = Client();
csrf.DefaultRequestHeaders.Remove("X-Caps-Client");
Check(
    (await Post(csrf, "/api/v1/auth/refresh-token", new { })).Response.StatusCode
        == HttpStatusCode.Forbidden,
    "missing CSRF client header rejected"
);
Check(
    (await c.GetAsync("/api/v1/users/me")).StatusCode == HttpStatusCode.Unauthorized,
    "anonymous me denied"
);

// Check concurrency/expiry directly against real PostgreSQL without using the HTTP quota.
var provider = DataProtectionProvider.Create(
    new DirectoryInfo(keyPath),
    x => x.SetApplicationName("caps-auth")
);
var jwt = new Caps.Common.Security.JwtOptions();

// Same key file as the running auth service (Development generates it there on first start)
var signingKeys = JwtSigningKeys.Load(new JwtSigningOptions { DevKeyPath = jwtKeyPath }, true);

// Same composition as the API: handlers resolved from DI, one scope (and DbContext) per call
var core = new ServiceCollection();
core.AddSingleton(jwt);
core.AddSingleton(signingKeys);
core.AddLogging();

// Same Redis as the running services, so in-process revocations are visible to them
core.AddCapsSessionRevocation(
    new ConfigurationBuilder()
        .AddInMemoryCollection(
            new Dictionary<string, string?>
            {
                ["ConnectionStrings:Redis"] =
                    Environment.GetEnvironmentVariable("ConnectionStrings__Redis")
                    ?? "127.0.0.1:6379",
            }
        )
        .Build()
);
core.AddSingleton<IDataProtectionProvider>(provider);
core.AddSingleton(TimeProvider.System);
core.AddSingleton(Microsoft.Extensions.Options.Options.Create(new AuthOptions()));
core.AddSingleton<Caps.Auth.Application.Abstractions.IEmailDomainPolicy, AllowAllEmails>();
core.AddAuthApplication();
core.AddAuthInfrastructure(connection);
await using var coreServices = core.BuildServiceProvider();
T Fresh<T>()
    where T : notnull => coreServices.CreateScope().ServiceProvider.GetRequiredService<T>();
Task<SessionResult> RegisterAsync(string email, string pwd) =>
    Fresh<ICommandHandler<RegisterCommand, SessionResult>>()
        .HandleAsync(new(email, pwd, null), default);
Task<SessionResult> LoginAsync(string email, string pwd) =>
    Fresh<ICommandHandler<LoginCommand, SessionResult>>().HandleAsync(new(email, pwd), default);
Task<SessionResult> RefreshAsync(string token) =>
    Fresh<ICommandHandler<RefreshSessionCommand, SessionResult>>().HandleAsync(new(token), default);
Task VerifyAsync(string token) =>
    Fresh<ICommandHandler<VerifyEmailCommand>>().HandleAsync(new(token), default);
Task ResendAsync(Guid userId) =>
    Fresh<ICommandHandler<ResendVerificationCommand>>().HandleAsync(new(userId), default);
async Task<int> Status(Func<Task> action)
{
    try
    {
        await action();
        return 200;
    }
    catch (Caps.Common.Domain.AppException e)
    {
        return Caps.Common.Api.ApiErrors.StatusCodeOf(e.Type);
    }
}
var raceEmail = "race-" + Guid.NewGuid().ToString("N") + "@caps.test";
var registrations = await Task.WhenAll(
    Enumerable
        .Range(0, 2)
        .Select(async _ =>
        {
            await using var db = new AuthDbContext(options);
            return await Status(async () =>
            {
                await RegisterAsync(raceEmail, password);
            });
        })
);
Check(
    registrations.Order().SequenceEqual(new[] { 200, 409 }),
    "concurrent registration creates one user"
);
Caps.Auth.Application.DTOs.Responses.SessionResult racedSession;
await using (var db = new AuthDbContext(options))
    racedSession = await LoginAsync(raceEmail, password);
var rotations = await Task.WhenAll(
    Enumerable
        .Range(0, 2)
        .Select(async _ =>
        {
            await using var db = new AuthDbContext(options);
            return await Status(async () =>
            {
                await RefreshAsync(racedSession.RefreshToken);
            });
        })
);
Check(
    rotations.Order().SequenceEqual(new[] { 200, 401 }),
    "concurrent refresh accepts old token once"
);
await using (var db = new AuthDbContext(options))
{
    Check(
        !await db.RefreshTokens.AnyAsync(x =>
            x.UserId.ToString() == racedSession.Response.User.UserId && x.RevokedAt == null
        ),
        "replay revokes remaining refresh sessions"
    );
}
var raceVerify = await EmailToken(raceEmail, "VERIFY_EMAIL");
var verifications = await Task.WhenAll(
    Enumerable
        .Range(0, 2)
        .Select(async _ =>
        {
            await using var db = new AuthDbContext(options);
            return await Status(() => VerifyAsync(raceVerify));
        })
);
Check(
    verifications.Order().SequenceEqual(new[] { 200, 401 }),
    "concurrent verification consumes token once"
);
var expiryEmail = "expiry-" + Guid.NewGuid().ToString("N") + "@caps.test";
Caps.Auth.Application.DTOs.Responses.SessionResult expiring;
await using (var db = new AuthDbContext(options))
    expiring = await RegisterAsync(expiryEmail, password);
var expiryToken = await EmailToken(expiryEmail, "VERIFY_EMAIL");
await using (var db = new AuthDbContext(options))
{
    var id = Guid.Parse(expiring.Response.User.UserId);
    await db
        .VerificationTokens.Where(x => x.UserId == id)
        .ExecuteUpdateAsync(x =>
            x.SetProperty(v => v.ExpiresAt, DateTimeOffset.UtcNow.AddMinutes(-1))
        );
    await db
        .RefreshTokens.Where(x => x.UserId == id)
        .ExecuteUpdateAsync(x =>
            x.SetProperty(v => v.ExpiresAt, DateTimeOffset.UtcNow.AddMinutes(-1))
        );
    Check(await Status(() => VerifyAsync(expiryToken)) == 401, "expired verification rejected");
    Check(
        await Status(async () =>
        {
            await RefreshAsync(expiring.RefreshToken);
        }) == 401,
        "expired refresh rejected"
    );
}
await using (var db = new AuthDbContext(options))
    Check(await Status(() => VerifyAsync(reset)) == 401, "reset token cannot verify email");
for (var i = 0; i < 5; i++)
{
    await using var db = new AuthDbContext(options);
    await Status(async () =>
    {
        await LoginAsync(raceEmail, "Wrong-password-123!");
    });
}
await using (var db = new AuthDbContext(options))
{
    Check(
        await Status(async () =>
        {
            await LoginAsync(raceEmail, password);
        }) == 401,
        "lockout blocks correct password after repeated failure"
    );
}

// Resend invalidates older links; checked through the service to avoid the HTTP quota.
var resendEmail = "resend-" + Guid.NewGuid().ToString("N") + "@caps.test";
Caps.Auth.Application.DTOs.Responses.SessionResult pending;
await using (var db = new AuthDbContext(options))
    pending = await RegisterAsync(resendEmail, password);
var oldVerify = await EmailToken(resendEmail, "VERIFY_EMAIL");
await using (var db = new AuthDbContext(options))
{
    Check(
        await Status(() => ResendAsync(Guid.Parse(pending.Response.User.UserId))) == 429,
        "resend cooldown"
    );
}
await using (var db = new AuthDbContext(options))
{
    await db
        .VerificationTokens.Where(x => x.UserId.ToString() == pending.Response.User.UserId)
        .ExecuteUpdateAsync(x =>
            x.SetProperty(v => v.CreatedAt, DateTimeOffset.UtcNow.AddMinutes(-2))
        );
}
Bearer(c, pending.Response.AccessToken);
Check(
    (await Post(c, "/api/v1/auth/resend-verification", new { })).Response.IsSuccessStatusCode,
    "resend endpoint"
);
await using (var db = new AuthDbContext(options))
    Check(await Status(() => VerifyAsync(oldVerify)) == 401, "resend invalidates previous link");

// In-memory broker and fake loopback SMTP: no email leaves the machine.
var expectedCode = await EmailCode(resendEmail);
await using var smtp = new LocalSmtpSink();
var services = new ServiceCollection();
services.AddLogging();
services.AddDbContext<AuthDbContext>(x => x.UseNpgsql(connection));
services.AddSingleton<IDataProtectionProvider>(provider);
var smtpConfig = new ConfigurationBuilder()
    .AddInMemoryCollection(
        new Dictionary<string, string?>
        {
            ["Smtp:Host"] = "127.0.0.1",
            ["Smtp:Port"] = smtp.Port.ToString(),
            ["Smtp:EnableSsl"] = "false",
            ["Smtp:From"] = "test@caps.test",
        }
    )
    .Build();
services.AddSingleton<IConfiguration>(smtpConfig);
services.AddNotificationEmail(smtpConfig);
services.AddMassTransit(x =>
{
    x.AddConsumer<Caps.Notification.Features.AuthEmails.AuthEmailConsumer>();
    x.UsingInMemory((ctx, cfg) => cfg.ConfigureEndpoints(ctx));
});
services.AddSingleton<AuthEmailPublisher>();
await using var sp = services.BuildServiceProvider();
var bus = sp.GetRequiredService<IBusControl>();
await bus.StartAsync();
var publisher = sp.GetRequiredService<AuthEmailPublisher>();
await publisher.StartAsync(default);
try
{
    // Emails are multipart (plain text, HTML, embedded logo): decode each text part with its own encoding.
    static string DecodePart(string part)
    {
        var split = part.IndexOf("\n\n", StringComparison.Ordinal);
        if (split < 0)
            return part;
        var headers = part[..split];
        var content = part[(split + 2)..];
        if (
            headers.Contains(
                "Content-Transfer-Encoding: base64",
                StringComparison.OrdinalIgnoreCase
            )
        )
        {
            return headers.Contains("Content-Type: text", StringComparison.OrdinalIgnoreCase)
                ? System.Text.Encoding.UTF8.GetString(
                    Convert.FromBase64String(string.Concat(content.Split('\n')).Trim())
                )
                : "";
        }
        if (headers.Contains("quoted-printable", StringComparison.OrdinalIgnoreCase))
        {
            return System.Text.RegularExpressions.Regex.Replace(
                content.Replace("=\n", ""),
                "=([0-9A-Fa-f]{2})",
                x => ((char)Convert.ToInt32(x.Groups[1].Value, 16)).ToString()
            );
        }
        return content;
    }
    // Several verification and reset emails may arrive out of order. Match the latest resend.
    using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(20));
    string mailContent;
    do
    {
        var body = await smtp.Messages.Reader.ReadAsync(deadline.Token);
        mailContent = string.Join(
            "\n",
            System
                .Text.RegularExpressions.Regex.Split(body.Replace("\r\n", "\n"), "\n--[^\n]+\n")
                .Select(DecodePart)
        );
    } while (!mailContent.Contains(resendEmail) || !mailContent.Contains(expectedCode));
    Check(
        expectedCode.Length == 6
            && expectedCode.All(char.IsAsciiDigit)
            && mailContent.Contains("Shared Hub")
            && !mailContent.Contains("token=", StringComparison.OrdinalIgnoreCase),
        "encrypted outbox to broker consumer to SMTP delivers the verification code without a token link"
    );
    for (var i = 0; i < 30; i++)
    {
        await using var db = new AuthDbContext(options);
        if (await db.EmailOutbox.AnyAsync(x => x.SentAt != null && x.ProtectedPayload == ""))
            break;
        await Task.Delay(100);
    }
    await using var dbCheck = new AuthDbContext(options);
    Check(
        await dbCheck.EmailOutbox.AnyAsync(x => x.SentAt != null && x.ProtectedPayload == ""),
        "published outbox payload cleared"
    );
}
finally
{
    await publisher.StopAsync(default);
    await bus.StopAsync();
}
Console.WriteLine($"{passed} HTTP/database/email assertions passed.");

sealed class LocalSmtpSink : IAsyncDisposable
{
    private readonly System.Net.Sockets.TcpListener listener = new(
        System.Net.IPAddress.Loopback,
        0
    );
    private readonly CancellationTokenSource stop = new();
    private readonly Task running;
    public int Port => ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
    public System.Threading.Channels.Channel<string> Messages { get; } =
        System.Threading.Channels.Channel.CreateUnbounded<string>();

    public LocalSmtpSink()
    {
        listener.Start();
        running = Run();
    }

    private async Task Run()
    {
        try
        {
            while (!stop.IsCancellationRequested)
            {
                using var client = await listener.AcceptTcpClientAsync(stop.Token);
                await using var stream = client.GetStream();
                using var reader = new StreamReader(stream);
                await using var writer = new StreamWriter(stream)
                {
                    AutoFlush = true,
                    NewLine = "\r\n",
                };
                await writer.WriteLineAsync("220 localhost test SMTP");
                var body = new System.Text.StringBuilder();
                var data = false;
                while (await reader.ReadLineAsync(stop.Token) is { } line)
                {
                    if (data)
                    {
                        if (line == ".")
                        {
                            data = false;
                            Messages.Writer.TryWrite(body.ToString());
                            body.Clear();
                            await writer.WriteLineAsync("250 accepted");
                        }
                        else
                        {
                            body.AppendLine(line);
                        }
                    }
                    else if (line.StartsWith("EHLO"))
                    {
                        await writer.WriteLineAsync("250 localhost");
                    }
                    else if (line == "DATA")
                    {
                        data = true;
                        await writer.WriteLineAsync("354 send data");
                    }
                    else if (line == "QUIT")
                    {
                        await writer.WriteLineAsync("221 bye");
                        break;
                    }
                    else
                    {
                        await writer.WriteLineAsync("250 ok");
                    }
                }
            }
        }
        catch (OperationCanceledException) { }
    }

    public async ValueTask DisposeAsync()
    {
        stop.Cancel();
        listener.Stop();
        try
        {
            await running;
        }
        catch (ObjectDisposedException) { }
        stop.Dispose();
    }
}

/// <summary>DNS checks are covered over HTTP; in-process runs only need sign-up to proceed.</summary>
sealed class AllowAllEmails : Caps.Auth.Application.Abstractions.IEmailDomainPolicy
{
    public Task EnsureDeliverableAsync(string email, CancellationToken ct) => Task.CompletedTask;
}
