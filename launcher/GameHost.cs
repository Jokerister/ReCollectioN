using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging;

namespace ReZeroSetup;

internal sealed class GameHost : IAsyncDisposable
{
    private const int Port = 52953;
    private static readonly string[] ImmutablePrefixes =
    [
        "/bg/", "/pic/", "/se/", "/voice/", "/bgm/", "/movie/", "/movie-hd/",
        "/live2d/", "/ui/", "/gallery/", "/clut/", "/bgfx/", "/fx/", "/lib/", "/fonts/",
    ];
    internal static readonly Uri Home = new($"http://127.0.0.1:{Port}/");
    private readonly WebApplication server;
    private readonly PhysicalFileProvider[] files;

    private GameHost(WebApplication server, PhysicalFileProvider[] files)
    {
        this.server = server;
        this.files = files;
    }

    internal static bool IsGameUrl(string value) => Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
        uri.Scheme == Home.Scheme && uri.Host == Home.Host && uri.Port == Port;

    internal static async Task<GameHost> StartAsync(string addOn, string baseAssets, string mediaDir, CancellationToken token)
    {
        var dist = Path.Combine(addOn, "viewer", "dist");
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { Args = [], ContentRootPath = dist });
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(options => options.Listen(IPAddress.Loopback, Port));
        var server = builder.Build();
        var providers = new List<PhysicalFileProvider>
        {
            new(dist),
            new(Path.Combine(addOn, "Update")),
        };
        if (Directory.Exists(mediaDir)) providers.Add(new(mediaDir));
        providers.Add(new(baseAssets));
        var files = providers.ToArray();
        var host = new GameHost(server, files);
        try
        {
            var types = new FileExtensionContentTypeProvider();
            types.Mappings[".fnt"] = "application/xml";
            types.Mappings[".moc3"] = "application/octet-stream";
            server.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files[0] });
            foreach (var provider in files)
            {
                server.UseStaticFiles(new StaticFileOptions
                {
                    FileProvider = provider,
                    ContentTypeProvider = types,
                    ServeUnknownFileTypes = true,
                    OnPrepareResponse = context =>
                    {
                        var path = context.Context.Request.Path.Value ?? "";
                        var immutable = ImmutablePrefixes.Any(p => path.StartsWith(p, StringComparison.OrdinalIgnoreCase));
                        context.Context.Response.Headers.CacheControl = immutable ? "public, max-age=86400" : "no-cache";
                    },
                });
            }
            await server.StartAsync(token);
            return host;
        }
        catch (Exception ex) when (ex is IOException or System.Net.Sockets.SocketException)
        {
            await host.DisposeAsync();
            throw new InvalidOperationException(
                $"Could not start the local game server on port {Port}. Close any other running instance or free port {Port} and try again.",
                ex);
        }
        catch
        {
            await host.DisposeAsync();
            throw;
        }
    }

    public async ValueTask DisposeAsync()
    {
        try { await server.DisposeAsync(); }
        finally { foreach (var provider in files) provider.Dispose(); }
    }
}
