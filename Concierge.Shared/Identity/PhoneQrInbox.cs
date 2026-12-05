namespace Concierge.Shared.Identity;

/// <summary>A pending browser sign-in opened through the phone's verified UI.
/// Receiving a link never approves it; the person must choose Approve.</summary>
public sealed class PhoneQrInbox(string deviceId = "")
{
    public static readonly Uri TrustedStudio = new("https://studio.circleos.co.za/concierge/");
    public string DeviceId { get; } = deviceId;
    public string? PendingRequestId { get; private set; }
    public event Action? Changed;

    public bool Offer(Uri link)
    {
        if (!link.IsAbsoluteUri || link.Scheme != "concierge" || link.Host != "pair"
            || !string.IsNullOrEmpty(link.Query) || !string.IsNullOrEmpty(link.Fragment)
            || !string.IsNullOrEmpty(link.UserInfo) || link.Port != -1)
            return false;
        var candidate = link.AbsolutePath.TrimStart('/');
        if (candidate.Contains('/')) return false;
        var https = new Uri(TrustedStudio, $"pair/{candidate}");
        var id = BrowserPairingLink.ReadRequestId(https, TrustedStudio);
        if (id is null) return false;
        PendingRequestId = id;
        Changed?.Invoke();
        return true;
    }

    public void Clear()
    {
        PendingRequestId = null;
        Changed?.Invoke();
    }
}
