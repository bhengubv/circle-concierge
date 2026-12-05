namespace Concierge.Shared.Identity;

/// <summary>
/// The public part of a browser sign-in QR. It carries only the short-lived
/// challenge ID. The browser verifier and account bearer never enter this URL.
/// </summary>
public static class BrowserPairingLink
{
    public static Uri Create(Uri webBase, string requestId)
    {
        ValidateBase(webBase);
        if (!ValidId(requestId)) throw new ArgumentException("Invalid pairing ID.", nameof(requestId));
        return new Uri(webBase, $"pair/{requestId}");
    }

    public static string? ReadRequestId(Uri scanned, Uri expectedWebBase)
    {
        ValidateBase(expectedWebBase);
        if (!scanned.IsAbsoluteUri || !string.IsNullOrEmpty(scanned.UserInfo)
            || !string.IsNullOrEmpty(scanned.Query) || !string.IsNullOrEmpty(scanned.Fragment)
            || !string.Equals(scanned.Scheme, expectedWebBase.Scheme, StringComparison.OrdinalIgnoreCase)
            || !string.Equals(scanned.Host, expectedWebBase.Host, StringComparison.OrdinalIgnoreCase)
            || scanned.Port != expectedWebBase.Port)
            return null;

        var prefix = expectedWebBase.AbsolutePath.TrimEnd('/') + "/pair/";
        if (!scanned.AbsolutePath.StartsWith(prefix, StringComparison.Ordinal)) return null;
        var requestId = scanned.AbsolutePath[prefix.Length..];
        return ValidId(requestId) ? requestId : null;
    }

    private static void ValidateBase(Uri webBase)
    {
        if (!webBase.IsAbsoluteUri || !string.IsNullOrEmpty(webBase.UserInfo)
            || !string.IsNullOrEmpty(webBase.Query) || !string.IsNullOrEmpty(webBase.Fragment)
            || !webBase.AbsolutePath.EndsWith("/", StringComparison.Ordinal)
            || (webBase.Scheme != Uri.UriSchemeHttps
                && !(webBase.Scheme == Uri.UriSchemeHttp && webBase.IsLoopback)))
            throw new ArgumentException("Pairing requires an HTTPS Web origin (or loopback for tests).", nameof(webBase));
    }

    private static bool ValidId(string? id)
        => id is { Length: 22 } && id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');
}
