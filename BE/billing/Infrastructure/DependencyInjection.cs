using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Caps.Billing.Infrastructure.Jobs;
using Caps.Billing.Infrastructure.Messaging;
using Caps.Billing.Infrastructure.Payments;
using Caps.Billing.Infrastructure.Persistence;
using Caps.Billing.Infrastructure.Security;
using Caps.Common.Application;
using Caps.Common.Persistence;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Billing.Infrastructure;

/// <summary>Registers the billing adapters: database, repositories and account number protection.</summary>
public static class DependencyInjection
{
    /// <summary>
    /// The billing database (shared unit of work, readiness check) behind the application ports.
    /// Expects Data Protection, AccountNumberProtectionOptions and PayOsOptions to be registered by the host.
    /// </summary>
    public static IServiceCollection AddBillingInfrastructure(
        this IServiceCollection services,
        string connectionString
    )
    {
        services.AddServiceDatabase<BillingDbContext>(connectionString, "Billing", "billing");
        services.AddRealtimeChanges<BillingDbContext>(
            (entity, send) =>
            {
                if (entity is BankAccount)
                    send("billing.bank-review", Permission.PayoutManage);
                if (entity is Escrow or PayoutTransaction)
                    send("billing.escrows", Permission.PayoutManage);
                if (entity is Dispute)
                    send("workflow.disputes", Permission.DisputeResolve);
                if (entity is PaymentTransaction or Settlement or PayoutTransaction)
                    send("billing.stats", Permission.PayoutManage);
            },
            (entity, send) =>
            {
                switch (entity)
                {
                    case CreditLedger ledger:
                        send("billing.credits", ledger.UserId);
                        break;
                    case CreditWallet wallet:
                        send("billing.credits", wallet.UserId);
                        break;
                    case PaymentTransaction payment:
                        send("billing.payment", payment.UserId);
                        break;
                    case BankAccount bank:
                        send("billing.bank-account", bank.UserId);
                        break;
                    case PayoutTransaction payout:
                        send("billing.payout", payout.RecipientUserId);
                        break;
                    case Escrow escrow:
                        send("billing.payment", escrow.UserId);
                        break;
                }
            }
        );
        services.AddScoped<IBillingUserLock, BillingUserLock>();
        services.AddScoped<ICreditWalletRepository, CreditWalletRepository>();
        services.AddScoped<ICreditLedgerRepository, CreditLedgerRepository>();
        services.AddScoped<IBankAccountRepository, BankAccountRepository>();
        services.AddScoped<IPaymentTransactionRepository, PaymentTransactionRepository>();
        services.AddScoped<IPaymentHistory, PaymentTransactionRepository>();
        services.AddScoped<IActiveCheckout, PaymentTransactionRepository>();
        services.AddScoped<ICasePayerEmail, PaymentTransactionRepository>();
        services.AddScoped<IPayoutRepository, PayoutRepository>();
        services.AddScoped<ISuspendedAccounts, SuspendedAccounts>();
        services.AddScoped<IBillingNotificationOutbox, BillingNotificationOutbox>();
        services.AddScoped<IEscrowRepository, EscrowRepository>();
        services.AddScoped<ISettlementRepository, SettlementRepository>();
        services.AddScoped<ISettlementDateReader, SettlementRepository>();
        services.AddScoped<IBillingStatsReader, BillingStatsReader>();
        services.AddHostedService<PayoutReminderJob>();
        services.AddHostedService<CheckoutCleanupJob>();
        services.AddHostedService<PendingPaymentCheckJob>();
        services.AddSingleton<IAccountNumberProtector, AccountNumberProtector>();
        services.AddHttpClient<IPaymentGateway, PayOsClient>(ConfigurePayOs);
        services.AddHttpClient<IPayoutGateway, PayOsPayoutClient>(ConfigurePayOs);
        return services;
    }

    private static void ConfigurePayOs(IServiceProvider sp, HttpClient http)
    {
        var options = sp.GetRequiredService<PayOsOptions>();
        http.BaseAddress = new Uri(options.BaseUrl.TrimEnd('/') + "/");
        http.Timeout = TimeSpan.FromSeconds(15);
    }
}
