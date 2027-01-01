namespace Caps.Auth.Domain.Users;

/// <summary>Account statuses, also sent in the token's account_status claim.</summary>
public static class UserStatus
{
    public const string PendingVerification = "PENDING_VERIFICATION";
    public const string Active = "ACTIVE";
    public const string Closing = "CLOSING";
    public const string Closed = "CLOSED";

    /// <summary>Locked by a System Admin: the account cannot sign in until it is reinstated.</summary>
    public const string Suspended = "SUSPENDED";

    /// <summary>
    /// Only sent on AccountStatusChangedEvent while a lock is announced: the account stays ACTIVE and works, but
    /// takes no new work (TMĐT law art. 17.2(g) notice).
    /// </summary>
    public const string LockScheduled = "LOCK_SCHEDULED";
}

/// <summary>Role codes the code depends on.</summary>
public static class RoleCodes
{
    /// <summary>Role every account gets at sign-up.</summary>
    public const string User = "USER";
    public const string Expert = "EXPERT";
    public const string AuthorReviewer = "AUTHOR_REVIEWER";
    public const string KnowledgeAdmin = "KNOWLEDGE_ADMIN";
    public const string SystemAdmin = "SYSTEM_ADMIN";
}
