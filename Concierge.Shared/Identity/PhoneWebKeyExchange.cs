using System.Security.Cryptography;
using System.Text;

namespace Concierge.Shared.Identity;

public sealed record PhoneWebKeyEnvelope(string PhonePublicKey, string Nonce,
    string Ciphertext, string Tag);

public interface IPhoneWebKeyStore
{
    Task<byte[]> GetOrCreateAsync(string ownerId, CancellationToken ct = default);
}

/// <summary>Wraps the person's browser data key for one QR challenge. The Web
/// host only relays the envelope; it never receives the unwrapped key.</summary>
public static class PhoneWebKeyExchange
{
    public static PhoneWebKeyEnvelope Wrap(string browserPublicKey, byte[] masterKey,
        string requestId, string ownerId)
    {
        if (masterKey.Length != 32) throw new ArgumentException("A 256-bit key is required.", nameof(masterKey));
        var publicBytes = Convert.FromBase64String(browserPublicKey);
        using var browser = ECDiffieHellman.Create();
        browser.ImportSubjectPublicKeyInfo(publicBytes, out var read);
        if (read != publicBytes.Length || browser.KeySize != 256)
            throw new ArgumentException("A P-256 browser key is required.", nameof(browserPublicKey));
        using var phone = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        // Matches WebCrypto deriveBits(ECDH) followed by SHA-256 on the browser.
        // .NET defines this call as SHA-256 of the raw ECDH shared secret.
        var wrapKey = phone.DeriveKeyFromHash(browser.PublicKey, HashAlgorithmName.SHA256);
        var nonce = RandomNumberGenerator.GetBytes(12);
        var ciphertext = new byte[masterKey.Length];
        var tag = new byte[16];
        using (var aes = new AesGcm(wrapKey, 16))
            aes.Encrypt(nonce, masterKey, ciphertext, tag,
                Encoding.UTF8.GetBytes($"{requestId}:{ownerId}"));
        CryptographicOperations.ZeroMemory(wrapKey);
        return new PhoneWebKeyEnvelope(
            Convert.ToBase64String(phone.ExportSubjectPublicKeyInfo()),
            Convert.ToBase64String(nonce), Convert.ToBase64String(ciphertext),
            Convert.ToBase64String(tag));
    }
}
