using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Caps.Auth.Api;
using Caps.Auth.Api.Middleware;
using Caps.Auth.Application;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Application.Features.AuthenticationLogs;
using Caps.Auth.Application.Features.EmailVerification;
using Caps.Auth.Application.Features.Sessions;
using Caps.Auth.Infrastructure;
using Caps.Auth.Infrastructure.Email;
using Caps.Auth.Infrastructure.Messaging;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Auth.Infrastructure.Persistence.Repositories;
using Caps.Auth.Infrastructure.Security;
using Caps.Common.Application;
using Caps.Common.Persistence;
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
    string fileName = "evidence.pdf",
    string? replaceCvId = null
)
{
    var file = new ByteArrayContent(bytes);
    file.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
    var form = new MultipartFormDataContent
    {
        { new StringContent(code), "code" },
        { file, "file", fileName },
    };
    if (replaceCvId != null)
        form.Add(new StringContent(replaceCvId), "replaceCvId");
    return client.PostAsync(expertBase + "/evidence", form);
}
Task<HttpResponseMessage> UploadIdentity(HttpClient client, string kind, byte[] bytes)
{
    var file = new ByteArrayContent(bytes);
    file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
    var form = new MultipartFormDataContent { { file, "file", "passport-scan.png" } };
    return client.PostAsync($"{expertBase}/identity-documents/{kind}", form);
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

var fakeUpload = await ExpertCall(Upload(deviceA, "EV-02", "<svg onload=alert(1)>"u8.ToArray()));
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
var replacementBytes = "%PDF-1.5\n%%EOF\n"u8.ToArray();
var secondCv = await ExpertCall(Upload(deviceA, "CV", replacementBytes));
Check(
    secondCv.Status == HttpStatusCode.Conflict && Code(secondCv.Json) == "CV_LIMIT",
    "a second CV needs an explicit replacement"
);
var badCv = await ExpertCall(Upload(deviceA, "CV", "invalid"u8.ToArray(), replaceCvId: cvId));
Check(
    badCv.Status == HttpStatusCode.BadRequest
        && (await deviceA.GetByteArrayAsync($"{expertBase}/evidence/{cvId}/file")).SequenceEqual(
            pdf
        ),
    "a failed replacement preserves the previous CV"
);
var parallelCvUploads = await Task.WhenAll(
    ExpertCall(Upload(deviceA, "CV", replacementBytes, replaceCvId: cvId)),
    ExpertCall(Upload(deviceA, "CV", "%PDF-1.6\n%%EOF\n"u8.ToArray(), replaceCvId: cvId))
);
Check(
    parallelCvUploads.Count(x => x.Status == HttpStatusCode.OK) == 1
        && parallelCvUploads.Count(x =>
            x.Status == HttpStatusCode.Conflict && Code(x.Json) == "CV_CHANGED"
        ) == 1,
    "only one concurrent replacement can win"
);
var currentCv = parallelCvUploads
    .Single(x => x.Status == HttpStatusCode.OK)
    .Json.GetProperty("data")
    .GetProperty("evidence");
Check(
    currentCv.GetArrayLength() == 1
        && (await deviceA.GetAsync($"{expertBase}/evidence/{cvId}/file")).StatusCode
            == HttpStatusCode.NotFound,
    "only the replacement CV remains available"
);
var restored = await ExpertCall(
    Upload(deviceA, "CV", pdf, replaceCvId: currentCv[0].GetProperty("id").GetString())
);
cvId = restored.Json.GetProperty("data").GetProperty("evidence")[0].GetProperty("id").GetString();

// Submitting also needs the legal eligibility (EV-01) and tax qualification (EV-02) evidence
var plainEv01 = await ExpertCall(Upload(deviceA, "EV-01", "%PDF-1.4 ev01"u8.ToArray()));
Check(
    plainEv01.Status == HttpStatusCode.BadRequest && Code(plainEv01.Json) == "IDENTITY_STORE_ONLY",
    "EV-01 papers are not accepted as ordinary evidence"
);
foreach (
    var retiredRoute in new[]
    {
        expertBase + "/evidence/link",
        $"/api/v1/experts/me/qualifications/{Guid.NewGuid()}/evidence/link",
    }
)
{
    using var retired = await deviceA.PostAsJsonAsync(
        retiredRoute,
        new { code = "EV-02", sourceUrl = "https://example.com/certificate.pdf" }
    );
    Check(
        retired.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed,
        "retired evidence link endpoint is unavailable: " + retiredRoute
    );
}
var passportPng = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 7, 7, 7 };
foreach (
    var (slug, code) in new[]
    {
        ("id-card-front", "IDENTITY_FRONT"),
        ("id-card-back", "IDENTITY_BACK"),
    }
)
{
    var upload = await ExpertCall(UploadIdentity(deviceA, slug, passportPng));
    var route = $"{expertBase}/identity-documents/{slug}";
    Check(
        upload.Status == HttpStatusCode.OK
            && upload
                .Json.GetProperty("data")
                .GetProperty("identity")[0]
                .GetProperty("kind")
                .GetString() == code
            && (await deviceA.GetAsync(route)).IsSuccessStatusCode
            && (await deviceA.DeleteAsync(route)).IsSuccessStatusCode,
        $"EV-01 {slug} supports upload, preview and deletion with the original business code"
    );
}
var residence = await ExpertCall(UploadIdentity(deviceA, "residence", passportPng));
Check(
    residence.Status == HttpStatusCode.BadRequest
        && Code(residence.Json) == "RESIDENCE_NOT_REQUESTED",
    "a residence paper is taken only when the reviewer asks for EV-01"
);
var passport = await ExpertCall(UploadIdentity(deviceA, "passport", passportPng));
var identityRows = passport.Json.GetProperty("data").GetProperty("identity");
Check(
    passport.Status == HttpStatusCode.OK
        && identityRows.GetArrayLength() == 1
        && identityRows[0].GetProperty("kind").GetString() == "PASSPORT"
        && !passport
            .Json.GetProperty("data")
            .GetProperty("evidence")
            .ToString()
            .Contains("PASSPORT")
        && !passport.Json.ToString().Contains("passport-scan.png"),
    "the passport page goes to the identity store without its file name"
);
await using (var auditDb = new AuthDbContext(options))
{
    var uploads = await auditDb
        .Database.SqlQueryRaw<string>(
            """
            SELECT payload AS "Value" FROM expert.notification_outbox
            WHERE message_type='AuditRecordedEvent'
            """
        )
        .ToListAsync();
    var events = uploads.Select(x => JsonSerializer.Deserialize<AuditRecordedEvent>(x)!).ToArray();
    Check(
        events.Any(x =>
            x.ActorUserId == userId
            && x.Action == "IDENTITY_UPLOADED"
            && x.Detail!.Contains(identityRows[0].GetProperty("id").GetString()!)
        )
            && events.Any(x => x.ActorUserId == userId && x.Action == "EVIDENCE_UPLOADED")
            && events.Any(x => x.ActorUserId == userId && x.Action == "EVIDENCE_UPLOAD_REFUSED")
            && uploads.All(x => !x.Contains("passport-scan.png") && !x.Contains("renamed-cv.pdf")),
        "Gate 1 audit identifies the uploader and retains rejections without filenames"
    );
}
var ownPassport = await deviceA.GetAsync($"{expertBase}/identity-documents/passport");
Check(
    ownPassport.IsSuccessStatusCode
        && (await ownPassport.Content.ReadAsByteArrayAsync()).SequenceEqual(passportPng),
    "the applicant can view their unsent identity image"
);
Check(
    (await applicant.GetAsync($"{expertBase}/identity-documents/passport")).StatusCode
        == HttpStatusCode.NotFound,
    "another user cannot open the identity image"
);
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
var lockedIdentity = await ExpertCall(
    deviceA.DeleteAsync($"{expertBase}/identity-documents/passport")
);
Check(
    lockedIdentity.Status == HttpStatusCode.Conflict
        && Code(lockedIdentity.Json) == "APPLICATION_LOCKED"
        && (await deviceA.GetAsync($"{expertBase}/identity-documents/passport")).StatusCode
            == HttpStatusCode.NotFound,
    "a submitted identity image can be neither removed nor reopened by the applicant"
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

// With passkey verification off, a reviewer's identity image request fails closed instead of serving it.
var reviewIdentity = await ExpertCall(
    applicant.GetAsync(
        $"/api/v1/admin/experts/applications/{submitted.Json.GetProperty("data").GetProperty("id").GetString()}"
            + $"/identity/{identityRows[0].GetProperty("id").GetString()}"
    )
);
Check(
    reviewIdentity.Status == HttpStatusCode.ServiceUnavailable
        && Code(reviewIdentity.Json) == "SESSION_CHECK_UNAVAILABLE",
    "a reviewer cannot open identity images while passkey verification is off"
);
var holdPath =
    "/api/v1/admin/experts/identity-holds/"
    + submitted.Json.GetProperty("data").GetProperty("id").GetString();
var holdVersionPath = holdPath + "/" + identityRows[0].GetProperty("id").GetString();
Check(
    (await applicant.GetAsync(holdPath)).StatusCode == HttpStatusCode.Forbidden
        && (await deviceA.GetAsync(holdPath)).StatusCode == HttpStatusCode.Forbidden
        && (
            await applicant.PostAsJsonAsync(holdVersionPath, new { caseCode = "KN-001" })
        ).StatusCode == HttpStatusCode.Forbidden,
    "only System Admin can inspect or change EV-01 holds"
);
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
core.AddHttpContextAccessor();
core.AddScoped<Caps.Auth.Application.Abstractions.Security.IRequestOrigin, HttpRequestOrigin>();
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

// Authentication log (FIX-06 item 08): sign-ins through the gateway are logged, views are masked, erasure at 12 months
{
    using var logged = Client();
    // The earlier steps may have used up this minute's auth quota (30 per IP): wait it out instead of failing
    async Task<(HttpResponseMessage Response, JsonElement Json)> AuthPost(string path, object body)
    {
        for (var attempt = 0; ; attempt++)
        {
            var r = await logged.PostAsJsonAsync(path, body);
            if (r.StatusCode != HttpStatusCode.TooManyRequests || attempt == 15)
            {
                var text = await r.Content.ReadAsStringAsync();
                return (r, JsonDocument.Parse(text.Length == 0 ? "{}" : text).RootElement.Clone());
            }
            await Task.Delay(TimeSpan.FromSeconds(5));
        }
    }
    var logEmail = "authlog-" + Guid.NewGuid().ToString("N") + "@caps.test";
    var logReg = await AuthPost(
        "/api/v1/auth/register",
        new
        {
            email = logEmail,
            password,
            displayName = "Log User",
        }
    );
    var logUserId = Guid.Parse(
        logReg.Json.GetProperty("data").GetProperty("user").GetProperty("userId").GetString()!
    );
    var since = DateTimeOffset.UtcNow.AddSeconds(-5);
    var unknown = await AuthPost(
        "/api/v1/auth/login",
        new { email = "nobody-" + Guid.NewGuid().ToString("N") + "@caps.test", password }
    );
    var wrong = await AuthPost(
        "/api/v1/auth/login",
        new { email = logEmail, password = "Wrong-pass-123!" }
    );
    var logLogin = await AuthPost("/api/v1/auth/login", new { email = logEmail, password });
    Check(
        unknown.Response.StatusCode == HttpStatusCode.Unauthorized
            && wrong.Response.StatusCode == HttpStatusCode.Unauthorized
            && logLogin.Response.IsSuccessStatusCode,
        $"sign-ins for the log answer 401, 401, 200 (got {(int)unknown.Response.StatusCode}, {(int)wrong.Response.StatusCode}, {(int)logLogin.Response.StatusCode})"
    );
    await using (var db = new AuthDbContext(options))
    {
        var rows = await db
            .AuthenticationLogs.Where(x => x.OccurredAt >= since)
            .OrderBy(x => x.OccurredAt)
            .ToListAsync();
        Check(
            rows.Any(x =>
                x.UserId == null
                && x.EventType == "LOGIN_FAILED"
                && x.ReasonCode == "UNKNOWN_ACCOUNT"
                && x.IpAddress != null
            ),
            "a failed sign-in with no account is logged without a user and with the address"
        );
        var mine = rows.Where(x => x.UserId == logUserId).ToList();
        Check(
            mine.Any(x =>
                x.EventType == "LOGIN_FAILED"
                && x.Result == "FAILURE"
                && x.ReasonCode == "WRONG_PASSWORD"
            )
                && mine.Any(x =>
                    x.EventType == "LOGIN_SUCCEEDED"
                    && x.AuthMethod == "PASSWORD"
                    && x.SessionReference != null
                    && x.SourcePort == null
                    && x.CorrelationId != null
                ),
            "wrong and right passwords are logged against the account, the port stays empty until the gateway vouches"
        );
    }
    Bearer(logged, Access(logLogin.Json));
    var history = await logged.GetAsync("/api/v1/users/me/login-history");
    var historyRows = JsonDocument
        .Parse(await history.Content.ReadAsStringAsync())
        .RootElement.GetProperty("data")
        .EnumerateArray()
        .ToList();
    Check(
        history.IsSuccessStatusCode
            && historyRows.Count >= 2
            && historyRows.All(x =>
                x.GetProperty("ipAddress").GetString()!.EndsWith('*')
                && !x.TryGetProperty("sourcePort", out _)
                && !x.TryGetProperty("reasonCode", out _)
            ),
        "my sign-in history is masked and shows no port or internal reason"
    );
    Check(
        (await logged.GetAsync("/api/v1/admin/users/authentication-logs")).StatusCode
            == HttpStatusCode.Forbidden,
        "a customer cannot list the authentication log"
    );
    await using (var db = new AuthDbContext(options))
    {
        // Permissions reach only active accounts
        var adminRole = await db.Roles.SingleAsync(x => x.Code == "SYSTEM_ADMIN");
        (await db.Users.SingleAsync(x => x.Id == logUserId)).VerifyEmail(DateTimeOffset.UtcNow);
        db.UserRoles.Add(new() { UserId = logUserId, RoleId = adminRole.Id });
        await db.SaveChangesAsync();
    }
    logLogin = await AuthPost("/api/v1/auth/login", new { email = logEmail, password });
    Bearer(logged, Access(logLogin.Json));
    var receipts = await ExpertCall(logged.GetAsync(holdPath));
    // Both removed card images leave receipts alongside the submitted passport.
    var versions =
        receipts.Status == HttpStatusCode.OK
            ? receipts.Json.GetProperty("data").EnumerateArray().ToArray()
            : Array.Empty<JsonElement>();
    Check(
        receipts.Status == HttpStatusCode.OK
            && versions.Length == 3
            && versions.Any(v =>
                v.GetProperty("documentId").GetGuid() == identityRows[0].GetProperty("id").GetGuid()
                && v.GetProperty("kind").GetString() == "PASSPORT"
                && (
                    !v.TryGetProperty("erasedAt", out var erased)
                    || erased.ValueKind == JsonValueKind.Null
                )
            )
            && new[] { "IDENTITY_FRONT", "IDENTITY_BACK" }.All(kind =>
                versions.Any(v =>
                    v.GetProperty("kind").GetString() == kind
                    && v.GetProperty("erasedAt").TryGetDateTimeOffset(out _)
                )
            )
            && !receipts.Json.ToString().Contains("storageKey", StringComparison.OrdinalIgnoreCase)
            && !receipts.Json.ToString().Contains("fileName", StringComparison.OrdinalIgnoreCase),
        "EV-01 hold lookup exposes only metadata to System Admin"
    );
    foreach (var action in new[] { holdVersionPath, $"{holdVersionPath}/{Guid.NewGuid()}/release" })
    {
        var refused = await ExpertCall(logged.PostAsJsonAsync(action, new { caseCode = "KN-001" }));
        Check(
            refused.Status == HttpStatusCode.ServiceUnavailable
                && Code(refused.Json) == "SESSION_CHECK_UNAVAILABLE",
            "EV-01 hold changes fail closed without staff verification"
        );
    }
    var adminList = await logged.GetAsync(
        $"/api/v1/admin/users/authentication-logs?userId={logUserId}"
    );
    Check(
        adminList.IsSuccessStatusCode,
        $"the System Admin can open the authentication log (got {(int)adminList.StatusCode})"
    );
    var adminRows = JsonDocument
        .Parse(await adminList.Content.ReadAsStringAsync())
        .RootElement.GetProperty("data")
        .GetProperty("items")
        .EnumerateArray()
        .ToList();
    Check(
        adminList.IsSuccessStatusCode
            && adminRows.Count >= 3
            && adminRows.All(x =>
                x.GetProperty("ipAddress").GetString()!.EndsWith('*')
                && !x.TryGetProperty("sourcePort", out _)
                && !x.TryGetProperty("sessionReference", out _)
                && !x.TryGetProperty("correlationId", out _)
            ),
        "the System Admin list masks addresses and hides ports and session references"
    );
    var investigate = await Post(
        logged,
        "/api/v1/admin/users/authentication-logs/investigations",
        new
        {
            entryId = adminRows[0].GetProperty("id").GetGuid(),
            reason = "Checking a reported account takeover",
        }
    );
    Check(
        investigate.Response.StatusCode == HttpStatusCode.ServiceUnavailable
            && Code(investigate.Json) == "SESSION_CHECK_UNAVAILABLE",
        "full addresses cannot be opened while passkey verification is off"
    );

    // Erasure: due at exactly 12 months, kept while the account has an active hold
    var sweepAt = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds());
    var cutoff = Caps.Auth.Domain.Sessions.AuthenticationLog.ErasureCutoff(sweepAt);
    var free = Guid.NewGuid();
    var heldUser = Guid.NewGuid();
    Caps.Auth.Domain.Sessions.AuthenticationLog Old(Guid? user, DateTimeOffset when) =>
        Caps.Auth.Domain.Sessions.AuthenticationLog.Record(
            "LOGIN_SUCCEEDED",
            user,
            "PASSWORD",
            null,
            null,
            null,
            null,
            null,
            when
        );
    var before = Old(free, cutoff.AddSeconds(-1));
    var atCutoff = Old(free, cutoff);
    var after = Old(free, cutoff.AddSeconds(1));
    var heldOld = Old(heldUser, cutoff.AddDays(-30));
    var noAccount = Old(null, cutoff.AddSeconds(-1));
    var hold = Caps.Auth.Domain.Sessions.AuthenticationLogHold.Place(
        heldUser,
        "Open investigation INV-2026-12",
        logUserId,
        sweepAt
    );
    await using (var db = new AuthDbContext(options))
    {
        db.AuthenticationLogs.AddRange(before, atCutoff, after, heldOld, noAccount);
        db.AuthenticationLogHolds.Add(hold);
        await db.SaveChangesAsync();
        await AuthenticationLogRetentionJob.EraseDueAsync(db, sweepAt, default);
        var left = await db
            .AuthenticationLogs.Where(x =>
                new[] { before.Id, atCutoff.Id, after.Id, heldOld.Id, noAccount.Id }.Contains(x.Id)
            )
            .Select(x => x.Id)
            .ToListAsync();
        Check(
            left.Count == 2 && left.Contains(after.Id) && left.Contains(heldOld.Id),
            "entries before and at 12 months are erased, newer ones and held ones are kept"
        );
        var tracked = await db.AuthenticationLogHolds.SingleAsync(x => x.Id == hold.Id);
        tracked.Release(logUserId, sweepAt);
        await db.SaveChangesAsync();
        await AuthenticationLogRetentionJob.EraseDueAsync(db, sweepAt, default);
        Check(
            !await db.AuthenticationLogs.AnyAsync(x => x.Id == heldOld.Id)
                && await db.AuthenticationLogs.AnyAsync(x => x.Id == after.Id),
            "once the hold is released the next pass erases the held entries"
        );
    }

    await using (var db = new AuthDbContext(options))
    {
        var repo = new AuthenticationLogRepository(db);
        var auditWriter = new AuditTrailWriter(db, TimeProvider.System);
        var uow = new EfUnitOfWork<AuthDbContext>(db);
        var settings = new AuthOptions { AuthenticationLogInvestigators = [logUserId] };
        var inspect = new InvestigateAuthenticationLogsHandler(repo, auditWriter, uow, settings);
        var selectedId = adminRows[0].GetProperty("id").GetGuid();
        const string reason = "Synthetic investigation INV-001";
        var denied = false;
        try
        {
            await inspect.HandleAsync(new(Guid.NewGuid(), selectedId, reason), default);
        }
        catch (Caps.Common.Domain.AppException)
        {
            denied = true;
        }
        Check(denied, "investigation requires individual designation");
        var place = new PlaceAuthenticationLogHoldHandler(
            repo,
            auditWriter,
            uow,
            settings,
            TimeProvider.System
        );
        var placed = await place.HandleAsync(new(logUserId, logUserId, reason), default);
        var selected = await inspect.HandleAsync(new(logUserId, selectedId, reason), default);
        Check(
            selected.EntryId == selectedId
                && selected.IpAddress != null
                && selected.Holds.Any(h => h.Id == placed.Id)
                && await db.AccountEventOutbox.AnyAsync(x =>
                    x.Payload.Contains("AUTHENTICATION_LOG_INVESTIGATED")
                    && x.Payload.Contains(selectedId.ToString())
                    && !x.Payload.Contains("127.0.0.1")
                ),
            "one event investigation records the scope without its address and shows the account hold"
        );
        var release = new ReleaseAuthenticationLogHoldHandler(
            repo,
            auditWriter,
            uow,
            settings,
            TimeProvider.System
        );
        await release.HandleAsync(new(logUserId, placed.Id), default);
        Check(
            (await repo.ListActiveHoldsAsync(logUserId, default)).Count == 0,
            "an investigator can release the account hold"
        );
        var subject = Guid.NewGuid();
        var sincePersonal = sweepAt.AddDays(-30);
        db.AuthenticationLogs.AddRange(
            Old(subject, sincePersonal),
            Old(subject, sincePersonal.AddSeconds(-1)),
            Old(Guid.NewGuid(), sincePersonal),
            Caps.Auth.Domain.Sessions.AuthenticationLog.Record(
                "LOGOUT",
                subject,
                null,
                null,
                null,
                null,
                null,
                null,
                sweepAt
            )
        );
        await db.SaveChangesAsync();
        var personal = await repo.ListForUserAsync(subject, sincePersonal, 100, default);
        Check(
            personal.Count == 1
                && personal[0].OccurredAt == sincePersonal
                && personal[0].UserId == subject,
            "personal history starts at 30 days and excludes other users and sign-outs"
        );
    }

    // Source port (FIX-06 4B): this client stands in for Caddy (loopback is a trusted proxy of the gateway), so
    // its X-Forwarded-For / X-Client-Port pair must reach the log; a pair that cannot be verified keeps no port
    using var edge = Client();
    async Task<HttpResponseMessage> ViaEdge(
        string path,
        string? forwardedFor,
        string[] ports,
        string? access = null,
        string? cookie = null
    )
    {
        for (var attempt = 0; ; attempt++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, path)
            {
                Content = JsonContent.Create(new { email = logEmail, password }),
            };
            if (forwardedFor != null)
                request.Headers.Add("X-Forwarded-For", forwardedFor);
            if (ports.Length > 0)
                request.Headers.TryAddWithoutValidation("X-Client-Port", ports);
            if (access != null)
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
            if (cookie != null)
                request.Headers.Add("Cookie", cookie);
            var r = await edge.SendAsync(request);
            if (r.StatusCode != HttpStatusCode.TooManyRequests || attempt == 15)
                return r;
            await Task.Delay(TimeSpan.FromSeconds(5));
        }
    }
    var since4B = DateTimeOffset.UtcNow.AddSeconds(-1);
    var portLogin = await ViaEdge("/api/v1/auth/login", "203.0.113.10", ["51234"]);
    var portJson = JsonDocument.Parse(await portLogin.Content.ReadAsStringAsync()).RootElement;
    var portSteps = new[]
    {
        portLogin,
        await ViaEdge("/api/v1/auth/login", "203.0.113.10", ["51235"]),
        await ViaEdge("/api/v1/auth/login", "2001:db8::10", ["40000"]),
        await ViaEdge("/api/v1/auth/login", "203.0.113.11", ["70000"]),
        await ViaEdge("/api/v1/auth/login", "203.0.113.12", ["12a"]),
        await ViaEdge("/api/v1/auth/login", "203.0.113.13", ["51236", "51237"]),
        await ViaEdge("/api/v1/auth/login", null, ["51238"]),
        await ViaEdge("/api/v1/auth/login", "192.0.2.1, 192.0.2.2", ["51240"]),
        // Signing out from another network: the sign-out keeps its own pair, not the sign-in's
        await ViaEdge(
            "/api/v1/auth/logout",
            "198.51.100.20",
            ["52000"],
            Access(portJson),
            Refresh(portLogin)
        ),
    };
    Check(
        portSteps.All(x => x.IsSuccessStatusCode),
        $"sign-ins and the sign-out through the stand-in proxy succeed (got {string.Join(", ", portSteps.Select(x => (int)x.StatusCode))})"
    );
    await using (var db = new AuthDbContext(options))
    {
        var pairs = (
            await db
                .AuthenticationLogs.Where(x => x.UserId == logUserId && x.OccurredAt >= since4B)
                .ToListAsync()
        ).ConvertAll(x => (x.EventType, Ip: x.IpAddress?.ToString(), x.SourcePort));
        bool Has(string eventType, string? ip, int? port) => pairs.Contains((eventType, ip, port));
        Check(
            Has("LOGIN_SUCCEEDED", "203.0.113.10", 51234)
                && Has("LOGIN_SUCCEEDED", "203.0.113.10", 51235),
            "two connections from one address keep their own source ports"
        );
        Check(
            Has("LOGIN_SUCCEEDED", "2001:db8::10", 40000),
            "an IPv6 address and its port are stored as the entry point saw them"
        );
        Check(
            Has("LOGIN_SUCCEEDED", "203.0.113.11", null)
                && Has("LOGIN_SUCCEEDED", "203.0.113.12", null)
                && Has("LOGIN_SUCCEEDED", "203.0.113.13", null),
            "an out-of-range, non-numeric or repeated port is dropped and the address kept"
        );
        Check(
            Has("LOGIN_SUCCEEDED", "127.0.0.1", null)
                && !pairs.Any(x => x.SourcePort is 51238 or 51240),
            "a port sent without the client address it belongs to is dropped"
        );
        Check(
            Has("LOGOUT", "198.51.100.20", 52000),
            "a sign-out records its own address and port, not the sign-in's"
        );
    }
    // Calling auth directly, bypassing the gateway: only a trusted gateway may hand auth a port
    var forwarding = Microsoft.Extensions.Options.Options.Create(
        new Microsoft.AspNetCore.Builder.ForwardedHeadersOptions()
    );
    if (Environment.GetEnvironmentVariable("FIX06_CADDY_URL") is { } caddyUrl)
    {
        var local = new Uri(caddyUrl);
        if (!local.IsLoopback || local.Scheme != "http")
            throw new InvalidOperationException("Local fixture only.");
        using var throughCaddy = new HttpClient(
            new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }
        )
        {
            BaseAddress = local,
        };
        throughCaddy.DefaultRequestHeaders.Add("X-Caps-Client", "spa");
        throughCaddy.DefaultRequestHeaders.Add("Origin", "http://localhost:5173");
        throughCaddy.DefaultRequestHeaders.Add("X-Client-Port", "17");
        throughCaddy.DefaultRequestHeaders.Add("X-Forwarded-For", "203.0.113.99");
        throughCaddy.DefaultRequestHeaders.ConnectionClose = true;
        foreach (var operation in new[] { "login", "logout" })
        {
            var started = DateTimeOffset.UtcNow.AddMilliseconds(-5);
            var response = await throughCaddy.PostAsJsonAsync(
                "/api/v1/auth/" + operation,
                new { email = logEmail, password }
            );
            response.EnsureSuccessStatusCode();
            var ip = IPAddress.Parse(response.Headers.GetValues("X-Fixture-Ip").Single());
            var observedPort = int.Parse(
                response.Headers.GetValues("X-Fixture-Port").Single(),
                System.Globalization.CultureInfo.InvariantCulture
            );
            var expectedEvent = operation == "login" ? "LOGIN_SUCCEEDED" : "LOGOUT";
            await using var db = new AuthDbContext(options);
            var recorded = await db.AuthenticationLogs.SingleAsync(x =>
                x.UserId == logUserId && x.EventType == expectedEvent && x.OccurredAt >= started
            );
            Check(
                ip.ToString() != "203.0.113.99"
                    && observedPort != 17
                    && recorded.IpAddress?.Equals(ip) == true
                    && recorded.SourcePort == observedPort,
                "real Caddy overwrites client headers and Auth records the observed pair on "
                    + operation
            );
            if (operation == "login")
            {
                Bearer(
                    throughCaddy,
                    Access(
                        JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement
                    )
                );
                throughCaddy.DefaultRequestHeaders.Add("Cookie", Refresh(response));
            }
        }
    }
    var portGuard = new ClientPortTrustMiddleware(_ => Task.CompletedTask, forwarding);
    var outsider = new Microsoft.AspNetCore.Http.DefaultHttpContext();
    outsider.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.9");
    outsider.Request.Headers[ClientPortTrustMiddleware.Header] = "51239";
    var fromGateway = new Microsoft.AspNetCore.Http.DefaultHttpContext();
    fromGateway.Connection.RemoteIpAddress = IPAddress.Loopback;
    fromGateway.Request.Headers[ClientPortTrustMiddleware.Header] = "51239";
    fromGateway.Request.Headers["X-Forwarded-For"] = "192.0.2.9";
    await portGuard.InvokeAsync(outsider);
    await portGuard.InvokeAsync(fromGateway);
    Check(
        !outsider.Request.Headers.ContainsKey(ClientPortTrustMiddleware.Header)
            && fromGateway.Request.Headers[ClientPortTrustMiddleware.Header] == "51239",
        "auth drops a source port that does not come from a trusted gateway"
    );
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
