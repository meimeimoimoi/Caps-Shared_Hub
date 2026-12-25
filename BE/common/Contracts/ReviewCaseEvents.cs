namespace Caps.Contracts;

/// <summary>
/// A client paid for a review case, so it now waits for the expert to accept or decline. Published by the
/// workflow service after committing; the notification service keeps an in-app notification for the expert.
/// </summary>
/// <param name="Id">Event id, also used to ignore a redelivered message.</param>
/// <param name="ExpertUserId">The expert's account id (identity service).</param>
/// <param name="Fee">Price frozen on the case, in VND.</param>
/// <param name="ResponseDeadline">The expert must accept or decline by then, or the client is refunded.</param>
public sealed record ReviewCaseRequestedEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid ExpertUserId,
    long Fee,
    int TurnaroundHours,
    DateTimeOffset ResponseDeadline,
    DateTimeOffset OccurredAt,
    string? ExpertEmail = null
);

/// <summary>
/// The expert asked the client for more information; the case ends if the client does not answer by DueAt.
/// Published by the workflow service after committing; the notification service tells and emails the client.
/// </summary>
/// <param name="RequesterEmail">Copied from the client's token at booking; null for older cases (no email).</param>
public sealed record ReviewCaseInfoRequestedEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid RequesterUserId,
    string? RequesterEmail,
    string Message,
    DateTimeOffset DueAt,
    DateTimeOffset OccurredAt
);

/// <summary>
/// A review case moved to another status. Published by the workflow service after committing; the notification
/// service decides who hears about it. Booking (ReviewCaseRequestedEvent) and questions
/// (ReviewCaseInfoRequestedEvent) keep their own events. No contact details of one party ever reach the other.
/// </summary>
/// <param name="Note">The step's note when it has one: decline reason, dispute reason or the admin's decision.</param>
/// <param name="RequesterEmail">Only to email the client themselves; null for older cases.</param>
/// <param name="ExpertEmail">Only to email the expert themselves; null for older cases.</param>
/// <param name="ServiceCode">The service booked, so billing can say where a settled case's money came from.</param>
/// <param name="RefundReason">The rule behind the case's split as it stands (ReviewCase.RefundReason codes); null for
/// a normal completion or a case not settled yet.</param>
public sealed record ReviewCaseStatusChangedEvent(
    Guid Id,
    Guid ReviewCaseId,
    string? FromStatus,
    string ToStatus,
    string? Note,
    Guid RequesterUserId,
    string? RequesterEmail,
    Guid ExpertUserId,
    DateTimeOffset OccurredAt,
    string? ExpertEmail = null,
    string? ServiceCode = null,
    string? RefundReason = null
);

/// <summary>
/// A paid request still waits for the expert a few hours before the response deadline. Published once per case
/// by the workflow service; the notification service reminds the expert in the app.
/// </summary>
public sealed record ReviewCaseResponseDueEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid ExpertUserId,
    DateTimeOffset ResponseDeadline,
    DateTimeOffset OccurredAt,
    string? ExpertEmail = null
);

/// <summary>
/// A delivered result still waits for the client a few hours before it confirms itself. Published once per
/// delivery by the workflow service; the notification service reminds the client in the app and by email.
/// </summary>
/// <param name="RequesterEmail">Only to email the client themselves; null for older cases.</param>
public sealed record ReviewCaseAcceptanceDueEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid RequesterUserId,
    string? RequesterEmail,
    DateTimeOffset AcceptanceDeadline,
    DateTimeOffset OccurredAt
);

/// <summary>
/// A case still waits for one party's work a few hours before the deadline: the client's answer
/// (AWAITING_USER_INFORMATION), the expert's delivery (IN_REVIEW) or fix (AWAITING_FIX). Published once per
/// deadline by the workflow service; the notification service reminds that party in the app and by email.
/// </summary>
/// <param name="Status">The case status, which tells what is awaited and from whom.</param>
/// <param name="UserId">The party to remind.</param>
/// <param name="Email">Only to email that party themselves; null for older cases.</param>
public sealed record ReviewCaseWorkDueEvent(
    Guid Id,
    Guid ReviewCaseId,
    string Status,
    Guid UserId,
    string? Email,
    DateTimeOffset DueAt,
    DateTimeOffset OccurredAt
);

