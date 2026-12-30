using System.Net.Mail;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Profiles;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

public sealed class ExpertAgreements(ExpertDbContext db, DemoSigningSettings settings)
    : IExpertAgreements
{
    public bool Enabled => settings.Enabled;

    public Task<ExpertAgreement?> FindAsync(Guid profileId, CancellationToken ct) =>
        db.Set<ExpertAgreement>()
            .SingleOrDefaultAsync(
                x => x.ProfileId == profileId && x.Version == DemoTerms.Version,
                ct
            );

    public void Add(ExpertAgreement agreement) => db.Add(agreement);

    public async Task SendAsync(string email, string code, string digest, CancellationToken ct)
    {
        if (!Enabled)
            throw ExpertErrors.AgreementUnavailable();
        try
        {
            using var smtp = new SmtpClient("127.0.0.1", 1025)
            {
                DeliveryMethod = SmtpDeliveryMethod.Network,
                EnableSsl = false,
                UseDefaultCredentials = false,
            };
            using var mail = new MailMessage();
            mail.From = new MailAddress("demo@sharedhub.test");
            mail.To.Add(new MailAddress(email));
            mail.Subject = "Shared Hub · Xác nhận hợp đồng và NDA (demo)";
            mail.Body =
                $"Mã xác nhận của bạn là {code}. Mã có hiệu lực 5 phút, chỉ dùng để xác nhận cả hợp đồng hợp tác và NDA bản demo {digest[..12]}. Không chia sẻ mã này.";
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(TimeSpan.FromSeconds(8));
            await smtp.SendMailAsync(mail, deadline.Token);
        }
        catch (Exception e)
            when (e is SmtpException or FormatException
                || (e is OperationCanceledException && !ct.IsCancellationRequested)
            )
        {
            throw ExpertErrors.AgreementUnavailable();
        }
    }
}

public sealed record DemoSigningSettings(bool Enabled);
