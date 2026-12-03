using Microsoft.AspNetCore.Http;

namespace Concierge.Web.Hosting;

/// <summary>The optional public mount point for the Web app behind a reverse proxy.</summary>
public static class WebPathBase
{
    public static PathString Parse(string? value)
    {
        if (string.IsNullOrWhiteSpace(value) || value == "/") return PathString.Empty;
        if (!value.StartsWith('/') || value.EndsWith('/') || value.Contains('?') || value.Contains('#')
            || value.Contains("//", StringComparison.Ordinal))
            throw new ArgumentException("Web:PathBase must be a path such as /concierge, without a trailing slash.", nameof(value));

        return new PathString(value);
    }

    public static string BaseHref(PathString pathBase) => pathBase.HasValue ? pathBase.Value + "/" : "/";
}
