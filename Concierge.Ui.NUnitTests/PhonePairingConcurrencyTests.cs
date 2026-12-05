using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Bunit;
using Concierge.Shared.Butler;
using Concierge.Shared.Identity;
using Microsoft.Extensions.DependencyInjection;
using NUnit.Framework;

namespace Concierge.Ui.NUnitTests;

[TestFixture]
public sealed class PhonePairingConcurrencyTests
{
    private const string First = "qR3nh6Vj7o4FfKxY9b6Q_w";
    private const string Second = "mR3nh6Vj7o4FfKxY9b6Q_w";

    [Test]
    public void An_older_inspection_cannot_replace_a_newer_QR_request()
    {
        using var key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var publicKey = Convert.ToBase64String(key.ExportSubjectPublicKeyInfo());
        var firstReply = new TaskCompletionSource<HttpResponseMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var http = new HttpClient(new Handler(request =>
        {
            var id = request.RequestUri!.Segments[^1];
            return id == First ? firstReply.Task : Task.FromResult(Details(id, publicKey));
        })) { BaseAddress = PhoneQrInbox.TrustedStudio };
        using var context = new BunitContext();
        var inbox = new PhoneQrInbox("phone-1");
        context.Services.AddSingleton(inbox);
        context.Services.AddSingleton<IButlerAccountSession>(new Account());
        context.Services.AddSingleton(new PhoneQrApprovalClient(http, new Account(), new Keys()));

        Assert.That(inbox.Offer(new Uri($"concierge://pair/{First}")), Is.True);
        var panel = context.Render<Concierge.Shared.Components.Components.PhonePairingApproval>();
        Assert.That(inbox.Offer(new Uri($"concierge://pair/{Second}")), Is.True);
        panel.WaitForAssertion(() => Assert.That(panel.Markup, Does.Contain("222222")));
        firstReply.SetResult(Details(First, publicKey));
        panel.WaitForAssertion(() => Assert.That(panel.Markup, Does.Not.Contain("111111")));
        Assert.That(inbox.PendingRequestId, Is.EqualTo(Second));
    }

    private static HttpResponseMessage Details(string id, string publicKey) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(JsonSerializer.Serialize(new
        {
            site = "studio.circleos.co.za", action = "Sign in to Concierge Web",
            requestId = id, displayCode = id == First ? "111111" : "222222", browserPublicKey = publicKey,
        })),
    };

    private sealed class Handler(Func<HttpRequestMessage, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken ct) => send(request);
    }

    private sealed class Keys : IPhoneWebKeyStore
    {
        public Task<byte[]> GetOrCreateAsync(string ownerId, CancellationToken ct = default)
            => Task.FromResult(new byte[32]);
    }

    private sealed class Account : IButlerAccountSession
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
