#if ANDROID || IOS
using Concierge.Shared.Identity;
using ZXing.Net.Maui;
using ZXing.Net.Maui.Controls;

namespace Concierge.Identity;

/// <summary>Camera scanner for the exact Studio sign-in origin. No scanned URL is opened.</summary>
public sealed class MauiPhoneQrScanner : IPhoneQrScanner
{
    public async Task<Uri?> ScanAsync(CancellationToken cancellationToken = default)
    {
        if (!BarcodeScanning.IsSupported) throw new NotSupportedException("No camera is available.");
        var permission = await Permissions.RequestAsync<Permissions.Camera>();
        if (permission != PermissionStatus.Granted) throw new UnauthorizedAccessException("Camera permission was denied.");

        var completion = new TaskCompletionSource<Uri?>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        Action? cancelScanner = null;
        await MainThread.InvokeOnMainThreadAsync(async () =>
        {
            var camera = new CameraBarcodeReaderView
            {
                IsDetecting = true,
                Options = new BarcodeReaderOptions
                {
                    Formats = BarcodeFormats.TwoDimensional,
                    AutoRotate = true,
                    Multiple = false,
                },
            };
            var status = new Label
            {
                Text = "Point the camera at the QR code on Concierge Web.",
                TextColor = Colors.White,
                FontSize = 20,
                HorizontalTextAlignment = TextAlignment.Center,
            };
            var close = new Button
            {
                Text = "Close",
                BackgroundColor = Color.FromArgb("#12689c"),
                TextColor = Colors.White,
                CornerRadius = 14,
            };
            var controls = new VerticalStackLayout
            {
                Spacing = 18,
                Padding = new Thickness(24),
                BackgroundColor = Color.FromArgb("#061c30"),
                VerticalOptions = LayoutOptions.End,
                Children = { status, close },
            };
            var surface = new Grid { BackgroundColor = Color.FromArgb("#06111e") };
            surface.Children.Add(camera);
            surface.Children.Add(controls);
            var page = new ContentPage
            {
                Title = "Scan Concierge Web",
                BackgroundColor = Color.FromArgb("#06111e"),
                Content = surface,
            };
            var navigation = Application.Current?.Windows.FirstOrDefault(w => w.Page is not null)?.Page?.Navigation
                ?? throw new InvalidOperationException("The scanner cannot find Concierge's active window.");
            var done = 0;
            async Task FinishAsync(Uri? result)
            {
                if (Interlocked.Exchange(ref done, 1) != 0) return;
                camera.IsDetecting = false;
                completion.TrySetResult(result);
                if (navigation.ModalStack.Contains(page)) await navigation.PopModalAsync();
            }
            cancelScanner = () => MainThread.BeginInvokeOnMainThread(async () => await FinishAsync(null));
            close.Clicked += async (_, _) => await FinishAsync(null);
            camera.BarcodesDetected += (_, detected) =>
            {
                foreach (var barcode in detected.Results)
                {
                    if (!Uri.TryCreate(barcode.Value, UriKind.Absolute, out var link)
                        || BrowserPairingLink.ReadRequestId(link, PhoneQrInbox.TrustedStudio) is null)
                    {
                        MainThread.BeginInvokeOnMainThread(() =>
                            status.Text = "Scan a Concierge Web sign-in code from studio.circleos.co.za.");
                        continue;
                    }
                    MainThread.BeginInvokeOnMainThread(async () => await FinishAsync(link));
                    break;
                }
            };
            await navigation.PushModalAsync(page);
            // MAUI may raise Disappearing during the initial modal transition.
            // Only observe dismissal after the scanner has finished opening.
            if (!navigation.ModalStack.Contains(page))
            {
                camera.IsDetecting = false;
                completion.TrySetResult(null);
                return;
            }
            page.Disappearing += (_, _) =>
            {
                if (Interlocked.Exchange(ref done, 1) != 0) return;
                camera.IsDetecting = false;
                completion.TrySetResult(null);
            };
        });
        using var registration = cancellationToken.Register(() => cancelScanner?.Invoke());
        return await completion.Task;
    }
}
#endif