/// <summary>
/// An open dispute is past its decision deadline without a decision. Published by the workflow service every
/// day until it is decided; the notification service emails the operations inbox each time and, on the first
/// alert of a deadline, tells the client and the expert that the decision is late.
/// </summary>
/// <param name="Extended">True when the deadline that passed was already the extended one.</param>
/// <param name="First">True for the first alert of this deadline (again after an extension runs out).</param>
public sealed record ReviewCaseDisputeOverdueEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid RequesterUserId,
    Guid ExpertUserId,
    DateTimeOffset DecideBy,
    bool Extended,
    bool First,
    DateTimeOffset OccurredAt
);

/// <summary>
/// A system admin extended an open dispute's decision deadline once. Published by the workflow service; the
/// notification service tells the client and the expert in-app, with the new deadline.
/// </summary>
public sealed record ReviewCaseDisputeExtendedEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid RequesterUserId,
    Guid ExpertUserId,
    DateTimeOffset DecideBy,
    DateTimeOffset OccurredAt
);

/// <summary>
/// The expert asked the client for more working days before the delivery deadline (2026-11-20). Published by the
/// workflow service after committing; the notification service tells and emails the client, who must answer
/// before the deadline or it stays.
/// </summary>
/// <param name="RequesterEmail">Only to email the client themselves; null for older cases.</param>
/// <param name="DeliveryDeadline">The deadline as it stands now, before any extension.</param>
public sealed record ReviewCaseExtensionRequestedEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid RequesterUserId,
    string? RequesterEmail,
    int Days,
    string Reason,
    DateTimeOffset DeliveryDeadline,
    DateTimeOffset OccurredAt
);

/// <summary>
/// The client accepted or declined the expert's extension request. Published by the workflow service after
/// committing; the notification service tells the expert in the app.
/// </summary>
/// <param name="DeliveryDeadline">The deadline after the decision (moved only when accepted).</param>
public sealed record ReviewCaseExtensionDecidedEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid ExpertUserId,
    bool Accepted,
    int Days,
    DateTimeOffset DeliveryDeadline,
    DateTimeOffset OccurredAt
);

/// <summary>
/// A step of a review case counts against the expert: delivered late, withdrew after accepting, or never
/// delivered. Published by the workflow service after committing; the expert service keeps the points.
/// </summary>
/// <param name="Id">Event id, also used to ignore a redelivered message.</param>
/// <param name="ExpertUserId">The expert's account id (identity service).</param>
/// <param name="Kind">LATE, WITHDREW, DISPUTE_UPHELD or NO_DELIVERY.</param>
public sealed record ExpertViolationRecordedEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid ExpertUserId,
    string Kind,
    DateTimeOffset OccurredAt
);

/// <summary>
/// An open dispute still has no statement a few hours before the expert's window ends. Published once per dispute
/// by the workflow service; the notification service reminds the expert in the app.
/// </summary>
public sealed record ReviewCaseStatementDueEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid ExpertUserId,
    DateTimeOffset StatementDueBy,
    DateTimeOffset OccurredAt
);

/// <summary>
/// A client reported the expert of their case for suspected fraud or abuse. Published by the workflow service;
/// the notification service emails the operations inbox (Notifications:DisputeEmail). The expert is not told.
/// </summary>
/// <param name="Id">The report id, also used to ignore a redelivered message.</param>
/// <param name="ExpertEmail">The expert's contact email, for staff only; null when unknown.</param>
/// <param name="ExpertName">The expert's display name at report time, for staff only; null when unknown.</param>
public sealed record ExpertReportedEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid ExpertUserId,
    string? ExpertEmail,
    string Reason,
    DateTimeOffset OccurredAt,
    string? ExpertName = null
);
