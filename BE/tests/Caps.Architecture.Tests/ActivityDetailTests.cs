using Caps.Notification.Features.AuditLogs;

namespace Caps.Architecture.Tests;

public sealed class ActivityDetailTests
{
    [Theory]
    [InlineData("AUTHENTICATION_LOG_HELD", "SUCCESS")]
    [InlineData("AUTHENTICATION_LOG_HOLD_RELEASED", "SUCCESS")]
    [InlineData("AUTHENTICATION_LOG_INVESTIGATED", "NOT_FOUND")]
    public void Authentication_activity_exposes_only_the_result(string action, string expected)
    {
        var result = ActivityDetail.AuthenticationResult(
            action,
            """{"reason":"PRIVATE","ipAddress":"::1","holdId":"PRIVATE","result":"NOT_FOUND","caseId":"PRIVATE"}"""
        );
        Assert.Equal($$"""{"result":"{{expected}}"}""", result?.GetRawText());
        Assert.Null(ActivityDetail.AuthenticationResult("AUTHENTICATION_LOG_INVESTIGATED", """{"result":"PRIVATE"}"""));
    }

    [Fact]
    public void Access_view_returns_only_disclosure_metadata()
    {
        var data = ActivityDetail.AccessFields(
            """{"stage":"OPEN","fileId":"f","note":"PRIVATE_MARKER","ipAddress":"192.0.2.1","outcome":{"secret":"x"}}"""
        );
        Assert.Equal("""{"stage":"OPEN","fileId":"f"}""", data?.GetRawText());
        Assert.Null(ActivityDetail.AccessFields("""{"reason":"PRIVATE_MARKER"}"""));
    }

    [Fact]
    public void The_activity_list_keeps_codes_and_versions_but_never_what_a_person_wrote()
    {
        var safe = ActivityDetail.Safe(
            """{"toStatus":"COMPLETED","version":2,"reason":"client phone 0901","note":"x","nested":{"a":1},"gate":null}"""
        );

        Assert.Equal("""{"toStatus":"COMPLETED","version":2,"gate":null}""", safe?.GetRawText());
        Assert.Null(ActivityDetail.Safe("""{"reason":"only text"}"""));
        Assert.Null(ActivityDetail.Safe("[1,2]"));
        Assert.Null(ActivityDetail.Safe(null));
    }
}
