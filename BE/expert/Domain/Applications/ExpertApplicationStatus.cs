namespace Caps.Expert.Domain.Applications;

/// <summary>Same names as APPLICATION_STATUS in the FE (admin review screen).</summary>
public static class ExpertApplicationStatus
{
    public const string Draft = "DRAFT";
    public const string Submitted = "SUBMITTED";
    public const string AiScreening = "AI_SCREENING";
    public const string NeedMoreInformation = "NEED_MORE_INFORMATION";

    /// <summary>Gate 1 PASS: the expert may now apply for each service (Gate 2 is per Expert-Service).</summary>
    public const string Eligible = "ELIGIBLE";
    public const string NotEligible = "NOT_ELIGIBLE";
    public const string CapabilityReview = "CAPABILITY_REVIEW";
    public const string Approved = "APPROVED";
    public const string Rejected = "REJECTED";

    /// <summary>Closed application: applying again requires a new Application (BR-E23).</summary>
    public static bool IsClosed(string status) =>
        status is Eligible or NotEligible or Rejected or Approved;

    /// <summary>
    /// While Gate 1 is under way the applicant cannot book other experts, so nobody hands a client's case to
    /// another expert. After Gate 1 the qualifications decide (ExpertServiceQualification.KeepsFromBooking).
    /// </summary>
    public static bool KeepsFromBooking(string status) =>
        status is Submitted or AiScreening or NeedMoreInformation;
}
