using System.Diagnostics;
using System.Globalization;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ReZeroSetup;

static class Program
{
    internal const string Title = "Re:Zero Lost in Memories — ReCollectioN";

    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        var root = AppContext.BaseDirectory;
        var identity = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(root.ToUpperInvariant())))[..16];
        var mutexName = @"Local\ReZeroSetup-" + identity;
        var restarted = args.Contains("--restarted");
        Mutex? mutex = null;
        var firstInstance = false;
        var attempts = restarted ? 50 : 1;
        for (var i = 0; i < attempts; i++)
        {
            mutex = new Mutex(true, mutexName, out firstInstance);
            if (firstInstance) break;
            mutex.Dispose();
            mutex = null;
            if (i + 1 < attempts) Thread.Sleep(100);
        }
        if (!firstInstance || mutex is null) return;

        var released = false;
        void ReleaseMutex()
        {
            if (released) return;
            released = true;
            try { mutex.ReleaseMutex(); } catch (ApplicationException) { }
            mutex.Dispose();
        }

        Installer.CleanupOldExecutable();
        try
        {
            using var icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath ?? Application.ExecutablePath);
            using var window = new SetupWindow(new Installer(root), root, ReleaseMutex) { Icon = icon };
            try { Application.Run(window); }
            finally { window.StopGameAsync().GetAwaiter().GetResult(); }
        }
        finally
        {
            ReleaseMutex();
        }
    }
}

sealed class SetupWindow : Form
{
    private static readonly JsonSerializerOptions PacketOptions = new(JsonSerializerDefaults.Web);
    private static readonly string[] Languages = ["en", "ru", "ja", "es", "fr", "pt", "vi"];
    private const string SetupOrigin = "https://recollection.invalid/startup.html";
    private const string SetupBgOrigin = "https://recollection.invalid/bg.jpg";
    private const string SetupBgmOrigin = "https://recollection.invalid/bgm.ogg";
    private const string ReleasesUrl = "https://github.com/Jokerister/ReCollectioN/releases";
    private readonly Installer installer;
    private readonly string root;
    private readonly Action releaseMutex;
    private readonly string languagePath;
    private readonly string musicPath;
    private readonly WebView2 web = new()
    {
        Dock = DockStyle.Fill,
        DefaultBackgroundColor = Color.FromArgb(12, 9, 22),
    };
    private readonly CancellationTokenSource lifetime = new();
    private CancellationTokenSource? activeInstall;
    private AvailableFeed? feed;
    private InstallState state = new();
    private GameHost? game;
    private string language;
    private bool musicMuted;
    private string status = "checking";
    private string? error;
    private Transfer? transfer;
    private bool checking;
    private bool opening;
    private bool playing;
    private bool fullscreen;
    private bool closeAfterCancel;
    private string? cachedBgmPath;
    private byte[]? cachedBgmBytes;
    private DateTime cachedBgmWriteUtc;
    private long cachedBgmLength;
    private Rectangle windowedBounds;
    private FormWindowState windowedState;

