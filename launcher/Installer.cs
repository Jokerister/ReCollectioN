using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;

namespace ReZeroSetup;

internal sealed record Artifact(string Name, string Url, long Size, string Sha256);
internal sealed record HdMoviesArtifact(string Version, string Name, string Url, long Size, string Sha256)
{
    internal Artifact ToArtifact() => new(Name, Url, Size, Sha256);
}
internal sealed record BaseRelease(string Version, Artifact[] Parts, Artifact? Opening = null, HdMoviesArtifact? HdMovies = null);
internal sealed record AddOnRelease(string Version, Artifact Archive);
internal sealed record LauncherRelease(string Version, Artifact Archive);
internal sealed record FeedNotice(string? Id = null, string? Platform = null, string? En = null, string? Ru = null, string? Ja = null, string? Es = null, string? Fr = null, string? Pt = null, string? Vi = null);
internal sealed record Feed(BaseRelease Base, AddOnRelease AddOn, LauncherRelease? Launcher = null, string? UpdateUrl = null, FeedNotice? Notice = null);
internal sealed record AvailableFeed(Feed Data, Uri Location, string? Notice = null);
internal sealed record InstallState(string? BaseAssets = null, string? BaseVersion = null, string? AddOnVersion = null);
internal sealed record InstallPlan(bool Base, bool AddOn, bool Launcher, long Bytes);
internal sealed record Transfer(string Phase, string? Name = null, long Current = 0, long Total = 0);

