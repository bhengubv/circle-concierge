using Concierge.Shared.Identity;

namespace Concierge.Tests;

public sealed class BrowserPairingLinkTests
{
    private static readonly Uri Studio = new("https://studio.circleos.co.za/concierge/");
    private const string Id = "qR3nh6Vj7o4FfKxY9b6Q_w";

    [Fact]
    public void Qr_contains_only_a_challenge_id_on_the_expected_origin()
    {
        var link = BrowserPairingLink.Create(Studio, Id);
        Assert.Equal($"https://studio.circleos.co.za/concierge/pair/{Id}", link.AbsoluteUri);
        Assert.Equal(Id, BrowserPairingLink.ReadRequestId(link, Studio));
        Assert.Empty(link.Query);
        Assert.Empty(link.Fragment);
    }

    [Theory]
    [InlineData("https://evil.example/concierge/pair/qR3nh6Vj7o4FfKxY9b6Q_w")]
    [InlineData("http://studio.circleos.co.za/concierge/pair/qR3nh6Vj7o4FfKxY9b6Q_w")]
    [InlineData("https://studio.circleos.co.za.evil.example/concierge/pair/qR3nh6Vj7o4FfKxY9b6Q_w")]
    [InlineData("https://studio.circleos.co.za/concierge/pair/qR3nh6Vj7o4FfKxY9b6Q_w?token=secret")]
    [InlineData("https://studio.circleos.co.za/concierge/pair/qR3nh6Vj7o4FfKxY9b6Q_w/extra")]
    [InlineData("https://studio.circleos.co.za/concierge/pair/short")]
    [InlineData("https://studio.circleos.co.za/other/pair/qR3nh6Vj7o4FfKxY9b6Q_w")]
    public void Phone_rejects_cross_site_or_malformed_Qr(string scanned)
        => Assert.Null(BrowserPairingLink.ReadRequestId(new Uri(scanned), Studio));

    [Fact]
    public void Public_pairing_cannot_use_plain_http()
        => Assert.Throws<ArgumentException>(() => BrowserPairingLink.Create(
            new Uri("http://studio.circleos.co.za/concierge/"), Id));

    [Fact]
    public void Base_must_end_with_a_slash_so_uri_resolution_keeps_the_app_prefix()
        => Assert.Throws<ArgumentException>(() => BrowserPairingLink.Create(
            new Uri("https://studio.circleos.co.za/concierge"), Id));
}
