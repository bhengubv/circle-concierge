using System.Net;
using System.Text;
using System.Security.Cryptography;
using Concierge.Shared.Butler;
using Concierge.Shared.Identity;

namespace Concierge.Tests;

public sealed class PhoneQrApprovalClientTests
{
    private const string Id = "qR3nh6Vj7o4FfKxY9b6Q_w";
    private const string Owner = "11111111-1111-4111-8111-111111111111";
    private static string PublicKey()
    {
        using var key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        return Convert.ToBase64String(key.ExportSubjectPublicKeyInfo());
    }

    [Fact]
    public async Task Bearer_goes_only_to_the_fixed_Studio_origin_after_phone_approval()
    {
        var requests = new List<(Uri? Uri, string? Bearer, string? Body)>();
        var browserKey = PublicKey();
        using var http = new HttpClient(new Handler(async request =>
        {
            requests.Add((request.RequestUri, request.Headers.Authorization?.Parameter,
                request.Content is null ? null : await request.Content.ReadAsStringAsync()));
            return request.Method == HttpMethod.Get
                ? Json("{\"site\":\"studio.circleos.co.za\",\"action\":\"Sign in to Concierge Web\",\"requestId\":\"" + Id + "\",\"displayCode\":\"483921\",\"browserPublicKey\":\"" + browserKey + "\"}")
                : new HttpResponseMessage(HttpStatusCode.NoContent);
        })) { BaseAddress = PhoneQrInbox.TrustedStudio };
        var client = new PhoneQrApprovalClient(http, new Account(), new KeyStore());

        var details = await client.InspectAsync(Id);
        Assert.NotNull(details);
        Assert.True(await client.DecideAsync(details, true, "phone-1"));
        Assert.Equal(2, requests.Count);
        Assert.Equal("https://studio.circleos.co.za/concierge/auth/qr/pair/" + Id,
            requests[1].Uri?.AbsoluteUri);
        Assert.Null(requests[0].Bearer);
        Assert.Equal("auth-bearer", requests[1].Bearer);
        Assert.Contains("\"approve\":true", requests[1].Body);
        Assert.Contains("\"keyEnvelope\":", requests[1].Body);
    }

    [Fact]
    public async Task Malformed_request_id_never_sends_the_account_bearer()
    {
        var sent = 0;
        using var http = new HttpClient(new Handler(_ =>
        {
            sent++;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
        })) { BaseAddress = PhoneQrInbox.TrustedStudio };
        var client = new PhoneQrApprovalClient(http, new Account(), new KeyStore());
        Assert.False(await client.DecideAsync(new PhonePairingDetails("studio.circleos.co.za",
            "Sign in to Concierge Web", "../../evil", "483921", PublicKey()), true, "phone-1"));
        Assert.False(await client.DecideAsync(new PhonePairingDetails("studio.circleos.co.za",
            "Sign in to Concierge Web", Id, "483921", PublicKey()), true, new string('x', 129)));
        Assert.Equal(0, sent);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, PhonePairDecisionFailure.WebUnauthorized)]
    [InlineData(HttpStatusCode.BadRequest, PhonePairDecisionFailure.WebRejected)]
    [InlineData(HttpStatusCode.NotFound, PhonePairDecisionFailure.Expired)]
    public async Task Phone_reports_the_Web_failure_stage_without_exposing_a_response_body(
        HttpStatusCode status, PhonePairDecisionFailure expected)
    {
        using var http = new HttpClient(new Handler(_ =>
            Task.FromResult(new HttpResponseMessage(status))))
        { BaseAddress = PhoneQrInbox.TrustedStudio };
        var client = new PhoneQrApprovalClient(http, new Account(), new KeyStore());

        var result = await client.DecideWithResultAsync(new PhonePairingDetails(
            "studio.circleos.co.za", "Sign in to Concierge Web", Id, "483921", PublicKey()),
            true, "phone-1");

        Assert.False(result.Succeeded);
        Assert.Equal(expected, result.Failure);
    }

    [Fact]
    public async Task Misconfigured_origin_cannot_receive_an_account_bearer()
    {
        var sent = 0;
        using var http = new HttpClient(new Handler(_ =>
        {
            sent++;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
        })) { BaseAddress = new Uri("https://other.example/") };
        var client = new PhoneQrApprovalClient(http, new Account(), new KeyStore());
        await Assert.ThrowsAsync<InvalidOperationException>(() => client.DecideAsync(
            new PhonePairingDetails("studio.circleos.co.za", "Sign in to Concierge Web",
                Id, "483921", PublicKey()), true, "phone-1"));
        Assert.Equal(0, sent);
    }

    [Fact]
    public async Task Revocation_sends_only_the_current_phone_id_and_verified_bearer()
    {
        Uri? url = null;
        string? bearer = null;
        string? body = null;
        using var http = new HttpClient(new Handler(async request =>
        {
            url = request.RequestUri;
            bearer = request.Headers.Authorization?.Parameter;
            body = await request.Content!.ReadAsStringAsync();
            return new HttpResponseMessage(HttpStatusCode.OK);
        })) { BaseAddress = PhoneQrInbox.TrustedStudio };
        var client = new PhoneQrApprovalClient(http, new Account(), new KeyStore());
        Assert.False(await client.RevokeWebSessionsAsync("bad/id"));
        Assert.Null(url);
        Assert.True(await client.RevokeWebSessionsAsync("phone-1"));
        Assert.Equal("https://studio.circleos.co.za/concierge/auth/sessions/revoke-phone", url?.AbsoluteUri);
        Assert.Equal("auth-bearer", bearer);
        Assert.Contains("\"phoneDeviceId\":\"phone-1\"", body);
    }

    private static HttpResponseMessage Json(string json)
        => new(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    private sealed class Handler(Func<HttpRequestMessage, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken) => send(request);
    }

    private sealed class Account : IButlerAccountSession
    {
        public Task<ButlerAccountStatus> GetStatusAsync(CancellationToken cancellationToken = default)
            => Task.FromResult(new ButlerAccountStatus(true, true, "person@example.test", false));
        public Task<ButlerSignInResult> SignInAsync(string emailOrMobile, string password, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();
        public Task<ButlerSignInResult> CompleteTwoFactorAsync(string code, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();
        public Task<string?> GetAccessTokenAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<string?>("auth-bearer");
        public Task<OnlineAccountAuthorization?> GetAuthorizationAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<OnlineAccountAuthorization?>(new OnlineAccountAuthorization(Owner, "auth-bearer"));
        public Task SignOutAsync(CancellationToken cancellationToken = default)
            => Task.CompletedTask;
    }

    private sealed class KeyStore : IPhoneWebKeyStore
    {
        public Task<byte[]> GetOrCreateAsync(string ownerId, CancellationToken ct = default)
            => Task.FromResult(Enumerable.Repeat((byte)7, 32).ToArray());
    }
}
