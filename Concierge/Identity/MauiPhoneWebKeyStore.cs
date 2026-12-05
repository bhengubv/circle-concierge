using System.Security.Cryptography;
using Concierge.Shared.Identity;
using Microsoft.Maui.Storage;

namespace Concierge.Identity;

/// <summary>The phone anchors browser data keys in its OS-backed secure vault.</summary>
public sealed class MauiPhoneWebKeyStore : IPhoneWebKeyStore
{
    private readonly SemaphoreSlim _gate = new(1, 1);

    public async Task<byte[]> GetOrCreateAsync(string ownerId, CancellationToken ct = default)
    {
        if (!Guid.TryParse(ownerId, out var id) || id == Guid.Empty)
            throw new ArgumentException("A verified account ID is required.", nameof(ownerId));
        var keyName = $"concierge-web-data-key-v1:{id:D}";
        await _gate.WaitAsync(ct);
        try
        {
            var existing = await SecureStorage.Default.GetAsync(keyName);
            if (existing is not null)
            {
                var bytes = Convert.FromBase64String(existing);
                if (bytes.Length != 32) throw new CryptographicException("The saved Web key is invalid.");
                return bytes;
            }
            var created = RandomNumberGenerator.GetBytes(32);
            await SecureStorage.Default.SetAsync(keyName, Convert.ToBase64String(created));
            return created;
        }
        finally { _gate.Release(); }
    }
}
