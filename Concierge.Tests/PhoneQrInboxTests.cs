using Concierge.Shared.Identity;

namespace Concierge.Tests;

public sealed class PhoneQrInboxTests
{
    private const string Id = "qR3nh6Vj7o4FfKxY9b6Q_w";

    [Fact]
    public void Deep_link_only_offers_a_request_for_human_approval()
    {
        var inbox = new PhoneQrInbox();
        Assert.True(inbox.Offer(new Uri($"concierge://pair/{Id}")));
        Assert.Equal(Id, inbox.PendingRequestId);
        inbox.Clear();
        Assert.Null(inbox.PendingRequestId);
    }

    [Theory]
    [InlineData("concierge://evil/qR3nh6Vj7o4FfKxY9b6Q_w")]
    [InlineData("concierge://pair/short")]
    [InlineData("concierge://pair/qR3nh6Vj7o4FfKxY9b6Q_w/extra")]
    [InlineData("concierge://pair/qR3nh6Vj7o4FfKxY9b6Q_w?bearer=secret")]
    [InlineData("https://studio.circleos.co.za/concierge/pair/qR3nh6Vj7o4FfKxY9b6Q_w")]
    public void Untrusted_deep_link_does_not_enter_inbox(string link)
        => Assert.False(new PhoneQrInbox().Offer(new Uri(link)));
}
