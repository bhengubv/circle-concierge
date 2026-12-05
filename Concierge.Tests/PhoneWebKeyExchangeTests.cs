using System.Security.Cryptography;
using System.Text;
using Concierge.Shared.Identity;

namespace Concierge.Tests;

public sealed class PhoneWebKeyExchangeTests
{
    [Fact]
    public void Browser_can_unwrap_only_its_own_phone_delivered_key()
    {
        using var browser = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var master = RandomNumberGenerator.GetBytes(32);
        const string id = "qR3nh6Vj7o4FfKxY9b6Q_w";
        const string owner = "11111111-1111-4111-8111-111111111111";
        var envelope = PhoneWebKeyExchange.Wrap(
            Convert.ToBase64String(browser.ExportSubjectPublicKeyInfo()), master, id, owner);

        using var phone = ECDiffieHellman.Create();
        phone.ImportSubjectPublicKeyInfo(Convert.FromBase64String(envelope.PhonePublicKey), out _);
        var wrapKey = browser.DeriveKeyFromHash(phone.PublicKey, HashAlgorithmName.SHA256);
        var unwrapped = new byte[32];
        using var aes = new AesGcm(wrapKey, 16);
        aes.Decrypt(Convert.FromBase64String(envelope.Nonce),
            Convert.FromBase64String(envelope.Ciphertext),
            Convert.FromBase64String(envelope.Tag), unwrapped,
            Encoding.UTF8.GetBytes($"{id}:{owner}"));
        Assert.Equal(master, unwrapped);
        Assert.ThrowsAny<CryptographicException>(() => aes.Decrypt(
            Convert.FromBase64String(envelope.Nonce),
            Convert.FromBase64String(envelope.Ciphertext),
            Convert.FromBase64String(envelope.Tag), new byte[32],
            Encoding.UTF8.GetBytes($"{id}:22222222-2222-4222-8222-222222222222")));
    }
}