    internal SetupWindow(Installer installer, string root, Action releaseMutex)
    {
        this.installer = installer;
        this.root = root;
        this.releaseMutex = releaseMutex;
        languagePath = Path.Combine(root, "Local", "language.txt");
        musicPath = Path.Combine(root, "Local", "music.txt");
        language = LoadLanguage();
        musicMuted = LoadMusicMuted();
        Text = Program.Title;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1000, 700);
        MinimumSize = new Size(420, 440);
        BackColor = web.DefaultBackgroundColor;
        Controls.Add(web);
        Shown += async (_, _) => await InitializeAsync();
        FormClosing += (_, args) =>
        {
            if (activeInstall is not null)
            {
                closeAfterCancel = true;
                activeInstall.Cancel();
                args.Cancel = true;
                return;
            }
            lifetime.Cancel();
        };
    }

    private string LoadLanguage()
    {
        try
        {
            if (File.Exists(languagePath))
            {
                var saved = File.ReadAllText(languagePath).Trim();
                if (Languages.Contains(saved)) return saved;
            }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        var system = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
        return Languages.Contains(system) ? system : "en";
    }

    private bool LoadMusicMuted()
    {
        try
        {
            if (File.Exists(musicPath))
                return File.ReadAllText(musicPath).Trim().Equals("off", StringComparison.OrdinalIgnoreCase);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return false;
    }

    private void SetMusicMuted(bool muted)
    {
        musicMuted = muted;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(musicPath)!);
            File.WriteAllText(musicPath, muted ? "off" : "on");
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        Send();
    }

    private void SetLanguage(string value)
    {
        if (!Languages.Contains(value)) return;
        language = value;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(languagePath)!);
            File.WriteAllText(languagePath, value);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        Send();
    }

    private async Task InitializeAsync()
    {
        try
        {
            var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required")
            {
                Language = language,
            };
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: installer.ProfilePath, options: options);
            await web.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var core = web.CoreWebView2;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDefaultScriptDialogsEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.NavigationStarting += (_, args) =>
                args.Cancel = playing ? !GameHost.IsGameUrl(args.Uri) : args.Uri != SetupOrigin;
            core.FrameNavigationStarting += (_, args) => args.Cancel = true;
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.NavigationCompleted += (_, _) => { if (playing) PublishFullscreen(); };
            core.WebMessageReceived += async (_, args) => await ReceiveAsync(args);

            await core.AddScriptToExecuteOnDocumentCreatedAsync($$"""
                if (window === window.top && location.origin === '{{GameHost.Home.GetLeftPart(UriPartial.Authority)}}') {
                  const channel = window.chrome.webview;
                  let fullscreen = true;
                  channel.addEventListener('message', ({ data }) => {
                    if (typeof data.fullscreen !== 'boolean') return;
                    fullscreen = data.fullscreen;
                    window.dispatchEvent(new Event('rezelos-display-change'));
                  });
                  window.rezelosDesktop = Object.freeze({
                    get fullscreen() { return fullscreen; },
                    toggleFullscreen() { channel.postMessage('toggle-fullscreen'); },
                    close() { channel.postMessage('close-game'); }
                  });
                  window.addEventListener('DOMContentLoaded', () => {
                    document.title = 'Re:Zero Lost in Memories — ReCollectioN';
                  }, { once: true });
                }
                """);
            var assembly = Assembly.GetExecutingAssembly();
            using var resource = assembly.GetManifestResourceStream("ReCollectioN.Startup.html")
                ?? throw new InvalidOperationException("Startup page not found.");
            using var markup = new MemoryStream();
            await resource.CopyToAsync(markup);
            var page = markup.ToArray();

            core.AddWebResourceRequestedFilter(
                SetupOrigin, CoreWebView2WebResourceContext.Document, CoreWebView2WebResourceRequestSourceKinds.Document);
            core.AddWebResourceRequestedFilter(
                SetupBgOrigin + "*", CoreWebView2WebResourceContext.Image, CoreWebView2WebResourceRequestSourceKinds.All);
            core.AddWebResourceRequestedFilter(
                SetupBgmOrigin + "*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (_, args) =>
            {
                var reqUri = args.Request.Uri;
                var qIdx = reqUri.IndexOf('?');
                var baseReqUri = qIdx >= 0 ? reqUri[..qIdx] : reqUri;
                var method = args.Request.Method;
                var isHead = method == "HEAD";
                if (method != "GET" && !isHead) return;
                if (baseReqUri == SetupOrigin)
                {
                    args.Response = environment.CreateWebResourceResponse(
                        isHead ? Stream.Null : new MemoryStream(page, writable: false),
                        200, "OK", $"Content-Type: text/html; charset=utf-8\r\nContent-Length: {page.Length}");
                }
                else if (baseReqUri == SetupBgOrigin)
                {
                    var bgPath = installer.GetBaseBackgroundPath(state);
                    if (bgPath is not null)
                    {
                        try
                        {
                            var bgBytes = File.ReadAllBytes(bgPath);
                            args.Response = environment.CreateWebResourceResponse(
                                isHead ? Stream.Null : new MemoryStream(bgBytes, writable: false),
                                200, "OK", $"Content-Type: image/png\r\nCache-Control: no-cache\r\nContent-Length: {bgBytes.Length}");
                            return;
                        }
                        catch (IOException) { }
                        catch (UnauthorizedAccessException) { }
                    }
                    args.Response = environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Length: 0");
                }
                else if (baseReqUri == SetupBgmOrigin)
                {
                    var bgmPath = installer.GetBaseBgmPath(state);
                    byte[]? bgmBytes = null;
                    if (bgmPath is not null)
                    {
                        try
                        {
                            var info = new FileInfo(bgmPath);
                            if (info.Exists && cachedBgmPath == bgmPath && cachedBgmBytes is not null &&
                                cachedBgmWriteUtc == info.LastWriteTimeUtc && cachedBgmLength == info.Length)
                            {
                                bgmBytes = cachedBgmBytes;
                            }
                            else if (info.Exists)
                            {
                                bgmBytes = File.ReadAllBytes(bgmPath);
                                cachedBgmPath = bgmPath;
                                cachedBgmBytes = bgmBytes;
                                cachedBgmWriteUtc = info.LastWriteTimeUtc;
                                cachedBgmLength = info.Length;
                            }
                        }
                        catch (IOException) { }
                        catch (UnauthorizedAccessException) { }
                    }
                    if (bgmBytes is null)
                    {
                        args.Response = environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Length: 0");
                        return;
                    }
                    if (args.Request.Headers.Contains("Range"))
                    {
                        var range = args.Request.Headers.GetHeader("Range").Trim();
                        if (!range.Contains(','))
                        {
                            var valid = false;
                            int start = 0, end = bgmBytes.Length - 1;
                            if (range.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase) && bgmBytes.Length > 0)
                            {
                                var spec = range[6..].Trim();
                                var dash = spec.IndexOf('-');
                                if (dash >= 0)
                                {
                                    var startPart = spec[..dash].Trim();
                                    var endPart = spec[(dash + 1)..].Trim();
                                    if (startPart.Length > 0 && int.TryParse(startPart, out start) && start >= 0 && start < bgmBytes.Length)
                                    {
                                        if (endPart.Length == 0) { end = bgmBytes.Length - 1; valid = true; }
                                        else if (int.TryParse(endPart, out var parsedEnd) && parsedEnd >= start) { end = Math.Min(parsedEnd, bgmBytes.Length - 1); valid = true; }
                                    }
                                    else if (startPart.Length == 0 && endPart.Length > 0 && int.TryParse(endPart, out var suffix) && suffix > 0)
                                    {
                                        start = Math.Max(0, bgmBytes.Length - suffix);
                                        end = bgmBytes.Length - 1;
                                        valid = true;
                                    }
                                }
                            }
                            if (!valid)
                            {
                                args.Response = environment.CreateWebResourceResponse(
                                    Stream.Null, 416, "Range Not Satisfiable",
                                    $"Content-Range: bytes */{bgmBytes.Length}\r\nContent-Length: 0");
                                return;
                            }
                            var len = end - start + 1;
                            args.Response = environment.CreateWebResourceResponse(
                                isHead ? Stream.Null : new MemoryStream(bgmBytes, start, len, writable: false),
                                206, "Partial Content",
                                $"Content-Type: audio/ogg\r\nCache-Control: no-cache\r\nAccept-Ranges: bytes\r\nContent-Range: bytes {start}-{end}/{bgmBytes.Length}\r\nContent-Length: {len}");
                            return;
                        }
                    }
                    args.Response = environment.CreateWebResourceResponse(
                        isHead ? Stream.Null : new MemoryStream(bgmBytes, writable: false),
                        200, "OK",
                        $"Content-Type: audio/ogg\r\nCache-Control: no-cache\r\nAccept-Ranges: bytes\r\nContent-Length: {bgmBytes.Length}");
                }
            };
            core.Navigate(SetupOrigin);
        }
        catch (Exception cause)
        {
            if (IsDisposed) return;
            var message = language switch
            {
                "ru" => "Не удалось открыть экран запуска. Проверьте, установлен ли Microsoft Edge WebView2 Runtime.",
                "ja" => "起動画面を開けません。Microsoft Edge WebView2 Runtime を確認してください。",
                "es" => "No se pudo abrir la pantalla de inicio. Verifica que Microsoft Edge WebView2 Runtime esté instalado.",
                "fr" => "Impossible d'ouvrir l'écran de lancement. Vérifiez que Microsoft Edge WebView2 Runtime est installé.",
                "pt" => "Não foi possível abrir a tela de inicialização. Verifique se o Microsoft Edge WebView2 Runtime está instalado.",
                "vi" => "Không thể mở màn hình khởi động. Vui lòng kiểm tra xem Microsoft Edge WebView2 Runtime đã được cài đặt chưa.",
                _ => "The launch screen could not open. Check that Microsoft Edge WebView2 Runtime is installed.",
            };
            MessageBox.Show(this, message + "\n\n" + cause.Message, Program.Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private async Task ReceiveAsync(CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (IsDisposed) return;
        string action;
        try { action = args.TryGetWebMessageAsString(); }
        catch (ArgumentException) { return; }
        if (playing)
        {
            if (!GameHost.IsGameUrl(args.Source)) return;
            if (action == "toggle-fullscreen") SetFullscreen(!fullscreen);
            if (action == "close-game") Close();
            return;
        }

        if (args.Source != SetupOrigin || web.CoreWebView2.Source != SetupOrigin) return;
        switch (action)
        {
            case "ready":
            case "check": await CheckAsync(); break;
            case "choose" when activeInstall is null && !opening: SelectBase(); break;
            case "install": await InstallAsync(); break;
            case "install-hd": await InstallHdMoviesAsync(); break;
            case "cancel": activeInstall?.Cancel(); break;
            case "play": await PlayAsync(); break;
            case "open-releases": OpenReleasesPage(); break;
            case "toggle-music": SetMusicMuted(!musicMuted); break;
            case "lang:en":
            case "lang:ru":
            case "lang:es":
            case "lang:fr":
            case "lang:pt":
            case "lang:vi":
            case "lang:ja": SetLanguage(action[5..]); break;
        }
    }

    private static void OpenReleasesPage()
    {
        try { Process.Start(new ProcessStartInfo(ReleasesUrl) { UseShellExecute = true }); }
        catch { }
    }

    private async Task CheckAsync()
    {
        if (checking || activeInstall is not null || opening) return;
        checking = true;
        SetStatus("checking");
        try
        {
            state = installer.ReadState();
            Send();
            feed = await installer.CheckAsync(lifetime.Token);
            status = "idle";
        }
        catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { }
        catch (Exception cause) { SetStatus("checkError", cause.Message); }
        finally
        {
            checking = false;
            Send();
        }
    }

    private void SelectBase()
    {
        using var dialog = new FolderBrowserDialog
        {
            Description = language switch
            {
                "ru" => "Выберите папку распакованной игры",
                "ja" => "展開済みのゲームフォルダーを選択",
                _ => "Select the extracted game folder",
            },
            UseDescriptionForTitle = true, ShowNewFolderButton = false,
        };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        try
        {
            state = installer.SelectBase(dialog.SelectedPath);
            SetStatus("idle");
        }
        catch (Exception cause) { SetStatus("folderError", cause.Message); }
    }

    private async Task InstallAsync()
    {
        if (feed is not { } available || checking || activeInstall is not null || opening) return;
        using var operation = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        activeInstall = operation;
        SetStatus("preparing");
        try
        {
            var progress = new Progress<Transfer>(item =>
            {
                if (activeInstall != operation) return;
                transfer = item;
                Send();
            });
            var plan = installer.Plan(state, available.Data);
            if (plan.Launcher)
            {
                var exePath = await installer.UpdateLauncherAsync(available, progress, operation.Token);
                SetStatus("restarting");
                var startInfo = new ProcessStartInfo(exePath, "--restarted")
                {
                    UseShellExecute = true,
                    WorkingDirectory = root,
                };
                for (var attempt = 0; ; attempt++)
                {
                    try
                    {
                        Process.Start(startInfo);
                        break;
                    }
                    catch (Exception ex) when (attempt < 4 && (ex is System.ComponentModel.Win32Exception || ex is IOException))
                    {
                        await Task.Delay(150, operation.Token);
                    }
                }
                releaseMutex();
                closeAfterCancel = false;
                activeInstall = null;
                Close();
                return;
            }
            state = await installer.InstallAsync(available, progress, operation.Token);
            SetStatus("idle");
        }
        catch (OperationCanceledException) { SetStatus("cancelled"); }
        catch (Exception cause) { SetStatus("installError", cause.Message); }
        finally
        {
            activeInstall = null;
            transfer = null;
            if (closeAfterCancel) Close();
            else Send();
        }
    }

    private async Task InstallHdMoviesAsync()
    {
        if (feed is not { } available || available.Data.Base.HdMovies is null || checking || activeInstall is not null || opening) return;
        using var operation = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        activeInstall = operation;
        SetStatus("preparing");
        try
        {
            var progress = new Progress<Transfer>(item =>
            {
                if (activeInstall != operation) return;
                transfer = item;
                Send();
            });
            await installer.InstallHdMoviesAsync(available, progress, operation.Token);
            SetStatus("idle");
        }
        catch (OperationCanceledException) { SetStatus("cancelled"); }
        catch (Exception cause) { SetStatus("installError", cause.Message); }
        finally
        {
            activeInstall = null;
            transfer = null;
            if (closeAfterCancel) Close();
            else Send();
        }
    }

    private async Task PlayAsync()
    {
        if (opening || activeInstall is not null || !installer.CanPlay(state)) return;
        opening = true;
        SetStatus("opening");
        try
        {
            var paths = installer.GetGamePaths(state);
            game = await GameHost.StartAsync(paths.AddOn, paths.BaseAssets, paths.MediaDirectory, lifetime.Token);
            lifetime.Token.ThrowIfCancellationRequested();

            // The document-start game bridge uses the last selected locale, while existing game settings retain priority.
            var preferred = JsonSerializer.Serialize(language);
            await web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync($$"""
                if (window === window.top && location.origin === '{{GameHost.Home.GetLeftPart(UriPartial.Authority)}}') {
                  try {
                    const key = 'rezelos.settings';
                    const settings = JSON.parse(localStorage.getItem(key) || '{}') || {};
                    if (!['en', 'ru', 'ja', 'es', 'fr', 'pt', 'vi'].includes(settings.lang))
                      localStorage.setItem(key, JSON.stringify({ ...settings, lang: {{preferred}} }));
                  } catch {}
                }
                """);
            cachedBgmBytes = null;
            cachedBgmPath = null;
            SetFullscreen(true);
            playing = true;
            web.CoreWebView2.Navigate(GameHost.Home.AbsoluteUri);
            web.Focus();
        }
        catch (OperationCanceledException) when (lifetime.IsCancellationRequested)
        {
            playing = false;
            SetFullscreen(false);
        }
        catch (Exception cause)
        {
            playing = false;
            SetFullscreen(false);
            if (game is not null) await StopGameAsync();
            SetStatus("playError", cause.Message);
        }
        finally
        {
            opening = false;
            Send();
        }
    }

    private void SetStatus(string value, string? detail = null)
    {
        status = value;
        error = detail;
        transfer = null;
        Send();
    }

    private void Send()
    {
        if (IsDisposed || playing || web.CoreWebView2 is not { Source: SetupOrigin } core) return;
        var plan = feed is null ? null : installer.Plan(state, feed.Data);
        var canPlay = installer.CanPlay(state);
        core.PostWebMessageAsJson(JsonSerializer.Serialize(new
        {
            language, musicMuted, status, error, transfer, checking, opening, busy = activeInstall is not null,
            hasBg = installer.GetBaseBackgroundPath(state) is not null,
            hasBgm = installer.GetBaseBgmPath(state) is not null,
            offline = feed?.Notice is not null,
            baseVersion = state.BaseVersion,
            hasLocalBase = state.BaseAssets is not null && state.BaseVersion is null,
            addOnVersion = state.AddOnVersion,
            launcherVersion = Installer.CurrentLauncherVersion,
            baseAvailable = feed?.Data.Base.Version,
            addOnAvailable = feed?.Data.AddOn.Version,
            launcherAvailable = feed?.Data.Launcher?.Version,
            launcherUpdate = plan?.Launcher ?? false,
            canPlay = canPlay && activeInstall is null && !opening,
            canInstall = (plan is { Base: true } or { AddOn: true } or { Launcher: true }) && !checking && activeInstall is null && !opening,
            packageBytes = plan?.Bytes ?? 0L,
            hasHdMovies = installer.HasHdMovies(),
            hdMoviesAvailable = feed?.Data.Base.HdMovies?.Version,
            hdMoviesSize = feed?.Data.Base.HdMovies?.Size ?? 0L,
            canInstallHd = feed?.Data.Base.HdMovies is { } hd && canPlay && !installer.HasHdMovies(hd.Version) && !checking && activeInstall is null && !opening,
            serverNotice = feed?.Data.Notice,
        }, PacketOptions));
    }

    private void SetFullscreen(bool enabled)
    {
        if (fullscreen == enabled) return;
        if (enabled)
        {
            var display = Screen.FromControl(this).Bounds;
            windowedState = WindowState;
            windowedBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = display;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = windowedBounds;
            WindowState = windowedState;
        }
        fullscreen = enabled;
        PublishFullscreen();
    }

    private void PublishFullscreen()
    {
        if (web.CoreWebView2 is { } core && GameHost.IsGameUrl(core.Source))
            core.PostWebMessageAsJson(fullscreen ? "{\"fullscreen\":true}" : "{\"fullscreen\":false}");
    }

    internal async Task StopGameAsync()
    {
        var host = game;
        game = null;
        if (host is not null) await host.DisposeAsync();
    }
}
