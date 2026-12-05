using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Bunit;
using Concierge.Shared.Butler;
using Concierge.Shared.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace Concierge.Tests;

public sealed class PhonePairingApprovalTests : BunitContext
{
    [Fact]
    public void Decline_dismisses_an_expired_Web_request_on_the_phone()
    {
        const string requestId = "qR3nh6Vj7o4FfKxY9b6Q_w";
        using var key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var publicKey = Convert.ToBase64String(key.ExportSubjectPublicKeyInfo());
        using var http = new HttpClient(new Handler(request =>
            Task.FromResult(request.Method == HttpMethod.Get
                ? new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(JsonSerializer.Serialize(new
                    {
                        site = "studio.circleos.co.za", action = "Sign in to Concierge Web",
                        requestId, displayCode = "483921", browserPublicKey = publicKey,
                    })),
                }
                : new HttpResponseMessage(HttpStatusCode.NotFound))))
        { BaseAddress = PhoneQrInbox.TrustedStudio };
        var account = new SignedInAccount();
        var inbox = new PhoneQrInbox("phone-1");
        Assert.True(inbox.Offer(new Uri($"concierge://pair/{requestId}")));
        Services.AddSingleton(inbox);
        Services.AddSingleton<IButlerAccountSession>(account);
        Services.AddSingleton(new PhoneQrApprovalClient(http, account, new KeyStore()));

        var panel = Render<Concierge.Shared.Components.Components.PhonePairingApproval>();
        panel.WaitForAssertion(() => Assert.Contains("Approve sign-in", panel.Markup));
        panel.FindAll("button").Single(button => button.TextContent == "Decline").Click();

        panel.WaitForAssertion(() => Assert.Empty(panel.FindAll(".pair-card")));
        Assert.Null(inbox.PendingRequestId);
    }

    [Fact]
    public void Decline_closes_the_phone_request_after_Web_confirms_it()
    {
        const string requestId = "qR3nh6Vj7o4FfKxY9b6Q_w";
        using var key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var publicKey = Convert.ToBase64String(key.ExportSubjectPublicKeyInfo());
        using var http = new HttpClient(new Handler(request =>
            Task.FromResult(request.Method == HttpMethod.Get
                ? new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(JsonSerializer.Serialize(new
                    {
                        site = "studio.circleos.co.za", action = "Sign in to Concierge Web",
                        requestId, displayCode = "483921", browserPublicKey = publicKey,
                    })),
                }
                : new HttpResponseMessage(HttpStatusCode.NoContent))))
        { BaseAddress = PhoneQrInbox.TrustedStudio };
        var account = new SignedInAccount();
        var inbox = new PhoneQrInbox("phone-1");
        Assert.True(inbox.Offer(new Uri($"concierge://pair/{requestId}")));
        Services.AddSingleton(inbox);
        Services.AddSingleton<IButlerAccountSession>(account);
        Services.AddSingleton(new PhoneQrApprovalClient(http, account, new KeyStore()));

        var panel = Render<Concierge.Shared.Components.Components.PhonePairingApproval>();
        panel.WaitForAssertion(() => Assert.Contains("Approve sign-in", panel.Markup));
        panel.FindAll("button").Single(button => button.TextContent == "Decline").Click();

        panel.WaitForAssertion(() => Assert.Empty(panel.FindAll(".pair-card")));
        Assert.Null(inbox.PendingRequestId);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    public void Decline_keeps_the_phone_request_when_Web_has_not_confirmed_it(HttpStatusCode status)
    {
        const string requestId = "qR3nh6Vj7o4FfKxY9b6Q_w";
        using var key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var publicKey = Convert.ToBase64String(key.ExportSubjectPublicKeyInfo());
        using var http = new HttpClient(new Handler(request =>
            Task.FromResult(request.Method == HttpMethod.Get
                ? new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(JsonSerializer.Serialize(new
                    {
                        site = "studio.circleos.co.za", action = "Sign in to Concierge Web",
                        requestId, displayCode = "483921", browserPublicKey = publicKey,
                    })),
                }
                : new HttpResponseMessage(status))))
        { BaseAddress = PhoneQrInbox.TrustedStudio };
        var account = new SignedInAccount();
        var inbox = new PhoneQrInbox("phone-1");
        Assert.True(inbox.Offer(new Uri($"concierge://pair/{requestId}")));
        Services.AddSingleton(inbox);
        Services.AddSingleton<IButlerAccountSession>(account);
        Services.AddSingleton(new PhoneQrApprovalClient(http, account, new KeyStore()));

        var panel = Render<Concierge.Shared.Components.Components.PhonePairingApproval>();
        panel.WaitForAssertion(() => Assert.Contains("Approve sign-in", panel.Markup));
        panel.FindAll("button").Single(button => button.TextContent == "Decline").Click();

        panel.WaitForAssertion(() => Assert.Contains("The browser is still waiting", panel.Markup));
        Assert.Single(panel.FindAll(".pair-card"));
        Assert.Equal(requestId, inbox.PendingRequestId);
    }

    private sealed class Handler(Func<HttpRequestMessage, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken) => send(request);
    }

    private sealed class KeyStore : IPhoneWebKeyStore
    {
        public Task<byte[]> GetOrCreateAsync(string ownerId, CancellationToken ct = default)
            => Task.FromResult(new byte[32]);
    }

    private sealed class SignedInAccount : IButlerAccountSession
    {
        public Task<ButlerAccountStatus> GetStatusAsync(CancellationToken ct = default)
            => Task.FromResult(new ButlerAccountStatus(true, true, "person@example.test", false));
        public Task<OnlineAccountAuthorization?> GetAuthorizationAsync(CancellationToken ct = default)
            => Task.FromResult<OnlineAccountAuthorization?>(new OnlineAccountAuthorization(
                "11111111-1111-4111-8111-111111111111", "test-bearer"));
        public Task<string?> GetAccessTokenAsync(CancellationToken ct = default)
            => Task.FromResult<string?>("test-bearer");
        public Task<ButlerSignInResult> SignInAsync(string emailOrMobile, string password,
            CancellationToken ct = default) => throw new NotSupportedException();
        public Task<ButlerSignInResult> CompleteTwoFactorAsync(string code,
            CancellationToken ct = default) => throw new NotSupportedException();
        public Task SignOutAsync(CancellationToken ct = default) => Task.CompletedTask;
    }
}
