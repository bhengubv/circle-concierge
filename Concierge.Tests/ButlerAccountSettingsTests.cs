using Bunit;
using Concierge.Shared.Butler;
using Microsoft.Extensions.DependencyInjection;

namespace Concierge.Tests;

public sealed class ButlerAccountSettingsTests : BunitContext
{
    [Fact]
    public void Online_sign_in_returns_to_the_pending_action_only_after_verification()
    {
        var account = new TwoStepAccount();
        var signedIn = 0;
        Services.AddSingleton<IButlerAccountSession>(account);

        var panel = Render<Concierge.Shared.Components.Components.ButlerAccountSettings>(parameters => parameters
            .Add(component => component.IsHandheld, false)
            .Add(component => component.SignedIn, () => signedIn++));
        panel.WaitForAssertion(() => Assert.Contains("Email or mobile number", panel.Markup));
        Assert.Contains("Sign in to online account", panel.Markup);

        panel.Find("input[type=text]").Change("person@example.test");
        panel.Find("input[type=password]").Change("test-only-password");
        panel.Find("button.btn-primary").Click();

        panel.WaitForAssertion(() => Assert.Contains("Verification code", panel.Markup));
        Assert.Equal(0, signedIn);
        Assert.DoesNotContain("test-only-password", panel.Markup);

        panel.Find("input[inputmode=numeric]").Change("123456");
        panel.Find("button.btn-primary").Click();

        panel.WaitForAssertion(() => Assert.Equal(1, signedIn));
        Assert.Contains("Connected as", panel.Markup);
        Assert.DoesNotContain("123456", panel.Markup);
    }

    [Fact]
    public void Phone_sign_in_uses_a_text_message_and_only_connects_after_verification()
    {
        var account = new TwoStepAccount();
        var signedIn = 0;
        Services.AddSingleton<IButlerAccountSession>(account);
        var panel = Render<Concierge.Shared.Components.Components.ButlerAccountSettings>(parameters => parameters
            .Add(component => component.IsHandheld, true)
            .Add(component => component.SignedIn, () => signedIn++));

        panel.WaitForAssertion(() => Assert.Contains("Text me a sign-in code", panel.Markup));
        Assert.Empty(panel.FindAll("input[type=password]"));
        Assert.DoesNotContain("Use a password instead", panel.Markup);
        panel.Find("input[type=tel]").Change("0821234567");
        panel.Find("button.btn-primary").Click();
        panel.WaitForAssertion(() => Assert.Contains("Six-digit code", panel.Markup));
        Assert.Equal(0, signedIn);

        panel.Find("input[inputmode=numeric]").Change("123456");
        panel.Find("button.btn-primary").Click();
        panel.WaitForAssertion(() => Assert.Equal(1, signedIn));
        Assert.Contains("Connected as", panel.Markup);
    }

    [Fact]
    public void Phone_can_resume_a_pending_code_after_settings_is_closed()
    {
        var account = new TwoStepAccount();
        Services.AddSingleton<IButlerAccountSession>(account);
        var first = Render<Concierge.Shared.Components.Components.ButlerAccountSettings>(parameters => parameters
            .Add(component => component.IsHandheld, true));
        first.Find("input[type=tel]").Change("0821234567");
        first.Find("button.btn-primary").Click();
        first.WaitForAssertion(() => Assert.Contains("Six-digit code", first.Markup));
        first.Dispose();

        var reopened = Render<Concierge.Shared.Components.Components.ButlerAccountSettings>(parameters => parameters
            .Add(component => component.IsHandheld, true));
        reopened.WaitForAssertion(() => Assert.Contains("Six-digit code", reopened.Markup));
        Assert.Empty(reopened.FindAll("input[type=tel]"));
        reopened.FindAll("button").Single(button => button.TextContent.Contains("Change number")).Click();
        reopened.WaitForAssertion(() => Assert.Single(reopened.FindAll("input[type=tel]")));
    }

    private sealed class TwoStepAccount : IButlerAccountSession
    {
        private bool _needsTwoFactor;
        private bool _connected;
        private bool _codeSent;

        public Task<ButlerAccountStatus> GetStatusAsync(CancellationToken cancellationToken = default)
            => Task.FromResult(new ButlerAccountStatus(true, _connected,
                _connected ? "person@example.test" : null, _needsTwoFactor));

        public Task<ButlerSignInResult> SignInAsync(string emailOrMobile, string password,
            CancellationToken cancellationToken = default)
        {
            _needsTwoFactor = true;
            return Task.FromResult(new ButlerSignInResult(ButlerSignInState.NeedsTwoFactor,
                "Enter the verification code."));
        }

        public Task<ButlerMobileCodeResult> RequestMobileCodeAsync(string mobileNumber,
            CancellationToken cancellationToken = default)
        {
            _codeSent = true;
            return Task.FromResult(new ButlerMobileCodeResult(true, "Code sent."));
        }

        public Task<bool> HasPendingMobileCodeAsync(CancellationToken cancellationToken = default)
            => Task.FromResult(_codeSent);

        public Task CancelPendingMobileCodeAsync(CancellationToken cancellationToken = default)
        {
            _codeSent = false;
            return Task.CompletedTask;
        }

        public Task<ButlerSignInResult> VerifyMobileCodeAsync(string code,
            CancellationToken cancellationToken = default)
        {
            _codeSent = false;
            _connected = true;
            return Task.FromResult(new ButlerSignInResult(ButlerSignInState.Connected, "Connected."));
        }

        public Task<ButlerSignInResult> CompleteTwoFactorAsync(string code,
            CancellationToken cancellationToken = default)
        {
            _needsTwoFactor = false;
            _connected = true;
            return Task.FromResult(new ButlerSignInResult(ButlerSignInState.Connected, "Connected."));
        }

        public Task<string?> GetAccessTokenAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<string?>(null);

        public Task<OnlineAccountAuthorization?> GetAuthorizationAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<OnlineAccountAuthorization?>(null);

        public Task SignOutAsync(CancellationToken cancellationToken = default)
        {
            _connected = false;
            return Task.CompletedTask;
        }
    }
}
