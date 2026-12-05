namespace Concierge.Shared.Identity;

/// <summary>Opens the phone camera for a trusted Concierge Web sign-in code.</summary>
public interface IPhoneQrScanner
{
    Task<Uri?> ScanAsync(CancellationToken cancellationToken = default);
}
