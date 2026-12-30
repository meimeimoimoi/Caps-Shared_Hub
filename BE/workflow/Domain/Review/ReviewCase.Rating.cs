namespace Caps.Workflow.Domain.Review;

// The client's rating of the expert once the case is over
public sealed partial class ReviewCase
{
    public const int MaxStars = 5;

    /// <summary>1 to 5 stars, set once by the client; feeds the expert's marketplace rating.</summary>
    public short? Rating { get; private set; }
    public string? RatingComment { get; private set; }
    public DateTimeOffset? RatedAt { get; private set; }

    /// <summary>Days after the case ends in which the client may rate (2026-12-29).</summary>
    public const int RatingWindowDays = 30;

    /// <summary>
    /// The client rates the expert once, within RatingWindowDays of the end: a delivery the client accepted, an
    /// admin's dispute decision, no delivery at all, or an expert who accepted and then gave the case up (a buyer may
    /// rate a seller who failed them, TMĐT law art. 17.2(h)): the same cases as <see cref="Claimable"/>. A rating
    /// cannot be changed, so the expert's average never has to be recomputed.
    /// </summary>
    public void Rate(Guid requesterUserId, int stars, string? comment, DateTimeOffset now)
    {
        EnsureRequester(requesterUserId);
        if (
            !Claimable
            // UpdatedAt keeps the moment the case closed: a rating does not move it
            || now > (CompletedAt ?? UpdatedAt).AddDays(RatingWindowDays)
        )
        {
            throw WorkflowErrors.RatingClosed(Status);
        }
        if (RatedAt != null)
        {
            throw WorkflowErrors.RatingExists();
        }
        if (stars is < 1 or > MaxStars)
        {
            throw WorkflowErrors.RatingInvalid(MaxStars);
        }
        Rating = (short)stars;
        RatingComment = OptionalText(comment, "Comment");
        // A rating is not a step of the case: UpdatedAt keeps the moment the case closed (its settlement time)
        RatedAt = now;
    }
}
