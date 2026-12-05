using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net;
using Concierge.Shared.Butler;

namespace Concierge.Shared.Identity;

public sealed record PhonePairingDetails(string Site, string Action, string RequestId,
    string DisplayCode, string BrowserPublicKey);

public enum PhonePairDecisionFailure
{
    None,
    InvalidRequest,
    OnlineSessionUnavailable,
    InvalidOwner,
    WebUnauthorized,
    WebRejected,
    Expired,
    WebError,
}

public sealed record PhonePairDecisionResult(bool Succeeded, PhonePairDecisionFailure Failure);

/// <summary>Phone-side approval for the fixed Studio origin. It never sends
/// the person's AuthAPI bearer to a URL found in a QR code.</summary>
public sealed class PhoneQrApprovalClient(HttpClient http, IButlerAccountSession account,
    IPhoneWebKeyStore keys)
{
    public async Task<PhonePairingDetails?> InspectAsync(string requestId, CancellationToken ct = default)
    {
        RequireTrustedStudio();
        if (!ValidId(requestId)) return null;
        using var response = await http.GetAsync($"auth/qr/pair/{requestId}", ct).ConfigureAwait(false);
        if (!response.IsSuccessStatusCode) return null;
        var details = await response.Content.ReadFromJsonAsync<PhonePairingDetails>(cancellationToken: ct)
            .ConfigureAwait(false);
        return details is { Site: "studio.circleos.co.za", Action: "Sign in to Concierge Web" }
            && details.RequestId == requestId && details.BrowserPublicKey is { Length: > 100 and < 200 }
            && details.DisplayCode is { Length: 6 }
            && details.DisplayCode.All(char.IsAsciiDigit) ? details : null;
    }

    public async Task<bool> DecideAsync(PhonePairingDetails details, bool approve, string phoneDeviceId,
        CancellationToken ct = default)
        => (await DecideWithResultAsync(details, approve, phoneDeviceId, ct).ConfigureAwait(false)).Succeeded;

    public async Task<PhonePairDecisionResult> DecideWithResultAsync(PhonePairingDetails details, bool approve, string phoneDeviceId,
        CancellationToken ct = default)
    {
        RequireTrustedStudio();
        var requestId = details.RequestId;
        if (!ValidId(requestId) || phoneDeviceId is not { Length: > 0 and <= 128 }
            || !phoneDeviceId.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'))
            return new(false, PhonePairDecisionFailure.InvalidRequest);
        var authorization = await account.GetAuthorizationAsync(ct).ConfigureAwait(false);
        if (authorization is null) return new(false, PhonePairDecisionFailure.OnlineSessionUnavailable);
        PhoneWebKeyEnvelope? envelope = null;
        if (approve)
        {
            if (!Guid.TryParse(authorization.UserId, out var ownerId) || ownerId == Guid.Empty)
                return new(false, PhonePairDecisionFailure.InvalidOwner);
            var masterKey = await keys.GetOrCreateAsync(ownerId.ToString("D"), ct).ConfigureAwait(false);
            try
            {
                envelope = PhoneWebKeyExchange.Wrap(details.BrowserPublicKey, masterKey,
                    requestId, ownerId.ToString("D"));
            }
            finally { System.Security.Cryptography.CryptographicOperations.ZeroMemory(masterKey); }
        }
        using var request = new HttpRequestMessage(HttpMethod.Post, $"auth/qr/pair/{requestId}")
        {
            Content = JsonContent.Create(new { approve, phoneDeviceId, keyEnvelope = envelope }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", authorization.AccessToken);
        using var response = await http.SendAsync(request, ct).ConfigureAwait(false);
        return response.StatusCode switch
        {
            HttpStatusCode.NoContent or HttpStatusCode.OK => new(true, PhonePairDecisionFailure.None),
            HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => new(false, PhonePairDecisionFailure.WebUnauthorized),
            HttpStatusCode.BadRequest => new(false, PhonePairDecisionFailure.WebRejected),
            HttpStatusCode.NotFound or HttpStatusCode.Gone => new(false, PhonePairDecisionFailure.Expired),
            _ => new(false, PhonePairDecisionFailure.WebError),
        };
    }

    public async Task<bool> RevokeWebSessionsAsync(string phoneDeviceId,
        CancellationToken ct = default)
    {
        RequireTrustedStudio();
        if (phoneDeviceId is not { Length: > 0 and <= 128 }
            || !phoneDeviceId.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')) return false;
        var authorization = await account.GetAuthorizationAsync(ct).ConfigureAwait(false);
        if (authorization is null) return false;
        using var request = new HttpRequestMessage(HttpMethod.Post, "auth/sessions/revoke-phone")
        {
            Content = JsonContent.Create(new { phoneDeviceId }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", authorization.AccessToken);
        using var response = await http.SendAsync(request, ct).ConfigureAwait(false);
        return response.IsSuccessStatusCode;
    }

    private static bool ValidId(string? requestId)
        => requestId is { Length: 22 }
            && requestId.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    private void RequireTrustedStudio()
    {
        if (http.BaseAddress?.AbsoluteUri != PhoneQrInbox.TrustedStudio.AbsoluteUri)
            throw new InvalidOperationException("Phone sign-in must use the trusted Studio origin.");
    }
}
