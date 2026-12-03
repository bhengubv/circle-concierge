using Concierge.Web.Hosting;

namespace Concierge.Tests;

public sealed class WebPathBaseTests
{
    [Theory]
    [InlineData(null, "/")]
    [InlineData("", "/")]
    [InlineData("/", "/")]
    [InlineData("/concierge", "/concierge/")]
    public void Mounted_base_href_tracks_the_configured_prefix(string? configured, string expected)
        => Assert.Equal(expected, WebPathBase.BaseHref(WebPathBase.Parse(configured)));

    [Theory]
    [InlineData("concierge")]
    [InlineData("/concierge/")]
    [InlineData("/concierge//chat")]
    [InlineData("/concierge?x=1")]
    public void Rejects_ambiguous_mount_points(string configured)
        => Assert.Throws<ArgumentException>(() => WebPathBase.Parse(configured));
}
