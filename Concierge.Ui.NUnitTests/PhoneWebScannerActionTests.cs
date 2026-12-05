using Bunit;
using Concierge.Shared.Butler;
using Concierge.Shared.Components.Components;
using Concierge.Shared.Identity;
using Microsoft.Extensions.DependencyInjection;
using NUnit.Framework;

namespace Concierge.Ui.NUnitTests;

[TestFixture]
public sealed class PhoneWebScannerActionTests
{
    [Test]
    public void Signed_out_phone_offers_online_sign_in_before_a_QR_scan()
    {
        using var context = new BunitContext();
        context.Services.AddSingleton<IButlerAccountSession>(new AccountStub(false));
        context.Services.AddSingleton<IPhoneQrScanner>(new ScannerStub());
        context.Services.AddSingleton(new PhoneQrInbox("phone-1"));

        var rendered = context.Render<PhoneWebScannerAction>();

        Assert.That(rendered.Markup, Does.Contain("Sign in on this phone"));
        Assert.That(rendered.Markup, Does.Contain("South African mobile number"));
        Assert.That(rendered.FindAll(".web-scan-button"), Is.Empty);
    }

    [Test]
    public void Signed_in_phone_offers_the_QR_scanner()
    {
        using var context = new BunitContext();
        context.Services.AddSingleton<IButlerAccountSession>(new AccountStub(true));
        context.Services.AddSingleton<IPhoneQrScanner>(new ScannerStub());
        context.Services.AddSingleton(new PhoneQrInbox("phone-1"));

        var rendered = context.Render<PhoneWebScannerAction>();

        Assert.That(rendered.Find(".web-scan-button").TextContent,
            Does.Contain("Scan QR Code to Sign In"));
        Assert.That(rendered.FindAll("input[type=password]"), Is.Empty);
    }

    [Test]
    public void Cancelled_scan_explains_why_no_approval_appeared()
    {
        using var context = new BunitContext();
        context.Services.AddSingleton<IButlerAccountSession>(new AccountStub(true));
        context.Services.AddSingleton<IPhoneQrScanner>(new ScannerStub());
        context.Services.AddSingleton(new PhoneQrInbox("phone-1"));

        var rendered = context.Render<PhoneWebScannerAction>();
        rendered.Find(".web-scan-button").Click();

        Assert.That(rendered.Find(".web-scan-entry [role=status]").TextContent,
            Does.Contain("No code was scanned"));
    }

    [Test]
    public void Stored_account_without_usable_authorization_does_not_open_the_scanner()
    {
        using var context = new BunitContext();
        context.Services.AddSingleton<IButlerAccountSession>(new AccountStub(true, false));
        context.Services.AddSingleton<IPhoneQrScanner>(new ScannerStub());
        context.Services.AddSingleton(new PhoneQrInbox("phone-1"));

        var rendered = context.Render<PhoneWebScannerAction>();

        Assert.That(rendered.Markup, Does.Contain("online session is unavailable"));
        Assert.That(rendered.FindAll(".web-scan-button"), Is.Empty);
    }

    private sealed class ScannerStub : IPhoneQrScanner
    {
        public Task<Uri?> ScanAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<Uri?>(null);
    }

    private sealed class AccountStub(bool connected, bool authorized = true) : IButlerAccountSession
    {
        public Task<ButlerAccountStatus> GetStatusAsync(CancellationToken cancellationToken = default)
            => Task.FromResult(new ButlerAccountStatus(true, connected,
                connected ? "owner@example.com" : null, false));
        public Task<ButlerSignInResult> SignInAsync(string emailOrMobile, string password,
            CancellationToken cancellationToken = default)
            => Task.FromResult(new ButlerSignInResult(ButlerSignInState.Failed, "Not used by this test."));
        public Task<ButlerSignInResult> CompleteTwoFactorAsync(string code,
            CancellationToken cancellationToken = default)
            => Task.FromResult(new ButlerSignInResult(ButlerSignInState.Failed, "Not used by this test."));
        public Task<string?> GetAccessTokenAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<string?>(null);
        public Task<OnlineAccountAuthorization?> GetAuthorizationAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<OnlineAccountAuthorization?>(connected && authorized
                ? new OnlineAccountAuthorization(Guid.NewGuid().ToString("D"), "access-token")
                : null);
        public Task SignOutAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
