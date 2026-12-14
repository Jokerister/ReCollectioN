package io.recollection.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.res.AssetManager;
import android.os.Build;
import android.content.Intent;
import android.graphics.Color;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import java.io.*;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;
import org.json.JSONException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private static final int PICK_BASE = 20;
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");
    private File base, addOns;
    private SharedPreferences prefs;
    private ViewerBundle viewerBundle;
    private boolean viewerBundleChecked;
    private boolean foreground;
    private static final String SETUP_HOST = "recollection.invalid";
    private static final String SETUP_URL = "https://" + SETUP_HOST + "/startup.html";
    private static final String VERSION = "0.2.7";
    private static final Pattern GAME_TRACE = Pattern.compile("RECOLLECTION_(?:VIEWER_READY|TAP|CONTEXT_LOST|CONTEXT_RESTORED|LINE [0-9]{1,9} [0-9]{1,9})");
    private WebView game, launcher;
    private JSONObject catalog;
    private boolean busy, checking, ready, canResume;
    private AlertDialog recoveryDialog;
    private long lastViewerError;
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
    private Runnable pendingProbe;
    private int nativeTouches;
    private String lastProbe;
    private String status, problem, progressText;
    private int progressPercent = -1;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        base = new File(getFilesDir(), "base");
        addOns = new File(getFilesDir(), "addons");
        BaseInstaller.recover(base);
        prefs = getSharedPreferences("install", MODE_PRIVATE);
        if (!VERSION.equals(prefs.getString("render_trace_version", ""))) {
            prefs.edit().putString("render_trace_version", VERSION).remove("render_trace").apply();
        }
        showLauncher();
    }

    private File installedAddOn() {
        String version = prefs.getString("addon", "");
        return version.matches("[0-9]+\\.[0-9]+\\.[0-9]+") ? new File(addOns, version) : null;
    }

    private void showLauncher() {
        launcher = new WebView(this);
        configure(launcher);
        launcher.setBackgroundColor(0xff0c0916);
        launcher.addJavascriptInterface(new LauncherBridge(), "ReCollectioNLauncher");
        launcher.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public void onPageFinished(WebView view, String url) {
                if (view == launcher && SETUP_URL.equals(url)) launcherReady();
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"https".equals(url.getScheme()) || !SETUP_HOST.equals(url.getHost()) || url.getPort() != -1 ||
                        url.getUserInfo() != null || !"GET".equals(request.getMethod())) return error(403, "Forbidden");
                String file = url.getPath();
                if ("/startup.html".equals(file)) return asset("startup.html");
                if ("/bg.jpg".equals(file)) return asset("launcher-background.jpg");
                if ("/bgm.ogg".equals(file)) return asset("launcher-music.ogg");
                return error(404, "Not Found");
            }
        });
        ready = false;
        setContentView(launcher);
        launcher.loadUrl(SETUP_URL);
    }

    private void launcherReady() {
        if (ready) return;
        ready = true;
        syncMedia(launcher);
        refresh();
        if (catalog == null) checkUpdates();
    }

    private String language() {
        String device = java.util.Locale.getDefault().getLanguage();
        return prefs.getString("language", device.equals("ru") || device.equals("ja") ? device : "en");
    }

    private final class LauncherBridge {
        @JavascriptInterface public void postMessage(String action) {
            runOnUiThread(() -> {
                if (launcher == null || !SETUP_URL.equals(launcher.getUrl()) || action == null) return;
                switch (action) {
                    case "ready": launcherReady(); break;
                    case "play": if (!busy) openGame(false); break;
                    case "resume": if (!busy && canResume) openGame(true); break;
                    case "browser": if (!busy) openBrowser(); break;
                    case "diagnostics": showDiagnostics(); break;
                    case "install": runJob(MainActivity.this::installOrUpdate); break;
                    case "check": checkUpdates(); break;
                    case "choose":
                        if (!busy) startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_BASE);
                        break;
                    case "toggle-music": prefs.edit().putBoolean("muted", !prefs.getBoolean("muted", false)).apply(); refresh(); break;
                    case "lang:en": case "lang:ru": case "lang:ja":
                        prefs.edit().putString("language", action.substring(5)).apply(); refresh(); break;
                    default: break;
                }
            });
        }
    }

    private void checkUpdates() {
        if (busy || checking) return;
        checking = true;
        status = "checking";
        problem = null;
        refresh();
        new Thread(() -> {
            JSONObject result = null;
            String failure = null;
            try { result = GameFiles.readCatalog(); }
            catch (Exception exception) { failure = exception.getMessage(); }
            JSONObject next = result;
            String detail = failure;
            runOnUiThread(() -> {
                if (next != null) catalog = next;
                checking = false;
                status = detail == null ? null : "checkError";
                problem = detail;
                refresh();
            });
        }, "recollection-catalog").start();
    }

    private String installOrUpdate() throws Exception {
        progress("Checking for updates…");
        JSONObject feed = GameFiles.readCatalog();
        runOnUiThread(() -> catalog = feed);
        if (!GameFiles.validBase(base) || !BaseInstaller.version(base).isEmpty()) {
            BaseInstaller.install(base, feed.getJSONObject("base"), this::progress);
        }
        GameFiles.mkdir(addOns);
        File installed = GameFiles.installAddOn(addOns, prefs.getString("addon", ""), feed, this::progress);
        if (!prefs.edit().putString("addon", installed.getName()).commit()) throw new IOException("Could not save the selected update.");
        return "ready";
    }

    private void refresh() {
        if (!ready || launcher == null) return;
        boolean hasBase = GameFiles.validBase(base);
        File addon = installedAddOn();
        boolean hasAddon = GameFiles.validAddOn(addon);
        String baseVersion = BaseInstaller.version(base);
        String addonVersion = hasAddon ? addon.getName() : "";
        JSONObject baseInfo = catalog == null ? null : catalog.optJSONObject("base");
        JSONObject addonInfo = catalog == null ? null : catalog.optJSONObject("addOn");
        String baseAvailable = baseInfo == null ? "" : baseInfo.optString("version");
        String addonAvailable = addonInfo == null ? "" : addonInfo.optString("version");
        boolean needBase = !hasBase || (!baseVersion.isEmpty() && BaseInstaller.newer(baseAvailable, baseVersion));
        boolean needAddon = !hasAddon || BaseInstaller.newer(addonAvailable, addonVersion);
        long bytes = 0;
        if (needBase && baseInfo != null && baseInfo.optJSONArray("parts") != null) {
            org.json.JSONArray parts = baseInfo.optJSONArray("parts");
            for (int i = 0; i < parts.length(); i++) {
                JSONObject part = parts.optJSONObject(i);
                if (part != null) bytes += part.optLong("size");
            }
        }
        if (needAddon && addonInfo != null && addonInfo.optJSONObject("archive") != null) bytes += addonInfo.optJSONObject("archive").optLong("size");
        try {
            JSONObject state = new JSONObject();
            state.put("language", language()).put("musicMuted", prefs.getBoolean("muted", false))
                    .put("launcherVersion", VERSION).put("baseVersion", baseVersion).put("addOnVersion", addonVersion)
                    .put("mobile", true).put("canResume", canResume)
                    .put("hasLocalBase", hasBase && baseVersion.isEmpty()).put("baseAvailable", baseAvailable)
                    .put("addOnAvailable", addonAvailable).put("packageBytes", bytes)
                    .put("canPlay", hasBase && hasAddon && !busy).put("canInstall", !busy && !checking && (needBase || needAddon))
                    .put("checking", checking).put("busy", busy).put("cancelAvailable", false)
                    .put("status", status).put("statusText", busy ? progressText : null).put("error", problem);
            if (busy && progressPercent >= 0) state.put("transfer", new JSONObject().put("current", progressPercent).put("total", 100));
            launcher.evaluateJavascript("window.dispatchEvent(new CustomEvent('recollection-launcher-state',{detail:JSON.parse(" + JSONObject.quote(state.toString()) + ")}));", null);
        } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }

    private interface Job { String run() throws Exception; }

    private void progress(String message) { progress(message, -1); }

    private void progress(String message, int percent) {
        runOnUiThread(() -> { progressText = message; progressPercent = percent; refresh(); });
    }

    private void runJob(Job job) {
        if (busy || checking) return;
        busy = true;
        status = "preparing";
        problem = null;
        progressText = null;
        progressPercent = -1;
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        refresh();
        new Thread(() -> {
            String result = "installError";
            String failure = null;
            try { result = job.run(); }
            catch (Exception error) { failure = error.getMessage() == null ? error.toString() : error.getMessage(); }
            String finalStatus = result;
            String detail = failure;
            runOnUiThread(() -> {
                busy = false;
                status = finalStatus;
                problem = detail;
                getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                refresh();
            });
        }, "recollection-install").start();
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_BASE || result != RESULT_OK || data == null || data.getData() == null) return;
        Uri tree = data.getData();
        runJob(() -> {
            File stage = new File(getFilesDir(), "base-stage");
            GameFiles.remove(stage);
            try {
                GameFiles.importBase(getContentResolver(), tree, stage, this::progress);
                if (!stage.renameTo(base)) throw new IOException("Could not activate the imported base folder.");
                return null;
            } finally { GameFiles.remove(stage); }
        });
    }

    private void trace(String event) {
        record(prefs, event);
    }

    private static void record(SharedPreferences prefs, String event) {
        synchronized (prefs) {
            String old = prefs.getString("render_trace", "");
            String time = new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ROOT).format(new java.util.Date());
            String log = old + time + " " + event + "\n";
            if (log.length() > 3400) {
                int cut = log.indexOf('\n', log.length() - 3400);
                if (cut >= 0) log = log.substring(cut + 1);
            }
            prefs.edit().putString("render_trace", log).apply();
        }
    }

    private void showDiagnostics() {
        android.content.pm.PackageInfo webview = WebView.getCurrentWebViewPackage();
        String log = "ReCollectioN " + VERSION + " | Android " + Build.VERSION.RELEASE + " | WebView " +
                (webview == null ? "unknown" : webview.versionName) + "\n" + prefs.getString("render_trace", "");
        new AlertDialog.Builder(this).setTitle("Rendering diagnostics").setMessage(log)
                .setPositiveButton("Copy", (dialog, which) -> getSystemService(ClipboardManager.class)
                        .setPrimaryClip(ClipData.newPlainText("ReCollectioN diagnostics", log)))
                .setNegativeButton(android.R.string.cancel, null).show();
    }

    private void openBrowser() {
        File addon = installedAddOn();
        if (!GameFiles.validAddOn(addon) || !GameFiles.validBase(base)) return;
        File[] roots = {new File(addon, "viewer/dist"), new File(addon, "Update"), base};
        ViewerBundle bundle = viewerBundle();
        SharedPreferences diagnostics = prefs;
        try {
            String url = GameBrowserService.open((path, head, headers) -> {
                WebResourceResponse result = gameResource(bundle, roots, path, head, headers);
                if ("/".equals(path) || "/index.html".equals(path)) {
                    record(diagnostics, viewerDocument("BROWSER", result, addon.getName()));
                }
                return new BrowserServer.Response(result.getStatusCode(), result.getReasonPhrase(), result.getMimeType(),
                        result.getResponseHeaders() == null ? Collections.emptyMap() : result.getResponseHeaders(), result.getData());
            }, language(), addon.getName(), event -> record(diagnostics, event));
            startForegroundService(new Intent(this, GameBrowserService.class));
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
            trace("BROWSER_OPEN");
        } catch (IOException | RuntimeException error) {
            GameBrowserService.closeServer();
            stopService(new Intent(this, GameBrowserService.class));
            status = "playError";
            problem = "Could not open browser mode. Check that a browser is installed and retry.";
            refresh();
        }
    }

    private void openGame(boolean resume) {
        File addon = installedAddOn();
        if (!GameFiles.validAddOn(addon) || !GameFiles.validBase(base)) { status = "start"; refresh(); return; }
        File[] roots = {new File(addon, "viewer/dist"), new File(addon, "Update"), base};
        WebView previousLauncher = launcher;
        launcher = null;
        ready = false;
        nativeTouches = 0;
        lastProbe = null;
        trace(resume ? "WEBVIEW_RESUME" : "WEBVIEW_OPEN");
        ViewerBundle bundle = viewerBundle();
        game = new WebView(this);
        game.setBackgroundColor(Color.BLACK);
        configure(game);
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return !local(request.getUrl()); }
            @Override public void onPageFinished(WebView view, String url) {
                if (view == game) {
                    trace("WEBVIEW_PAGE_FINISHED");
                    syncMedia(view);
                    scheduleProbe(view);
                }
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) trace("WEBVIEW_MAIN_ERROR " + error.getErrorCode());
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                trace(detail.didCrash() ? "WEBVIEW_CRASH" : "WEBVIEW_REMOVED");
                canResume = true;
                leaveGame(view);
                status = "playError";
                problem = "Android WebView stopped rendering. Open the game and choose Resume to continue.";
                refresh();
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!local(request.getUrl())) return error(403, "Forbidden");
                String method = request.getMethod();
                if (!method.equals("GET") && !method.equals("HEAD")) return error(405, "Method Not Allowed");
                String path = request.getUrl().getPath();
                WebResourceResponse result = gameResource(bundle, roots, path, method.equals("HEAD"), request.getRequestHeaders());
                if (request.isForMainFrame()) {
                    trace(viewerDocument("WEBVIEW", result, addon.getName()));
                }
                return result;
            }
        });
        game.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage message) {
                String text = message.message();
                if (GAME_TRACE.matcher(text).matches()) {
                    trace(text);
                    if (text.equals("RECOLLECTION_CONTEXT_LOST")) showRecovery(game);
                } else if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (now - lastViewerError >= 2000) { lastViewerError = now; trace("VIEWER_CONSOLE_ERROR"); }
                }
                return false;
            }
        });
        if (Build.VERSION.SDK_INT >= 29) game.setWebViewRenderProcessClient(new WebViewRenderProcessClient() {
            @Override public void onRenderProcessUnresponsive(WebView view, WebViewRenderProcess renderer) {
                trace("WEBVIEW_UNRESPONSIVE");
                showRecovery(view);
            }
            @Override public void onRenderProcessResponsive(WebView view, WebViewRenderProcess renderer) {
                trace("WEBVIEW_RESPONSIVE");
                if (recoveryDialog != null) recoveryDialog.dismiss();
            }
        });
        game.setOnTouchListener((view, event) -> {
            if (event.getActionMasked() == android.view.MotionEvent.ACTION_UP) {
                nativeTouches++;
                scheduleProbe((WebView) view);
            }
            return false;
        });
        setContentView(game);
        if (previousLauncher != null) {
            previousLauncher.removeJavascriptInterface("ReCollectioNLauncher");
            previousLauncher.destroy();
        }
        game.loadUrl(HOME + "?platform=android&lang=" + language() + (resume ? "&resume=1" : ""));
    }

    private void scheduleProbe(WebView view) {
        if (pendingProbe != null) return;
        pendingProbe = () -> { pendingProbe = null; probe(view); };
        ui.postDelayed(pendingProbe, 350);
    }

    private void probe(WebView view) {
        if (view != game) return;
        view.evaluateJavascript("window.recollectionProbe || null", result -> {
            if (view != game) return;
            String snapshot;
            try {
                JSONObject state = new JSONObject(result == null ? "" : result);
                String phase = state.optString("phase");
                if (!phase.matches("html|module|renderer-starting|loading|ready|startup-error")) phase = "unknown";
                snapshot = "PROBE " + phase + " section=" + state.optInt("section") + " line=" + state.optInt("line") +
                        " taps=" + state.optInt("taps") + " glLost=" + state.optBoolean("contextLost");
            } catch (JSONException error) { snapshot = "PROBE_NOT_AVAILABLE"; }
            if (!snapshot.equals(lastProbe)) {
                lastProbe = snapshot;
                trace(snapshot + " nativeTouches=" + nativeTouches);
            }
        });
    }

    private void showRecovery(WebView current) {
        if (current == null || game != current || recoveryDialog != null || isFinishing()) return;
        recoveryDialog = new AlertDialog.Builder(this).setTitle("Game rendering interrupted")
                .setMessage("Return to the launcher and choose Resume after interruption, or wait for the game to respond.")
                .setPositiveButton("Launcher", (dialog, which) -> { canResume = true; leaveGame(current); })
                .setNegativeButton("Wait", null).create();
        recoveryDialog.setOnDismissListener(dialog -> recoveryDialog = null);
        recoveryDialog.show();
    }

    private static String viewerDocument(String mode, WebResourceResponse result, String addOnVersion) {
        Map<String, String> headers = result.getResponseHeaders();
        String source = headers == null ? null : headers.get("X-ReCollectioN-Source");
        return mode + "_DOCUMENT " + result.getStatusCode() + " " + ("bundled".equals(source) ? "BUNDLED" : "ADDON") +
                " addon=" + addOnVersion;
    }

    private ViewerBundle viewerBundle() {
        if (!viewerBundleChecked) {
            viewerBundleChecked = true;
            try {
                viewerBundle = ViewerBundle.load(getApplicationInfo().sourceDir);
            } catch (IOException error) {
                trace("BUNDLED_VIEWER_UNAVAILABLE " + error.getClass().getSimpleName());
            }
        }
        return viewerBundle;
    }

    private static WebResourceResponse gameResource(ViewerBundle bundle, File[] roots, String path,
                                                    boolean head, Map<String, String> headers) {
        boolean index = path == null || path.isEmpty() || path.equals("/") || path.equals("/index.html");
        if (bundle != null && (index || path.startsWith("/assets/"))) {
            String name = index ? "/index.html" : path;
            byte[] data = bundle.get(name);
            if (data == null) return error(404, "Not Found");
            String type = mime(name);
            Map<String, String> metadata = new HashMap<>();
            metadata.put("Cache-Control", "no-cache");
            metadata.put("Content-Length", Integer.toString(data.length));
            if (index) metadata.put("X-ReCollectioN-Source", "bundled");
            return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                    200, "OK", metadata, head ? empty() : new ByteArrayInputStream(data));
        }
        return resource(roots, index ? "/" : path, head, headers);
    }

    private static boolean local(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost()) && url.getPort() == -1 && url.getUserInfo() == null;
    }

    private static void configure(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
    }

    private WebResourceResponse asset(String path) {
        return asset(getAssets(), path, false);
    }

    private static WebResourceResponse asset(AssetManager assets, String path, boolean head) {
        try {
            String type = mime(path);
            String encoding = type.startsWith("text/") || type.equals("application/json") ? "UTF-8" : null;
            InputStream data = assets.open(path);
            if (head) { data.close(); data = empty(); }
            return new WebResourceResponse(type, encoding, 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-cache"), data);
        }
        catch (IOException error) { return error(404, "Not Found"); }
    }

    private static WebResourceResponse resource(File[] roots, String path, boolean head, Map<String, String> headers) {
        if (path == null || !path.startsWith("/") || path.contains("\\") || path.indexOf('\0') >= 0) return error(400, "Bad Request");
        for (String part : path.split("/")) if (part.startsWith(".")) return error(400, "Bad Request");
        String name = path.equals("/") ? "index.html" : path.substring(1);
        for (File root : roots) try {
            File file = new File(root, name).getCanonicalFile();
            if (file.getPath().startsWith(root.getCanonicalPath() + File.separator) && file.isFile()) {
                return stream(file, head, headers);
            }
        } catch (IOException error) { return error(500, "Read Error"); }
        return error(404, "Not Found");
    }

    private static WebResourceResponse stream(File file, boolean head, Map<String, String> request) throws IOException {
        long size = file.length(), start = 0, end = size - 1;
        String requested = null;
        for (Map.Entry<String, String> header : request.entrySet()) if (header.getKey().equalsIgnoreCase("Range")) requested = header.getValue();
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        headers.put("Cache-Control", "no-cache");
        if (requested != null) {
            Matcher m = RANGE.matcher(requested);
            try {
                if (!m.matches() || (m.group(1).isEmpty() && m.group(2).isEmpty())) throw new NumberFormatException();
                if (!m.group(1).isEmpty()) {
                    start = Long.parseLong(m.group(1));
                    if (!m.group(2).isEmpty()) end = Math.min(end, Long.parseLong(m.group(2)));
                } else start = Math.max(0, size - Long.parseLong(m.group(2)));
                if (start > end) throw new NumberFormatException();
            } catch (NumberFormatException invalid) {
                headers.put("Content-Range", "bytes */" + size);
                return new WebResourceResponse("text/plain", "UTF-8", 416, "Range Not Satisfiable", headers, empty());
            }
            headers.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
        }
        long length = end - start + 1;
        headers.put("Content-Length", Long.toString(length));
        InputStream input = empty();
        if (!head) {
            FileInputStream fileStream = new FileInputStream(file);
            try { fileStream.getChannel().position(start); }
            catch (IOException error) { fileStream.close(); throw error; }
            input = new FilterInputStream(fileStream) {
                private long remaining = length;
                @Override public int read() throws IOException {
                    if (remaining == 0) return -1;
                    int value = super.read();
                    if (value != -1) remaining--;
                    return value;
                }
                @Override public int read(byte[] bytes, int offset, int count) throws IOException {
                    if (count == 0) return 0;
                    if (remaining == 0) return -1;
                    int read = super.read(bytes, offset, (int) Math.min(count, remaining));
                    if (read > 0) remaining -= read;
                    return read;
                }
                @Override public long skip(long count) throws IOException {
                    long skipped = super.skip(Math.min(count, remaining)); remaining -= skipped; return skipped;
                }
                @Override public int available() throws IOException { return (int) Math.min(super.available(), remaining); }
            };
        }
        return new WebResourceResponse(mime(file.getName()), null,
                requested == null ? 200 : 206, requested == null ? "OK" : "Partial Content", headers, input);
    }

    private static String mime(String name) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(name).toLowerCase(java.util.Locale.ROOT);
        String mime;
        switch (ext) {
            case "js": case "mjs": mime = "text/javascript"; break;
            case "json": mime = "application/json"; break;
            case "webm": mime = "video/webm"; break;
            case "ogg": case "opus": mime = "audio/ogg"; break;
            case "fnt": mime = "application/xml"; break;
            default: mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        }
        return mime == null ? "application/octet-stream" : mime;
    }

    private static InputStream empty() { return new ByteArrayInputStream(new byte[0]); }

    private static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, Collections.emptyMap(), empty());
    }

    private void leaveGame(WebView current) {
        if (game != current) return;
        game = null;
        if (pendingProbe != null) { ui.removeCallbacks(pendingProbe); pendingProbe = null; }
        if (recoveryDialog != null) recoveryDialog.dismiss();
        showLauncher();
        current.destroy();
    }

    @Override public void onBackPressed() {
        if (game == null) {
            if (!busy) super.onBackPressed();
            return;
        }
        WebView current = game;
        android.os.Handler main = new android.os.Handler(getMainLooper());
        Runnable timeout = () -> { trace("BACK_TIMEOUT"); canResume = true; leaveGame(current); };
        main.postDelayed(timeout, 1200);
        current.evaluateJavascript("window.recollectionBack?.() === true ? 1 : (window.recollectionRendererLost?.() ? 2 : 0)", handled -> {
            main.removeCallbacks(timeout);
            trace("1".equals(handled) ? "BACK_HANDLED" : "BACK_LEFT_VIEWER");
            if ("2".equals(handled)) canResume = true;
            if (!"1".equals(handled)) leaveGame(current);
        });
    }

    private void syncMedia(WebView view) {
        if (view != null) {
            view.evaluateJavascript("window.recollectionSetForeground?.(" + foreground + ")", null);
        }
    }

    @Override protected void onPause() {
        foreground = false;
        syncMedia(game);
        syncMedia(launcher);
        if (game != null) {
            trace("MEDIA_BACKGROUND");
            game.onPause();
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (game != null) {
            game.onResume();
            trace("MEDIA_FOREGROUND");
        }
        syncMedia(game);
        syncMedia(launcher);
        refresh();
    }
}