internal sealed class Installer
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    private static readonly HttpClient Http = new() { Timeout = Timeout.InfiniteTimeSpan };
    private readonly string root;
    private readonly string storage;
    private string StateFile => Path.Combine(storage, "installed.json");

    static Installer()
    {
        Http.DefaultRequestHeaders.UserAgent.ParseAdd("ReCollectioN-Launcher/1.0");
    }

    internal Installer(string root)
    {
        this.root = Path.GetFullPath(root);
        storage = Path.Combine(this.root, "Local");
    }

    internal static string CurrentLauncherVersion
    {
        get
        {
            var v = Assembly.GetExecutingAssembly().GetName().Version;
            return v is null ? "0.0.0" : $"{v.Major}.{v.Minor}.{Math.Max(0, v.Build)}";
        }
    }

    internal InstallState ReadState()
    {
        if (!File.Exists(StateFile)) return new();
        try { return JsonSerializer.Deserialize<InstallState>(File.ReadAllBytes(StateFile), JsonOptions) ?? new(); }
        catch (Exception e) when (e is JsonException or IOException) { return new(); }
    }

    internal async Task<AvailableFeed> CheckAsync(CancellationToken token)
    {
        var local = new Uri(Path.Combine(root, "feed.json"));
        var config = Path.Combine(root, "update-url.txt");
        if (File.Exists(config))
        {
            try
            {
                var uri = new Uri((await File.ReadAllTextAsync(config, token)).Trim(), UriKind.Absolute);
                ValidateNetworkUri(uri);
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
                deadline.CancelAfter(TimeSpan.FromSeconds(8));
                var result = await ReadFeedAsync(uri, deadline.Token);
                if (!string.IsNullOrWhiteSpace(result.Data.UpdateUrl))
                {
                    var migrated = new Uri(result.Data.UpdateUrl.Trim(), UriKind.Absolute);
                    ValidateNetworkUri(migrated);
                    if (!string.Equals(migrated.AbsoluteUri, uri.AbsoluteUri, StringComparison.OrdinalIgnoreCase))
                    {
                        try
                        {
                            var migratedFeed = await ReadFeedAsync(migrated, deadline.Token);
                            var temp = config + ".new";
                            await File.WriteAllTextAsync(temp, migrated.AbsoluteUri + "\n", token);
                            File.Move(temp, config, overwrite: true);
                            return migratedFeed;
                        }
                        catch (Exception e) when (!token.IsCancellationRequested &&
                            e is IOException or UnauthorizedAccessException or HttpRequestException or JsonException or InvalidOperationException or UriFormatException or OperationCanceledException)
                        {
                            return result;
                        }
                    }
                }
                return result;
            }
            catch (Exception e) when (!token.IsCancellationRequested &&
                e is IOException or UnauthorizedAccessException or HttpRequestException or JsonException or InvalidOperationException or UriFormatException or OperationCanceledException)
            {
                var fallback = await ReadFeedAsync(local, token);
                return fallback with { Notice = "The update server is unavailable. Using the bundled catalog." };
            }
        }
        return await ReadFeedAsync(local, token);
    }

    private static async Task<AvailableFeed> ReadFeedAsync(Uri uri, CancellationToken token)
    {
        var bytes = uri.IsFile
            ? await File.ReadAllBytesAsync(uri.LocalPath, token)
            : await Http.GetByteArrayAsync(uri, token);
        var feed = JsonSerializer.Deserialize<Feed>(bytes, JsonOptions)
            ?? throw new InvalidOperationException("The release catalog is empty.");
        if (feed.Base?.Parts is not { Length: > 0 } || feed.AddOn?.Archive is null)
            throw new InvalidOperationException("The release catalog is missing installation files.");
        ValidateVersion(feed.Base.Version);
        ValidateVersion(feed.AddOn.Version);

        var first = feed.Base.Parts[0].Name;
        if (first is null || !first.EndsWith(".7z.001", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The first base archive volume must end with .7z.001.");
        var stem = first[..^3];
        for (var i = 0; i < feed.Base.Parts.Length; i++)
        {
            var part = feed.Base.Parts[i];
            if (part.Name != $"{stem}{i + 1:000}") throw new InvalidOperationException("The archive volumes are out of order.");
            ValidateArtifact(uri, part);
        }
        ValidateArtifact(uri, feed.AddOn.Archive);
        if (feed.Base.Opening is { } opening)
            ValidateArtifact(uri, opening);
        if (feed.Base.HdMovies is { } hd)
        {
            if (string.IsNullOrWhiteSpace(hd.Version) || hd.Version.Length > 16 ||
                !hd.Version.All(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '-' or '_'))
                throw new InvalidOperationException("The release catalog contains an invalid HD video version.");
            ValidateArtifact(uri, hd.ToArtifact());
        }
        if (feed.Launcher is { } launcher)
        {
            ValidateVersion(launcher.Version);
            ValidateArtifact(uri, launcher.Archive);
        }
        if (!string.IsNullOrWhiteSpace(feed.UpdateUrl))
            ValidateNetworkUri(new Uri(feed.UpdateUrl.Trim(), UriKind.Absolute));
        return new(feed, uri);
    }

    private static void ValidateVersion(string version)
    {
        if (version is null || !Version.TryParse(version, out var parsed) || parsed.ToString() != version)
            throw new InvalidOperationException("The release catalog contains an invalid version.");
    }

    private static void ValidateArtifact(Uri feed, Artifact artifact)
    {
        if (string.IsNullOrWhiteSpace(artifact.Name) || artifact.Name != Path.GetFileName(artifact.Name) ||
            artifact.Name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || artifact.Name is "." or ".." ||
            artifact.Size <= 0 || artifact.Sha256 is null || artifact.Sha256.Length != 64 ||
            !artifact.Sha256.All(Uri.IsHexDigit) || string.IsNullOrWhiteSpace(artifact.Url))
            throw new InvalidOperationException("The release catalog contains an invalid file entry.");
        ResolveArtifact(feed, artifact);
    }

    private static Uri ResolveArtifact(Uri feed, Artifact artifact)
    {
        var uri = new Uri(feed, artifact.Url);
        if (!uri.IsFile)
        {
            ValidateNetworkUri(uri);
            return uri;
        }
        var feedDir = Path.TrimEndingDirectorySeparator(Path.GetDirectoryName(Path.GetFullPath(feed.LocalPath))!) + Path.DirectorySeparatorChar;
        if (!feed.IsFile || !Path.GetFullPath(uri.LocalPath).StartsWith(feedDir, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The local package is outside the catalog folder.");
        return uri;
    }

    private static void ValidateNetworkUri(Uri uri)
    {
        if (uri.Scheme != Uri.UriSchemeHttps && !(uri.IsLoopback && uri.Scheme == Uri.UriSchemeHttp))
            throw new InvalidOperationException("Downloads require HTTPS.");
    }

    internal bool CanPlay(InstallState state) =>
        state.BaseAssets is { } assets && ValidBase(assets) &&
        state.AddOnVersion is { } version && Version.TryParse(version, out _) && ValidAddOn(AddOnDirectory(version));

    internal InstallPlan Plan(InstallState state, Feed feed)
    {
        var needBase = state.BaseAssets is null || !ValidBase(state.BaseAssets) ||
            state.BaseVersion is { } version && Newer(feed.Base.Version, version);
        var needAddOn = state.AddOnVersion is not { } installed || !Version.TryParse(installed, out _) ||
            !ValidAddOn(AddOnDirectory(installed)) || Newer(feed.AddOn.Version, installed);
        var needLauncher = feed.Launcher is { } launcher && Newer(launcher.Version, CurrentLauncherVersion);
        return new(needBase, needAddOn, needLauncher,
            (needBase ? feed.Base.Parts.Sum(part => part.Size) : 0L) +
            (needAddOn ? feed.AddOn.Archive.Size : 0L) +
            ((needBase || needAddOn) && feed.Base.Opening is { } opening && !File.Exists(OpeningVideoPath) ? opening.Size : 0L) +
            (needLauncher ? feed.Launcher!.Archive.Size : 0L));
    }

    private static bool Newer(string candidate, string installed) =>
        !Version.TryParse(installed, out var version) || Version.Parse(candidate) > version;

    internal InstallState SelectBase(string folder)
    {
        var assets = LocateBase(Path.GetFullPath(folder))
            ?? throw new InvalidOperationException("Choose a folder containing viewer/public, or select the public folder itself.");
        var state = ReadState() with { BaseAssets = assets, BaseVersion = null };
        WriteState(state);
        return state;
    }

    private static string? LocateBase(string root)
    {
        static IEnumerable<string> Layouts(string path) =>
            [Path.Combine(path, "viewer", "public"), Path.Combine(path, "public"), path];
        if (!Directory.Exists(root)) return null;
        return Layouts(root).Concat(Directory.EnumerateDirectories(root).SelectMany(Layouts))
            .FirstOrDefault(ValidBase);
    }

    private static bool ValidBase(string directory) =>
        File.Exists(Path.Combine(directory, "data", "index.json")) &&
        File.Exists(Path.Combine(directory, "ui", "sprites.json")) &&
        File.Exists(Path.Combine(directory, "lib", "live2dcubismcore.min.js")) &&
        File.Exists(Path.Combine(directory, "live2d", "index.json"));

    private static bool ValidAddOn(string directory) =>
        File.Exists(Path.Combine(directory, "viewer", "dist", "index.html")) &&
        File.Exists(Path.Combine(directory, "Update", "i18n", "manifest.json"));

    private string AddOnDirectory(string version) => Path.Combine(storage, "AddOn", version);

    private void WriteState(InstallState state)
    {
        Directory.CreateDirectory(storage);
        var temp = StateFile + ".new";
        File.WriteAllBytes(temp, JsonSerializer.SerializeToUtf8Bytes(state, JsonOptions));
        File.Move(temp, StateFile, overwrite: true);
    }

    internal string ProfilePath => Path.Combine(storage, "Profile");
    internal string MediaDirectory => Path.Combine(storage, "Media");
    internal string OpeningVideoPath => Path.Combine(MediaDirectory, "movie", "opening.webm");
    internal string HdMoviesDirectory => Path.Combine(MediaDirectory, "movie-hd");

    internal bool HasHdMovies(string? expectedVersion = null)
    {
        if (!File.Exists(Path.Combine(HdMoviesDirectory, "index.json"))) return false;
        if (expectedVersion is null) return true;
        var marker = Path.Combine(HdMoviesDirectory, ".version");
        try { return File.Exists(marker) && File.ReadAllText(marker).Trim() == expectedVersion; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    internal string? GetBaseBackgroundPath(InstallState state)
    {
        if (state.BaseAssets is not { } assets || !ValidBase(assets)) return null;
        var path = Path.Combine(assets, "bg", "home_bg001a_memory.png");
        return File.Exists(path) ? path : null;
    }

    internal string? GetBaseBgmPath(InstallState state)
    {
        if (state.BaseAssets is not { } assets || !ValidBase(assets)) return null;
        var path = Path.Combine(assets, "bgm", "bgm_sim_title.ogg");
        return File.Exists(path) ? path : null;
    }

    internal (string AddOn, string BaseAssets, string MediaDirectory) GetGamePaths(InstallState state)
    {
        if (!CanPlay(state)) throw new InvalidOperationException("The game has not been installed.");
        return (AddOnDirectory(state.AddOnVersion!), state.BaseAssets!, MediaDirectory);
    }

    internal async Task<InstallState> InstallAsync(AvailableFeed available, IProgress<Transfer> progress, CancellationToken token)
    {
        var feed = available.Data;
        var state = ReadState();
        var plan = Plan(state, feed);
        if (plan.Base)
        {
            var destination = Path.Combine(storage, "Base", feed.Base.Version);
            var assets = LocateBase(destination);
            if (assets is null)
            {
                var sevenZip = Path.Combine(root, "Tools", "7-Zip", "7za.exe");
                if (!File.Exists(sevenZip)) throw new InvalidOperationException("The bundled 7-Zip command-line extractor is missing.");
                var volumes = Path.Combine(storage, "Downloads", "Base", feed.Base.Version);
                foreach (var part in feed.Base.Parts)
                    await DownloadAsync(available.Location, part, volumes, progress, token);
                progress.Report(new("extractBase"));
                await InstallDirectoryAsync(destination, async stage =>
                {
                    await Extract7ZipAsync(sevenZip, Path.Combine(volumes, feed.Base.Parts[0].Name), stage, token);
                    if (LocateBase(stage) is null) throw new InvalidOperationException("The extracted archive does not contain the required game files.");
                }, token);
                assets = LocateBase(destination);
                TryDeleteDirectory(volumes);
            }
            state = state with { BaseVersion = feed.Base.Version, BaseAssets = assets };
        }
        if (plan.AddOn)
        {
            var destination = AddOnDirectory(feed.AddOn.Version);
            if (!ValidAddOn(destination))
            {
                var dlDir = Path.Combine(storage, "Downloads", "AddOn", feed.AddOn.Version);
                var artifact = feed.AddOn.Archive;
                var archive = await DownloadAsync(available.Location, artifact, dlDir, progress, token);
                progress.Report(new("extractAddOn"));
                await InstallDirectoryAsync(destination, stage => Task.Run(() =>
                {
                    using var zip = ZipFile.OpenRead(archive);
                    foreach (var entry in zip.Entries)
                    {
                        token.ThrowIfCancellationRequested();
                        var path = Path.GetFullPath(Path.Combine(stage, entry.FullName));
                        if (!path.StartsWith(stage + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("An archive entry points outside the installation folder.");
                        if (entry.Name.Length == 0) Directory.CreateDirectory(path);
                        else
                        {
                            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                            entry.ExtractToFile(path);
                        }
                    }
                    if (!ValidAddOn(stage)) throw new InvalidOperationException("The add-on archive is incomplete.");
                }, token), token);
                TryDeleteDirectory(dlDir);
            }
            state = state with { AddOnVersion = feed.AddOn.Version };
        }
        await EnsureOpeningAsync(available, progress, token);
        token.ThrowIfCancellationRequested();
        if (!CanPlay(state)) throw new InvalidOperationException("The installation is incomplete.");
        WriteState(state);
        if (plan.Base && state.BaseVersion is { } activeBaseVer && state.BaseAssets is { } activeBaseAssets)
            CleanupOldManagedBases(activeBaseVer, activeBaseAssets);
        return state;
    }

    private void CleanupOldManagedBases(string activeVersion, string activeAssets)
    {
        var baseRoot = Path.GetFullPath(Path.Combine(storage, "Base"));
        if (!Directory.Exists(baseRoot)) return;
        var activeDir = Path.GetFullPath(Path.Combine(baseRoot, activeVersion));
        var activeAssetPath = Path.GetFullPath(activeAssets);
        foreach (var dir in Directory.EnumerateDirectories(baseRoot))
        {
            var resolved = Path.GetFullPath(dir);
            if (resolved.Equals(activeDir, StringComparison.OrdinalIgnoreCase)) continue;
            var prefix = Path.TrimEndingDirectorySeparator(resolved) + Path.DirectorySeparatorChar;
            if (activeAssetPath.Equals(resolved, StringComparison.OrdinalIgnoreCase) ||
                activeAssetPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
            TryDeleteDirectory(resolved);
        }
    }

    private async Task EnsureOpeningAsync(AvailableFeed available, IProgress<Transfer> progress, CancellationToken token)
    {
        if (available.Data.Base.Opening is not { } opening) return;
        if (File.Exists(OpeningVideoPath) && await MatchesAsync(OpeningVideoPath, opening, token)) return;

        var addOnRoot = Path.Combine(storage, "AddOn");
        if (Directory.Exists(addOnRoot))
        {
            foreach (var dir in Directory.EnumerateDirectories(addOnRoot))
            {
                token.ThrowIfCancellationRequested();
                var candidate = Path.Combine(dir, "Update", "movie", "opening.webm");
                if (!File.Exists(candidate) || !await MatchesAsync(candidate, opening, token)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(OpeningVideoPath)!);
                var temp = OpeningVideoPath + ".tmp";
                File.Copy(candidate, temp, overwrite: true);
                File.Move(temp, OpeningVideoPath, overwrite: true);
                return;
            }
        }

        try
        {
            await DownloadAsync(available.Location, opening, Path.GetDirectoryName(OpeningVideoPath)!, progress, token);
        }
        catch (Exception) when (!token.IsCancellationRequested)
        {
            // Optional external movie: allow installation to finish even if Archive.org is unreachable.
        }
    }

    internal async Task InstallHdMoviesAsync(AvailableFeed available, IProgress<Transfer> progress, CancellationToken token)
    {
        var hd = available.Data.Base.HdMovies ?? throw new InvalidOperationException("HD video pack is not available in the catalog.");
        if (HasHdMovies(hd.Version)) return;

        var dlFolder = Path.Combine(storage, "Downloads", "HdMovies", hd.Version);
        var archive = await DownloadAsync(available.Location, hd.ToArtifact(), dlFolder, progress, token);
        progress.Report(new("extractHd", hd.Name));

        await InstallDirectoryAsync(HdMoviesDirectory, stage => Task.Run(() =>
        {
            using var zip = ZipFile.OpenRead(archive);
            foreach (var entry in zip.Entries)
            {
                token.ThrowIfCancellationRequested();
                var fullName = entry.FullName.Replace('\\', '/');
                if (!fullName.StartsWith("movie-hd/", StringComparison.Ordinal))
                    throw new InvalidDataException("An archive entry points outside movie-hd/.");
                var rel = fullName["movie-hd/".Length..];
                if (string.IsNullOrEmpty(rel) || rel.EndsWith('/')) continue;
                var path = Path.GetFullPath(Path.Combine(stage, rel));
                if (!path.StartsWith(stage + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("An archive entry points outside the installation folder.");
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                entry.ExtractToFile(path);
            }
            if (!File.Exists(Path.Combine(stage, "index.json")))
                throw new InvalidOperationException("The HD video archive is missing index.json.");
            File.WriteAllText(Path.Combine(stage, ".version"), hd.Version + "\n");
        }, token), token);

        try { Directory.Delete(dlFolder, recursive: true); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }

        if (Directory.Exists(MediaDirectory))
        {
            foreach (var stale in Directory.EnumerateDirectories(MediaDirectory, "movie-hd.previous-*"))
            {
                try { Directory.Delete(stale, recursive: true); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }

    internal async Task<string> UpdateLauncherAsync(AvailableFeed available, IProgress<Transfer> progress, CancellationToken token)
    {
        var launcher = available.Data.Launcher ?? throw new InvalidOperationException("The launcher update package is missing.");
        var dlFolder = Path.Combine(storage, "Downloads", "Launcher", launcher.Version);
        var archive = await DownloadAsync(available.Location, launcher.Archive, dlFolder, progress, token);
        progress.Report(new("extractLauncher"));

        var stagingRoot = Path.GetFullPath(Path.Combine(storage, "Staging"));
        var stage = Path.Combine(stagingRoot, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        try
        {
            await Task.Run(() =>
            {
                using var zip = ZipFile.OpenRead(archive);
                foreach (var entry in zip.Entries)
                {
                    token.ThrowIfCancellationRequested();
                    var path = Path.GetFullPath(Path.Combine(stage, entry.FullName));
                    if (!path.StartsWith(stage + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("An archive entry points outside the staging folder.");
                    if (entry.Name.Length == 0) Directory.CreateDirectory(path);
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                        entry.ExtractToFile(path);
                    }
                }
            }, token);

            var stagedExe = Path.Combine(stage, "ReCollectioN.exe");
            if (!File.Exists(stagedExe) || new FileInfo(stagedExe).Length <= 0)
                throw new InvalidOperationException("The launcher update archive does not contain ReCollectioN.exe.");

            var currentExe = Environment.ProcessPath;
            if (string.IsNullOrWhiteSpace(currentExe))
                currentExe = Path.Combine(root, "ReCollectioN.exe");
            var backupExe = currentExe + ".old";

            File.Move(currentExe, backupExe, overwrite: true);
            try
            {
                File.Move(stagedExe, currentExe);
            }
            catch
            {
                if (!File.Exists(currentExe) && File.Exists(backupExe))
                    File.Move(backupExe, currentExe, overwrite: true);
                throw;
            }
            TryDeleteDirectory(dlFolder);
            return currentExe;
        }
        finally
        {
            if (Path.GetFullPath(stage).StartsWith(stagingRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                && Directory.Exists(stage))
            {
                TryDeleteDirectory(stage);
            }
        }
    }

    internal static void CleanupOldExecutable()
    {
        var currentExe = Environment.ProcessPath;
        if (string.IsNullOrWhiteSpace(currentExe)) return;
        var backupExe = currentExe + ".old";
        if (!File.Exists(backupExe)) return;
        for (var i = 0; i < 10; i++)
        {
            try
            {
                File.Delete(backupExe);
                return;
            }
            catch (IOException) { Thread.Sleep(150); }
            catch (UnauthorizedAccessException) { Thread.Sleep(150); }
        }
    }

    private async Task InstallDirectoryAsync(string destination, Func<string, Task> extract, CancellationToken token)
    {
        var stagingRoot = Path.GetFullPath(Path.Combine(storage, "Staging"));
        var stage = Path.Combine(stagingRoot, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        try
        {
            await extract(stage);
            token.ThrowIfCancellationRequested();
            Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            var resolved = Path.GetFullPath(destination);
            if (!resolved.StartsWith(storage + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("The installation folder is outside Local.");
            string? previous = null;
            if (Directory.Exists(destination))
            {
                previous = destination + ".previous-" + Guid.NewGuid().ToString("N");
                Directory.Move(destination, previous);
            }
            try { Directory.Move(stage, destination); }
            catch
            {
                if (previous is not null && !Directory.Exists(destination))
                    Directory.Move(previous, destination);
                throw;
            }
            if (previous is not null) TryDeleteDirectory(previous);
        }
        finally
        {
            if (Path.GetFullPath(stage).StartsWith(stagingRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                && Directory.Exists(stage))
            {
                TryDeleteDirectory(stage);
            }
        }
    }

    private static void TryDeleteDirectory(string path)
    {
        if (!Directory.Exists(path)) return;
        try { Directory.Delete(path, recursive: true); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private static async Task Extract7ZipAsync(string exe, string archive, string destination, CancellationToken token)
    {
        var info = new ProcessStartInfo(exe)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardError = true, WorkingDirectory = destination,
        };
        foreach (var arg in new[] { "x", archive, "-o" + destination, "-y", "-bso0", "-bsp0" })
            info.ArgumentList.Add(arg);
        using var proc = Process.Start(info) ?? throw new InvalidOperationException("Could not run 7-Zip.");
        var error = proc.StandardError.ReadToEndAsync();
        try { await proc.WaitForExitAsync(token); }
        catch (OperationCanceledException)
        {
            if (!proc.HasExited) proc.Kill(entireProcessTree: true);
            await proc.WaitForExitAsync();
            throw;
        }
        if (proc.ExitCode != 0) throw new InvalidOperationException($"7-Zip: {(await error).Trim()}");
    }

    private static async Task<string> DownloadAsync(Uri feed, Artifact part, string folder, IProgress<Transfer> progress, CancellationToken token)
    {
        Directory.CreateDirectory(folder);
        var filename = Path.Combine(folder, part.Name);
        var partial = filename + "." + part.Sha256[..12] + ".partial";
        if (File.Exists(filename) && await MatchesAsync(filename, part, token)) return filename;

        var uri = ResolveArtifact(feed, part);
        var offset = File.Exists(partial) ? new FileInfo(partial).Length : 0;
        if (offset > part.Size)
        {
            File.Delete(partial);
            offset = 0;
        }
        if (offset < part.Size)
        {
            if (uri.IsFile)
            {
                await using var input = File.OpenRead(uri.LocalPath);
                input.Seek(offset, SeekOrigin.Begin);
                await WriteDownloadAsync(input, partial, offset, part, progress, token);
            }
            else
            {
                using var request = new HttpRequestMessage(HttpMethod.Get, uri);
                if (offset > 0) request.Headers.Range = new RangeHeaderValue(offset, null);
                using var reqTimeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                reqTimeout.CancelAfter(TimeSpan.FromSeconds(35));
                HttpResponseMessage response;
                try { response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, reqTimeout.Token); }
                catch (OperationCanceledException ex) when (!token.IsCancellationRequested)
                {
                    throw new IOException("Download stalled while waiting for server response. Retry to resume.", ex);
                }
                using (response)
                {
                    response.EnsureSuccessStatusCode();
                    if (response.StatusCode == HttpStatusCode.PartialContent)
                    {
                        var range = response.Content.Headers.ContentRange;
                        if (range?.From != offset || range.Length != part.Size)
                            throw new IOException("The server returned an invalid byte range.");
                    }
                    else
                    {
                        offset = 0;
                    }
                    await using var input = await response.Content.ReadAsStreamAsync(token);
                    await WriteDownloadAsync(input, partial, offset, part, progress, token);
                }
            }
        }
        progress.Report(new("verify", part.Name));
        if (new FileInfo(partial).Length != part.Size)
            throw new IOException("The download was interrupted. Select Install or Update to resume.");
        if (!await MatchesAsync(partial, part, token))
        {
            File.Delete(partial);
            throw new InvalidDataException($"The checksum for {part.Name} did not match. Retry to download it again.");
        }
        File.Move(partial, filename, overwrite: true);
        return filename;
    }

    private static async Task WriteDownloadAsync(Stream input, string partial, long offset, Artifact part, IProgress<Transfer> progress, CancellationToken token)
    {
        await using var output = new FileStream(partial, offset == 0 ? FileMode.Create : FileMode.Append,
            FileAccess.Write, FileShare.Read, 128 * 1024, useAsync: true);
        var buffer = new byte[128 * 1024];
        var lastReport = Stopwatch.StartNew();
        while (true)
        {
            using var readTimeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            readTimeout.CancelAfter(TimeSpan.FromSeconds(35));
            int count;
            try { count = await input.ReadAsync(buffer.AsMemory(), readTimeout.Token); }
            catch (OperationCanceledException ex) when (!token.IsCancellationRequested)
            {
                throw new IOException("Download stalled. Retry to resume.", ex);
            }
            if (count == 0) break;
            if (offset + count > part.Size) throw new InvalidDataException("The downloaded file is larger than specified in the release catalog.");
            await output.WriteAsync(buffer.AsMemory(0, count), token);
            offset += count;
            if (lastReport.ElapsedMilliseconds < 150 && offset != part.Size) continue;
            progress.Report(new("download", part.Name, offset, part.Size));
            lastReport.Restart();
        }
    }

    private static async Task<bool> MatchesAsync(string path, Artifact part, CancellationToken token)
    {
        if (new FileInfo(path).Length != part.Size) return false;
        await using var file = File.OpenRead(path);
        var hash = Convert.ToHexString(await SHA256.HashDataAsync(file, token));
        return hash.Equals(part.Sha256, StringComparison.OrdinalIgnoreCase);
    }
}
