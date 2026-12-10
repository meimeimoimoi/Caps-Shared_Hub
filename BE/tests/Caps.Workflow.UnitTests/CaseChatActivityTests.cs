using Caps.Workflow.Application.Common;

namespace Caps.Workflow.UnitTests;

public sealed class CaseChatActivityTests
{
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 8, 0, 0, 0, TimeSpan.Zero);

        public override DateTimeOffset GetUtcNow() => Now;
    }

    [Fact]
    public void Multiple_tabs_keep_presence_until_the_last_connection_leaves()
    {
        var activity = new CaseChatActivity(new Clock());
        var caseId = Guid.NewGuid();
        var user = Guid.NewGuid();
        var peer = Guid.NewGuid();
        activity.Join("first", caseId, user, peer);
        activity.Join("second", caseId, user, peer);
        activity.Leave("first");
        Assert.True(activity.Read(caseId, user).Online);
        activity.Leave("second");
        Assert.False(activity.Read(caseId, user).Online);
    }

    [Fact]
    public void Typing_expires_and_is_isolated_to_the_case_and_participant()
    {
        var clock = new Clock();
        var activity = new CaseChatActivity(clock);
        var caseId = Guid.NewGuid();
        var user = Guid.NewGuid();
        var peer = Guid.NewGuid();
        activity.Join("tab", caseId, user, peer);
        activity.SetTyping("tab", true);
        Assert.NotNull(activity.Read(caseId, user).TypingUntil);
        Assert.Null(activity.Read(caseId, peer).TypingUntil);
        Assert.False(activity.Read(Guid.NewGuid(), user).Online);
        clock.Now += CaseChatActivity.TypingLifetime;
        Assert.Null(activity.Read(caseId, user).TypingUntil);
        Assert.True(activity.Read(caseId, user).Online);
    }

    [Fact]
    public void One_tab_stopping_does_not_clear_another_tabs_typing()
    {
        var activity = new CaseChatActivity(new Clock());
        var caseId = Guid.NewGuid();
        var user = Guid.NewGuid();
        var peer = Guid.NewGuid();
        activity.Join("first", caseId, user, peer);
        activity.Join("second", caseId, user, peer);
        activity.SetTyping("first", true);
        activity.SetTyping("second", true);
        activity.SetTyping("first", false);
        Assert.NotNull(activity.Read(caseId, user).TypingUntil);
        activity.Leave("second");
        Assert.Null(activity.Read(caseId, user).TypingUntil);
    }
}
