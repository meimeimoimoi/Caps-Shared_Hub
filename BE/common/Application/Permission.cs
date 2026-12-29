namespace Caps.Common.Application;

/// <summary>
/// Permissions carried in access tokens, shared by every service. The claim value is the member name,
/// so never rename a member; add new ones as features ship. Auth's PermissionMatrix decides who holds each.
/// </summary>
public enum Permission
{
    //USER
    ProfileRead,
    ProfileWrite,
    BusinessRead,
    BusinessWrite,

    //EXPERT
    ServiceManage,
    CaseWork,

    //AUTHOR_REVIEWER
    ExpertReview,

    //KNOWLEDGE_ADMIN
    KnowledgeManage,

    //SYSTEM_ADMIN
    UserManage,
    PayoutManage,

    /// <summary>Final approval of Gate 2 results and suspending or reinstating an approved service.</summary>
    ExpertApprove,

    /// <summary>Setting the platform fee of each service.</summary>
    PricingManage,

    /// <summary>Deciding or extending a client's dispute about a review delivery.</summary>
    DisputeResolve,

    /// <summary>Eligibility to investigate access to sensitive records when explicitly assigned.</summary>
    SensitiveAuditRead,

    /// <summary>Deciding submitted template versions.</summary>
    TemplateApprove,

    /// <summary>Eligibility to approve a data retention policy change when listed as an approver (FIX-06.17).</summary>
    PrivacyPolicyApprove,

    /// <summary>Eligibility to approve an account closure exception when listed as an approver (FIX-06.12).</summary>
    AccountClosureApprove,

    /// <summary>Reading the authentication log with masked addresses and no source ports (FIX-06 item 08).</summary>
    AuthenticationLogRead,

    /// <summary>Full addresses, source ports and holds of the authentication log, for designated investigators only.</summary>
    AuthenticationLogInvestigate,

    /// <summary>Reading the cross-service activity audit trail (FIX-07).</summary>
    AuditLogRead,
}
