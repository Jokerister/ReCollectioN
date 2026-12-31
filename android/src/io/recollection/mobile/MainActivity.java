package io.recollection.mobile;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.media.AudioManager;
import android.os.Build;
import android.content.Intent;
import android.graphics.Color;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;
import org.json.JSONException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private static final int PICK_BASE = 20;
    private static final int PICK_SAVE_EXPORT = 21;
    private static final int PICK_SAVE_IMPORT = 22;
    private static final int REQ_NOTIFICATIONS = 23;
    private static final int REQ_UNKNOWN_SOURCES = 24;
    private static final String PERMISSION_POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)", Pattern.CASE_INSENSITIVE);
    private static final AtomicBoolean CRASH_LOGGER_INSTALLED = new AtomicBoolean(false);
    private File base, addOns, media;
    private SharedPreferences prefs;
    private ViewerBundle viewerBundle;
    private boolean viewerBundleChecked;
    private boolean foreground;
    private boolean immersive = true;
    private boolean gameKeepScreenOn;
    private ValueCallback<Uri[]> pendingFileChooser;
    private String pendingExportJson;
    private static final String SETUP_HOST = "recollection.invalid";
    private static final String SETUP_URL = "https://" + SETUP_HOST + "/startup.html";
    private static final String VERSION = "0.7.0";
    private String installedVersion = VERSION;
    private int installedVersionCode;
    private File pendingInstallApk;
    private static final Pattern GAME_TRACE = Pattern.compile("RECOLLECTION_(?:VIEWER_READY|TAP|CONTEXT_LOST|CONTEXT_RESTORED|LINE [0-9]{1,9} [0-9]{1,9})");
    private WebView game, launcher;
    private JSONObject catalog;
    private boolean checking, ready, canResume, storageBusy;
    private AlertDialog recoveryDialog;
    private long lastViewerError;
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
    private Runnable pendingProbe;
    private int nativeTouches;
    private String lastProbe;
    private String status, problem, storageProgress;

    private static final class ResolvedRoots {
        final File[] roots;
        final String[] prefixes;
        ResolvedRoots(File... roots) throws IOException {
            this.roots = new File[roots.length];
            this.prefixes = new String[roots.length];
            for (int i = 0; i < roots.length; i++) {
                this.roots[i] = roots[i].getCanonicalFile();
                this.prefixes[i] = this.roots[i].getPath() + File.separator;
            }
        }
    }

    private final InstallService.Listener installListener = () -> {
        JSONObject svcCatalog = InstallService.latestCatalog();
        if (svcCatalog != null) catalog = svcCatalog;
        if (!InstallService.isBusy()) {
            String svcStatus = InstallService.status();
            String svcProblem = InstallService.problem();
            if (svcStatus != null || svcProblem != null) {
                status = svcStatus;
                problem = svcProblem;
                InstallService.clearIdleStatus();
            }
        }
        updateKeepScreenOn();
        refresh();
        if (!InstallService.isBusy() && foreground) {
            maybeLaunchPendingApk();
        }
    };

    private static final class Api28 {
        static void enableCutout(Window w) {
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(lp);
        }
    }

    private static final class Api30 {
        static void applySystemBars(Window w, boolean hide) {
            WindowInsetsController c = w.getInsetsController();
            if (c == null) return;
            if (hide) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
            } else {
                c.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
            }
        }
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        base = new File(getFilesDir(), "base");
        addOns = new File(getFilesDir(), "addons");
        media = new File(getFilesDir(), "media");
        BaseInstaller.recover(base);
        prefs = getSharedPreferences("install", MODE_PRIVATE);
        readInstalledPackageInfo();
        GameFiles.cleanupInstalledApks(new File(getFilesDir(), GameFiles.APK_UPDATES_DIR), installedVersion);
        immersive = prefs.getBoolean("immersive", true);
        if (!installedVersion.equals(prefs.getString("render_trace_version", ""))) {
            prefs.edit().putString("render_trace_version", installedVersion).remove("render_trace").apply();
        }
        installCrashLogger(prefs);
        Window win = getWindow();
        if (win != null) {
            win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            win.setStatusBarColor(Color.BLACK);
            win.setNavigationBarColor(Color.BLACK);
            if (Build.VERSION.SDK_INT >= 28) {
                try { Api28.enableCutout(win); }
                catch (Throwable ignored) {}
            }
        }
        InstallService.setListener(installListener);
        showLauncher();
    }

    private static void installCrashLogger(SharedPreferences prefs) {
        if (!CRASH_LOGGER_INSTALLED.compareAndSet(false, true)) return;
        Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                StackTraceElement[] stack = throwable.getStackTrace();
                String top = stack != null && stack.length > 0 ? stack[0].getFileName() + ":" + stack[0].getLineNumber() : "";
                String msg = throwable.getMessage() == null ? "" : throwable.getMessage().replace('\n', ' ');
                if (msg.length() > 80) msg = msg.substring(0, 80);
                String entry = "CRASH " + throwable.getClass().getSimpleName() + ": " + msg + " @ " + top;
                synchronized (prefs) {
                    String old = prefs.getString("render_trace", "");
                    String time = new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ROOT).format(new java.util.Date());
                    String log = old + time + " " + entry + "\n";
                    if (log.length() > 3400) {
                        int cut = log.indexOf('\n', log.length() - 3400);
                        if (cut >= 0) log = log.substring(cut + 1);
                    }
                    prefs.edit().putString("render_trace", log).commit();
                }
            } catch (Throwable ignored) {}
            if (previous != null) previous.uncaughtException(thread, throwable);
        });
    }

    private static void destroyWebView(WebView view, String bridgeName) {
        if (view == null) return;
        view.onPause();
        view.loadUrl("about:blank");
        if (bridgeName != null) view.removeJavascriptInterface(bridgeName);
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        view.destroy();
    }

    @Override protected void onDestroy() {
        InstallService.clearListener(installListener);
        if (pendingProbe != null) { ui.removeCallbacks(pendingProbe); pendingProbe = null; }
        if (recoveryDialog != null) { recoveryDialog.dismiss(); recoveryDialog = null; }
        clearFileChooser();
        destroyWebView(game, "ReCollectioNAndroid");
        game = null;
        destroyWebView(launcher, "ReCollectioNLauncher");
        launcher = null;
        super.onDestroy();
    }

    private File installedAddOn() {
        String version = prefs.getString("addon", "");
        return version.matches("[0-9]+\\.[0-9]+\\.[0-9]+") ? new File(addOns, version) : null;
    }

    private File launcherBgFile() {
        if (!GameFiles.validBase(base)) return null;
        File bg = new File(base, "bg/home_bg001a_memory.png");
        return bg.isFile() ? bg : null;
    }

    private File launcherBgmFile() {
        if (!GameFiles.validBase(base)) return null;
        File bgm = new File(base, "bgm/bgm_sim_title.ogg");
        return bgm.isFile() ? bgm : null;
    }

    private void showLauncher() {
        launcher = new WebView(this);
        configure(launcher);
        launcher.setWebChromeClient(new WebChromeClient());
        launcher.setBackgroundColor(0xff0c0916);
        launcher.addJavascriptInterface(new LauncherBridge(), "ReCollectioNLauncher");
        launcher.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public void onPageFinished(WebView view, String url) {
                if (view == launcher && SETUP_URL.equals(url)) launcherReady();
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String method = request.getMethod();
                boolean head = "HEAD".equals(method);
                if (!"https".equals(url.getScheme()) || !SETUP_HOST.equals(url.getHost()) || url.getPort() != -1 ||
                        url.getUserInfo() != null || (!head && !"GET".equals(method))) return error(403, "Forbidden");
                String file = url.getPath();
                if ("/startup.html".equals(file)) return asset(getAssets(), "startup.html", head);
                if ("/bg.jpg".equals(file)) {
                    File bg = launcherBgFile();
                    if (bg == null) return error(404, "Not Found");
                    try { return stream(bg, "/launcher-bg.png", head, request.getRequestHeaders(), true); }
                    catch (IOException ignored) { return error(500, "Read Error"); }
                }
                if ("/bgm.ogg".equals(file)) {
                    File bgm = launcherBgmFile();
                    if (bgm == null) return error(404, "Not Found");
                    try { return stream(bgm, "/launcher-bgm.ogg", head, request.getRequestHeaders(), true); }
                    catch (IOException ignored) { return error(500, "Read Error"); }
                }
                return error(404, "Not Found");
            }
        });
        ready = false;
        setContentView(launcher);
        postApplySystemBars(false);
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
        String fallback = (device.equals("ru") || device.equals("ja") || device.equals("es") || device.equals("fr") || device.equals("pt") || device.equals("vi")) ? device : "en";
        return prefs.getString("language", fallback);
    }

    private final class LauncherBridge {
        @JavascriptInterface public void postMessage(String action) {
            runOnUiThread(() -> {
                if (launcher == null || !SETUP_URL.equals(launcher.getUrl()) || action == null) return;
                boolean installBusy = InstallService.isBusy();
                boolean busy = installBusy || storageBusy;
                switch (action) {
                    case "ready": launcherReady(); break;
                    case "play": if (!busy) openGame(false); break;
                    case "resume": if (!busy && canResume) openGame(true); break;
                    case "browser": if (!busy) openBrowser(); break;
                    case "storage": if (!busy) showStorageDialog(); break;
                    case "diagnostics": showDiagnostics(); break;
                    case "install":
                        if (!busy && !checking) {
                            requestNotificationPermission();
                            InstallService.startInstall(MainActivity.this);
                        }
                        break;
                    case "install-hd":
                        if (!busy && !checking) {
                            requestNotificationPermission();
                            InstallService.startInstallHd(MainActivity.this);
                        }
                        break;
                    case "cancel":
                        if (installBusy) InstallService.requestCancel();
                        break;
                    case "check": checkUpdates(); break;
                    case "choose":
                        if (!busy) startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_BASE);
                        break;
                    case "open-releases": openReleasesPage(); break;
                    case "toggle-music": prefs.edit().putBoolean("muted", !prefs.getBoolean("muted", false)).apply(); refresh(); break;
                    case "lang:en": case "lang:ru": case "lang:es": case "lang:fr": case "lang:pt": case "lang:vi": case "lang:ja":
                        prefs.edit().putString("language", action.substring(5)).apply(); refresh(); break;
                    default: break;
                }
            });
        }
    }

    private void openReleasesPage() {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(GameFiles.RELEASES)).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (Throwable ignored) {}
    }

    private final class GameBridge {
        @JavascriptInterface public void exportSave(String filename, String json) {
            runOnUiThread(() -> {
                if (game == null || game.getUrl() == null || !local(Uri.parse(game.getUrl()))) return;
                if (json == null || json.length() > 16 * 1024 * 1024) {
                    notifyExport(false);
                    return;
                }
                pendingExportJson = json;
                String safeName = (filename == null || filename.isEmpty() ? "rezelos-backup.json" : filename)
                        .replaceAll("[^A-Za-z0-9._-]", "_");
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, safeName);
                try {
                    startActivityForResult(intent, PICK_SAVE_EXPORT);
                } catch (RuntimeException error) {
                    pendingExportJson = null;
                    notifyExport(false);
                }
            });
        }

        @JavascriptInterface public void setKeepScreenOn(boolean on) {
            runOnUiThread(() -> {
                if (game == null || game.getUrl() == null || !local(Uri.parse(game.getUrl()))) return;
                gameKeepScreenOn = on;
                updateKeepScreenOn();
            });
        }

        @JavascriptInterface public boolean isImmersive() {
            return immersive;
        }

        @JavascriptInterface public String getAppVersion() {
            return installedVersion;
        }

        @JavascriptInterface public void setImmersive(boolean on) {
            runOnUiThread(() -> {
                if (game == null || game.getUrl() == null || !local(Uri.parse(game.getUrl()))) return;
                immersive = on;
                prefs.edit().putBoolean("immersive", on).apply();
                applySystemBars(true);
                game.evaluateJavascript("window.dispatchEvent(new Event('recollection-immersive-change'));", null);
            });
        }
    }

    private void checkUpdates() {
        if (InstallService.isBusy() || storageBusy || checking) return;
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

    private void refresh() {
        if (!ready || launcher == null) return;
        boolean installBusy = InstallService.isBusy();
        boolean busy = installBusy || storageBusy;
        String currentStatus = storageBusy ? "preparing" : (installBusy ? InstallService.status() : status);
        String currentProblem = installBusy ? InstallService.problem() : problem;
        String currentProgress = storageBusy ? storageProgress : InstallService.progressText();
        int currentPercent = installBusy ? InstallService.progressPercent() : -1;
        boolean hasBase = GameFiles.validBase(base);
        File addon = installedAddOn();
        boolean hasAddon = GameFiles.validAddOn(addon);
        String baseVersion = BaseInstaller.version(base);
        String addonVersion = hasAddon ? addon.getName() : "";
        JSONObject baseInfo = catalog == null ? null : catalog.optJSONObject("base");
        JSONObject addonInfo = catalog == null ? null : catalog.optJSONObject("addOn");
        JSONObject hdInfo = baseInfo == null ? null : baseInfo.optJSONObject("hdMovies");
        String baseAvailable = baseInfo == null ? "" : baseInfo.optString("version");
        String addonAvailable = addonInfo == null ? "" : addonInfo.optString("version");
        String hdAvailable = hdInfo == null ? "" : hdInfo.optString("version");
        long hdSize = hdInfo == null ? 0L : hdInfo.optLong("size");
        boolean hasHd = GameFiles.validHdMovies(media);
        boolean hasLatestHd = !hdAvailable.isEmpty() && GameFiles.validHdMovies(media, hdAvailable);
        boolean needBase = !hasBase || (!baseVersion.isEmpty() && BaseInstaller.newer(baseAvailable, baseVersion));
        boolean needAddon = !hasAddon || BaseInstaller.newer(addonAvailable, addonVersion);
        boolean needApk = GameFiles.hasAndroidUpdate(catalog, installedVersion, installedVersionCode);
        String apkAvailable = GameFiles.androidUpdateVersion(catalog);
        boolean canInstallHd = hasBase && hasAddon && !busy && !checking && !hdAvailable.isEmpty() && !hasLatestHd;
        long bytes = 0;
        if (needBase && baseInfo != null && baseInfo.optJSONArray("parts") != null) {
            org.json.JSONArray parts = baseInfo.optJSONArray("parts");
            for (int i = 0; i < parts.length(); i++) {
                JSONObject part = parts.optJSONObject(i);
                if (part != null) bytes += part.optLong("size");
            }
        }
        if (needAddon && addonInfo != null && addonInfo.optJSONObject("archive") != null) bytes += addonInfo.optJSONObject("archive").optLong("size");
        if (needApk) bytes += GameFiles.androidUpdateSize(catalog);
        try {
            JSONObject state = new JSONObject();
            state.put("language", language()).put("musicMuted", prefs.getBoolean("muted", false))
                    .put("hasBg", launcherBgFile() != null).put("hasBgm", launcherBgmFile() != null)
                    .put("launcherVersion", installedVersion).put("baseVersion", baseVersion).put("addOnVersion", addonVersion)
                    .put("launcherUpdate", needApk).put("launcherAvailable", apkAvailable)
                    .put("mobile", true).put("canResume", canResume)
                    .put("hasLocalBase", hasBase && baseVersion.isEmpty()).put("baseAvailable", baseAvailable)
                    .put("addOnAvailable", addonAvailable).put("packageBytes", bytes)
                    .put("hasHdMovies", hasHd).put("hdMoviesAvailable", hdAvailable).put("hdMoviesSize", hdSize)
                    .put("canInstallHd", canInstallHd)
                    .put("canPlay", hasBase && hasAddon && !busy).put("canInstall", !busy && !checking && (needBase || needAddon || needApk))
                    .put("checking", checking).put("busy", busy).put("cancelAvailable", installBusy)
                    .put("status", currentStatus).put("statusText", busy ? currentProgress : null).put("error", currentProblem);
            if (installBusy && currentPercent >= 0) state.put("transfer", new JSONObject().put("current", currentPercent).put("total", 100));
            JSONObject serverNotice = catalog == null ? null : catalog.optJSONObject("notice");
            if (serverNotice != null) state.put("serverNotice", serverNotice);
            launcher.evaluateJavascript("window.dispatchEvent(new CustomEvent('recollection-launcher-state',{detail:JSON.parse(" + JSONObject.quote(state.toString()) + ")}));", null);
        } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }

    private void updateKeepScreenOn() {
        Window w = getWindow();
        if (w == null) return;
        boolean on = InstallService.isBusy() || storageBusy || gameKeepScreenOn;
        if (on) w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(PERMISSION_POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{PERMISSION_POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
        }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIFICATIONS && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            InstallService.refreshNotification(this);
            GameBrowserService.refreshNotification(this);
        }
    }

    private void notifyExport(boolean ok) {
        if (game != null) {
            game.evaluateJavascript("window.recollectionOnSaveExport?.(" + ok + ");", null);
        }
    }

    private void clearFileChooser() {
        if (pendingFileChooser != null) {
            pendingFileChooser.onReceiveValue(null);
            pendingFileChooser = null;
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_BASE) {
            if (result != RESULT_OK || data == null || data.getData() == null) return;
            requestNotificationPermission();
            InstallService.startImport(this, data.getData());
        } else if (request == PICK_SAVE_EXPORT) {
            String payload = pendingExportJson;
            pendingExportJson = null;
            if (result != RESULT_OK || data == null || data.getData() == null || payload == null) {
                notifyExport(false);
                return;
            }
            boolean ok = false;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out != null) {
                    out.write(payload.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    ok = true;
                }
            } catch (IOException ignored) {}
            notifyExport(ok);
        } else if (request == PICK_SAVE_IMPORT) {
            ValueCallback<Uri[]> callback = pendingFileChooser;
            pendingFileChooser = null;
            if (callback == null) return;
            if (result != RESULT_OK || data == null || data.getData() == null) {
                callback.onReceiveValue(null);
            } else {
                callback.onReceiveValue(new Uri[]{data.getData()});
            }
        } else if (request == REQ_UNKNOWN_SOURCES) {
            if (pendingInstallApk != null) {
                File apk = pendingInstallApk;
                pendingInstallApk = null;
                if (apk.isFile() && getPackageManager().canRequestPackageInstalls()) {
                    startApkInstallIntent(apk);
                }
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void readInstalledPackageInfo() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (info.versionName != null && !info.versionName.isEmpty()) installedVersion = info.versionName;
            installedVersionCode = Build.VERSION.SDK_INT >= 28 ? (int) info.getLongVersionCode() : info.versionCode;
        } catch (Throwable ignored) {
            installedVersion = VERSION;
            installedVersionCode = 0;
        }
    }

    private void maybeLaunchPendingApk() {
        File apk = InstallService.consumePendingApk();
        if (apk != null) {
            InstallService.clearReadyNotification(this);
            launchApkInstaller(apk);
        }
    }

    private void launchApkInstaller(File apk) {
        if (apk == null || !apk.isFile() || isFinishing() || isDestroyed()) return;
        if (!getPackageManager().canRequestPackageInstalls()) {
            pendingInstallApk = apk;
            String lang = language();
            String title;
            String msg;
            String btn;
            if ("ru".equals(lang)) {
                title = "Разрешить обновления";
                msg = "Для установки обновлений напрямую из ReCollectioN нужно один раз включить разрешение «Установка из этого источника» в настройках Android.";
                btn = "Открыть настройки";
            } else if ("ja".equals(lang)) {
                title = "アプリの更新を許可";
                msg = "ReCollectioNから直接アップデートをインストールするには、Androidの設定で「この提供元を許可」を一度有効にする必要があります。";
                btn = "設定を開く";
            } else if ("fr".equals(lang)) {
                title = "Autoriser les mises à jour";
                msg = "Android exige d'activer une seule fois « Autoriser depuis cette source » pour que ReCollectioN puisse installer les mises à jour directement.";
                btn = "Ouvrir les réglages";
            } else if ("pt".equals(lang)) {
                title = "Permitir atualizações";
                msg = "O Android exige ativar \"Permitir desta fonte\" uma única vez para que o ReCollectioN possa instalar atualizações diretamente.";
                btn = "Abrir configurações";
            } else if ("es".equals(lang)) {
                title = "Permitir actualizaciones";
                msg = "Android requiere activar \"Permitir desde esta fuente\" una sola vez para que ReCollectioN pueda instalar actualizaciones directamente.";
                btn = "Abrir ajustes";
            } else if ("vi".equals(lang)) {
                title = "Cho phép cập nhật ứng dụng";
                msg = "Android yêu cầu bật \"Cho phép từ nguồn này\" một lần để ReCollectioN có thể cài đặt bản cập nhật trực tiếp.";
                btn = "Mở cài đặt";
            } else {
                title = "Allow app updates";
                msg = "Android requires enabling \"Allow from this source\" once so ReCollectioN can install updates directly.";
                btn = "Open Settings";
            }
            new AlertDialog.Builder(this)
                    .setTitle(title)
                    .setMessage(msg)
                    .setPositiveButton(btn, (d, w) -> openUnknownSourcesSettings())
                    .setNegativeButton(android.R.string.cancel, (d, w) -> { pendingInstallApk = null; })
                    .setOnCancelListener(d -> { pendingInstallApk = null; })
                    .show();
            return;
        }
        startApkInstallIntent(apk);
    }

    private void openUnknownSourcesSettings() {
        Uri pkg = Uri.parse("package:" + getPackageName());
        try {
            startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkg), REQ_UNKNOWN_SOURCES);
        } catch (ActivityNotFoundException unused) {
            try {
                startActivityForResult(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg), REQ_UNKNOWN_SOURCES);
            } catch (RuntimeException ignored) {
                pendingInstallApk = null;
            }
        }
    }

    private void startApkInstallIntent(File apk) {
        try {
            Uri apkUri = ApkUpdateProvider.uriFor(apk);
            Intent intent = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(apkUri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            trace("APK_INSTALL_PROMPT " + apk.getName());
        } catch (RuntimeException error) {
            status = "installError";
            problem = "Could not open Android package installer: " + error.getMessage();
            refresh();
        }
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
        if (isFinishing() || isDestroyed()) return;
        android.content.pm.PackageInfo webview = WebView.getCurrentWebViewPackage();
        ActivityManager am = getSystemService(ActivityManager.class);
        ActivityManager.MemoryInfo mem = new ActivityManager.MemoryInfo();
        if (am != null) am.getMemoryInfo(mem);
        String baseVer = BaseInstaller.version(base);
        if (baseVer.isEmpty() && GameFiles.validBase(base)) baseVer = "local";
        File addon = installedAddOn();
        String addonVer = GameFiles.validAddOn(addon) ? addon.getName() : "none";
        String log = "ReCollectioN " + installedVersion + (installedVersionCode > 0 ? " (" + installedVersionCode + ")" : "") +
                " | Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") | WebView " +
                (webview == null ? "unknown" : webview.versionName) +
                "\nRAM avail: " + formatBytes(mem.availMem) + " / " + formatBytes(mem.totalMem) + (mem.lowMemory ? " (LOW)" : "") +
                " | Free storage: " + formatBytes(getFilesDir().getUsableSpace()) +
                "\nBase: " + (baseVer.isEmpty() ? "missing" : baseVer) + " | Add-on: " + addonVer +
                "\n" + prefs.getString("render_trace", "");
        new AlertDialog.Builder(this).setTitle("Rendering diagnostics").setMessage(log)
                .setPositiveButton("Copy", (dialog, which) -> {
                    ClipboardManager cm = getSystemService(ClipboardManager.class);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("ReCollectioN diagnostics", log));
                })
                .setNegativeButton(android.R.string.cancel, null).show();
    }

    private void showStorageDialog() {
        if (storageBusy || InstallService.isBusy() || isFinishing() || isDestroyed()) return;
        storageBusy = true;
        new Thread(() -> {
            boolean postedUi = false;
            try {
                File filesDir = getFilesDir();
                long baseBytes = GameFiles.directorySize(base);
                File hdDir = new File(media, "movie-hd");
                long hdBytes = 0;
                String activeAddon = prefs.getString("addon", "");
                long addOnBytes = 0;
                long tempBytes = 0;
                File[] mediaChildren = media.listFiles();
                if (mediaChildren != null) {
                    for (File child : mediaChildren) {
                        String name = child.getName();
                        if (name.equals("movie-hd")) {
                            hdBytes += GameFiles.directorySize(child);
                        } else if (name.endsWith(".part") || name.equals("movie-hd-stage") || name.equals("movie-hd-old")) {
                            tempBytes += GameFiles.directorySize(child);
                        } else {
                            if (child.isDirectory() && name.equals("movie")) {
                                File[] movieFiles = child.listFiles();
                                if (movieFiles != null) {
                                    for (File mf : movieFiles) {
                                        if (mf.getName().endsWith(".tmp") || mf.getName().endsWith(".part")) tempBytes += mf.length();
                                        else baseBytes += mf.length();
                                    }
                                    continue;
                                }
                            }
                            baseBytes += GameFiles.directorySize(child);
                        }
                    }
                }
                File[] children = filesDir.listFiles();
                if (children != null) {
                    for (File child : children) {
                        String name = child.getName();
                        if (name.startsWith("base-downloads-") || name.equals("base-stage") ||
                                name.equals("base-previous") || name.equals(GameFiles.APK_UPDATES_DIR)) {
                            tempBytes += GameFiles.directorySize(child);
                        }
                    }
                }
                File[] addonChildren = addOns.listFiles();
                if (addonChildren != null) {
                    for (File child : addonChildren) {
                        String name = child.getName();
                        if (name.equals(activeAddon)) {
                            addOnBytes += GameFiles.directorySize(child);
                        } else if (name.endsWith(".part") || name.equals("update-stage") ||
                                (child.isDirectory() && name.matches("[0-9]+\\.[0-9]+\\.[0-9]+"))) {
                            tempBytes += GameFiles.directorySize(child);
                        } else {
                            addOnBytes += GameFiles.directorySize(child);
                        }
                    }
                }
                long freeBytes = filesDir.getUsableSpace();
                String msg = "Base game: " + formatBytes(baseBytes) +
                        "\nAdd-on & translations: " + formatBytes(addOnBytes) +
                        (hdBytes > 0 ? "\nHD anime videos: " + formatBytes(hdBytes) : "") +
                        "\nTemporary downloads: " + formatBytes(tempBytes) +
                        "\nFree space: " + formatBytes(freeBytes) +
                        "\n\nSaves and settings are stored separately and are preserved when cleaning or reinstalling.";
                long tempTotal = tempBytes;
                long hdTotal = hdBytes;
                postedUi = true;
                runOnUiThread(() -> {
                    storageBusy = false;
                    if (isFinishing() || isDestroyed() || InstallService.isBusy()) return;
                    AlertDialog.Builder builder = new AlertDialog.Builder(this)
                            .setTitle("Storage & installation")
                            .setMessage(msg)
                            .setNegativeButton(android.R.string.cancel, null);
                    if (tempTotal > 0 && hdTotal > 0) {
                        builder.setNeutralButton("Manage HD / temp", (d, w) -> {
                            String[] actions = {"Clean temp files (" + formatBytes(tempTotal) + ")", "Remove HD videos (" + formatBytes(hdTotal) + ")"};
                            new AlertDialog.Builder(this).setTitle("Storage cleanup")
                                    .setItems(actions, (d2, idx) -> {
                                        if (idx == 0) runStorageTask("Cleaning temporary files…", this::cleanTempDownloads, false);
                                        else runStorageTask("Removing HD videos…", () -> GameFiles.remove(hdDir), false);
                                    }).setNegativeButton(android.R.string.cancel, null).show();
                        });
                    } else if (tempTotal > 0) {
                        builder.setNeutralButton("Clean temp files", (d, w) ->
                                runStorageTask("Cleaning temporary files…", this::cleanTempDownloads, false));
                    } else if (hdTotal > 0) {
                        builder.setNeutralButton("Remove HD videos", (d, w) ->
                                runStorageTask("Removing HD videos…", () -> GameFiles.remove(hdDir), false));
                    }
                    builder.setPositiveButton("Reinstall / repair", (d, w) -> confirmReinstall());
                    builder.show();
                });
            } finally {
                if (!postedUi) runOnUiThread(() -> { storageBusy = false; });
            }
        }, "recollection-storage").start();
    }

    private void confirmReinstall() {
        if (storageBusy || InstallService.isBusy() || isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this)
                .setTitle("Reinstall game files?")
                .setMessage("Removes the installed base game and add-on files so you can download or import them cleanly again. Your saves and settings will be kept.")
                .setPositiveButton("Remove files", (d, w) -> {
                    GameBrowserService.closeServer();
                    stopService(new Intent(this, GameBrowserService.class));
                    runStorageTask("Removing game files…", () -> {
                        GameFiles.remove(base);
                        GameFiles.remove(addOns);
                        GameFiles.remove(media);
                        cleanTempDownloads();
                    }, true);
                })
                .setNegativeButton(android.R.string.cancel, null)
                .show();
    }

    private void runStorageTask(String message, Runnable work, boolean resetState) {
        if (storageBusy || InstallService.isBusy()) return;
        storageBusy = true;
        storageProgress = message;
        updateKeepScreenOn();
        refresh();
        new Thread(() -> {
            try { work.run(); }
            finally {
                runOnUiThread(() -> {
                    storageBusy = false;
                    storageProgress = null;
                    if (resetState) {
                        prefs.edit().remove("addon").apply();
                        canResume = false;
                        status = "start";
                        problem = null;
                    }
                    if (!isDestroyed()) {
                        updateKeepScreenOn();
                        refresh();
                    }
                });
            }
        }, "recollection-cleanup").start();
    }

    private void cleanTempDownloads() {
        File[] children = getFilesDir().listFiles();
        if (children != null) {
            for (File child : children) {
                String name = child.getName();
                if (name.startsWith("base-downloads-") || name.equals("base-stage") ||
                        name.equals("base-previous") || name.equals(GameFiles.APK_UPDATES_DIR)) {
                    GameFiles.remove(child);
                }
            }
        }
        File[] mediaFiles = media.listFiles();
        if (mediaFiles != null) {
            for (File child : mediaFiles) {
                String name = child.getName();
                if (name.endsWith(".part") || name.equals("movie-hd-stage") || name.equals("movie-hd-old")) {
                    GameFiles.remove(child);
                }
            }
        }
        File movieDir = new File(media, "movie");
        File[] movieFiles = movieDir.listFiles();
        if (movieFiles != null) {
            for (File child : movieFiles) {
                String name = child.getName();
                if (name.endsWith(".tmp") || name.endsWith(".part")) {
                    GameFiles.remove(child);
                }
            }
        }
        File[] addonFiles = addOns.listFiles();
        if (addonFiles != null) {
            String activeAddon = prefs.getString("addon", "");
            for (File child : addonFiles) {
                String name = child.getName();
                if (name.endsWith(".part") || name.equals("update-stage") ||
                        (child.isDirectory() && name.matches("[0-9]+\\.[0-9]+\\.[0-9]+") && !name.equals(activeAddon))) {
                    GameFiles.remove(child);
                }
            }
        }
    }

    private static String formatBytes(long bytes) {
        if (bytes >= 1024L * 1024 * 1024) return String.format(Locale.US, "%.2f GB", bytes / (1024.0 * 1024 * 1024));
        if (bytes >= 1024L * 1024) return String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024));
        if (bytes >= 1024L) return String.format(Locale.US, "%.0f KB", bytes / 1024.0);
        return bytes + " B";
    }

    private void openBrowser() {
        File addon = installedAddOn();
        if (!GameFiles.validAddOn(addon) || !GameFiles.validBase(base)) return;
        ResolvedRoots roots;
        try { roots = new ResolvedRoots(new File(addon, "viewer/dist"), new File(addon, "Update"), media, base); }
        catch (IOException error) { return; }
        ViewerBundle bundle = viewerBundle();
        SharedPreferences diagnostics = prefs;
        String addOnVersion = addon.getName();
        requestNotificationPermission();
        try {
            String url = GameBrowserService.open((path, head, headers) -> {
                WebResourceResponse result = gameResource(bundle, roots, path, head, headers, false, addOnVersion);
                if ("/".equals(path) || "/index.html".equals(path)) {
                    record(diagnostics, viewerDocument("BROWSER", result, addOnVersion));
                }
                String mimeType = result.getMimeType();
                String encoding = result.getEncoding();
                String contentType = encoding != null && mimeType != null && !mimeType.contains("charset")
                        ? mimeType + "; charset=" + encoding
                        : mimeType;
                return new BrowserServer.Response(result.getStatusCode(), result.getReasonPhrase(), contentType,
                        result.getResponseHeaders() == null ? Collections.emptyMap() : result.getResponseHeaders(), result.getData());
            }, language(), addOnVersion, event -> record(diagnostics, event));
            Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE);
            if (browserIntent.resolveActivity(getPackageManager()) == null) {
                GameBrowserService.closeServer();
                status = "playError";
                problem = "Could not open browser mode. Check that a browser is installed and retry.";
                refresh();
                return;
            }
            startForegroundService(new Intent(this, GameBrowserService.class));
            startActivity(browserIntent);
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
        ResolvedRoots roots;
        try { roots = new ResolvedRoots(new File(addon, "viewer/dist"), new File(addon, "Update"), media, base); }
        catch (IOException error) { status = "playError"; refresh(); return; }
        WebView previousLauncher = launcher;
        launcher = null;
        ready = false;
        nativeTouches = 0;
        lastProbe = null;
        gameKeepScreenOn = false;
        updateKeepScreenOn();
        trace(resume ? "WEBVIEW_RESUME" : "WEBVIEW_OPEN");
        ViewerBundle bundle = viewerBundle();
        game = new WebView(this);
        game.setBackgroundColor(Color.BLACK);
        configure(game);
        game.addJavascriptInterface(new GameBridge(), "ReCollectioNAndroid");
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
                WebResourceResponse result = gameResource(bundle, roots, path, method.equals("HEAD"), request.getRequestHeaders(), true, addon.getName());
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
                    if (now - lastViewerError >= 2000) {
                        lastViewerError = now;
                        String src = message.sourceId() == null ? "" : message.sourceId();
                        int slash = src.lastIndexOf('/');
                        if (slash >= 0) src = src.substring(slash + 1);
                        String clean = (text == null ? "" : text).replace('\n', ' ').replace('\r', ' ');
                        if (clean.length() > 140) clean = clean.substring(0, 140) + "...";
                        trace("VIEWER_ERR " + src + ":" + message.lineNumber() + " " + clean);
                    }
                }
                return false;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams params) {
                if (view != game) {
                    filePathCallback.onReceiveValue(null);
                    return true;
                }
                clearFileChooser();
                pendingFileChooser = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain"});
                try {
                    startActivityForResult(intent, PICK_SAVE_IMPORT);
                } catch (RuntimeException error) {
                    clearFileChooser();
                    return false;
                }
                return true;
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
        destroyWebView(previousLauncher, "ReCollectioNLauncher");
        setContentView(game);
        postApplySystemBars(true);
        game.onResume();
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

    private static WebResourceResponse gameResource(ViewerBundle bundle, ResolvedRoots roots, String path,
                                                    boolean head, Map<String, String> headers, boolean forWebView, String addOnVersion) {
        boolean index = path == null || path.isEmpty() || path.equals("/") || path.equals("/index.html");
        boolean hasAddonViewer = roots != null && roots.roots.length > 0 && new File(roots.roots[0], "index.html").isFile();
        boolean useBundle = bundle != null && (!hasAddonViewer || GameFiles.compareVersions(bundle.version(), addOnVersion) >= 0);
        if (useBundle && (index || path.startsWith("/assets/"))) {
            String name = index ? "/index.html" : path;
            byte[] data = bundle.get(name);
            if (data == null) return error(404, "Not Found");
            String type = mime(name);
            Map<String, String> metadata = new HashMap<>();
            metadata.put("Cache-Control", "no-cache");
            if (!forWebView || head) metadata.put("Content-Length", Integer.toString(data.length));
            if (index) metadata.put("X-ReCollectioN-Source", "bundled");
            return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                    200, "OK", metadata, head ? empty() : new ByteArrayInputStream(data));
        }
        return resource(roots, index ? "/" : path, head, headers, forWebView);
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

    private static WebResourceResponse resource(ResolvedRoots roots, String path, boolean head, Map<String, String> headers, boolean forWebView) {
        if (path == null || !path.startsWith("/") || path.contains("\\") || path.indexOf('\0') >= 0) return error(400, "Bad Request");
        for (String part : path.split("/")) if (part.startsWith(".")) return error(400, "Bad Request");
        String name = path.equals("/") ? "index.html" : path.substring(1);
        for (int i = 0; i < roots.roots.length; i++) try {
            File file = new File(roots.roots[i], name).getCanonicalFile();
            if (file.getPath().startsWith(roots.prefixes[i]) && file.isFile()) {
                return stream(file, path, head, headers, forWebView);
            }
        } catch (IOException error) { return error(500, "Read Error"); }
        return error(404, "Not Found");
    }

    private static boolean isImmutablePath(String path) {
        return path.startsWith("/bg/") || path.startsWith("/pic/") || path.startsWith("/se/") ||
                path.startsWith("/voice/") || path.startsWith("/bgm/") || path.startsWith("/movie/") ||
                path.startsWith("/movie-hd/") ||
                path.startsWith("/live2d/") || path.startsWith("/ui/") || path.startsWith("/gallery/") ||
                path.startsWith("/clut/") || path.startsWith("/bgfx/") || path.startsWith("/fx/") ||
                path.startsWith("/lib/") || path.startsWith("/fonts/");
    }

    private static String rangeHeader(Map<String, String> request) {
        if (request == null) return null;
        for (Map.Entry<String, String> header : request.entrySet()) {
            if (header.getKey() != null && header.getKey().equalsIgnoreCase("Range")) return header.getValue();
        }
        return null;
    }

    private static long[] parseRange(String requested, long size) {
        long start = 0, end = size - 1;
        if (requested == null) return new long[]{start, end};
        Matcher m = RANGE.matcher(requested.trim());
        try {
            if (!m.matches() || (m.group(1).isEmpty() && m.group(2).isEmpty())) return null;
            if (!m.group(1).isEmpty()) {
                start = Long.parseLong(m.group(1));
                if (!m.group(2).isEmpty()) end = Math.min(end, Long.parseLong(m.group(2)));
            } else {
                long suffix = Long.parseLong(m.group(2));
                if (suffix == 0) return null;
                start = Math.max(0, size - suffix);
            }
            return start <= end ? new long[]{start, end} : null;
        } catch (NumberFormatException invalid) {
            return null;
        }
    }

    private static WebResourceResponse buildRangeResponse(String mimeType, String encoding, String cacheControl,
                                                          long size, long[] range, String requested,
                                                          boolean head, boolean forWebView, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        headers.put("Cache-Control", cacheControl);
        if (size == 0) {
            if (requested != null) {
                headers.put("Content-Range", "bytes */0");
                headers.put("Content-Length", "0");
                return new WebResourceResponse("text/plain", "UTF-8", 416, "Range Not Satisfiable", headers, empty());
            }
            if (!forWebView || head) headers.put("Content-Length", "0");
            return new WebResourceResponse(mimeType, encoding, 200, "OK", headers, empty());
        }
        if (range == null) {
            headers.put("Content-Range", "bytes */" + size);
            headers.put("Content-Length", "0");
            return new WebResourceResponse("text/plain", "UTF-8", 416, "Range Not Satisfiable", headers, empty());
        }
        long start = range[0], end = range[1];
        long length = end - start + 1;
        if (requested != null) headers.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
        // AndroidStreamReaderURLLoader computes Content-Length from available() and AddHeader()s WebResourceResponse headers.
        if (!forWebView || head) headers.put("Content-Length", Long.toString(length));
        return new WebResourceResponse(mimeType, encoding,
                requested == null ? 200 : 206, requested == null ? "OK" : "Partial Content", headers, body);
    }

    /**
     * Stream presented to Chromium's AndroidStreamReaderURLLoader: stays at byte 0 because
     * Chromium skips Range start itself and checks full size via available() before seeking.
     */
    static final class WebViewRangeStream extends FilterInputStream {
        private final FileChannel channel;
        private final long totalSize;
        private final long limit;
        private long position;

        WebViewRangeStream(FileInputStream fileStream, long totalSize, long endInclusive) {
            super(fileStream);
            this.channel = fileStream.getChannel();
            this.totalSize = totalSize;
            this.limit = Math.min(totalSize, endInclusive + 1);
        }

        WebViewRangeStream(InputStream in, long totalSize, long endInclusive) {
            super(in);
            this.channel = null;
            this.totalSize = totalSize;
            this.limit = Math.min(totalSize, endInclusive + 1);
        }

        @Override public int read() throws IOException {
            if (position >= limit) return -1;
            int value = super.read();
            if (value != -1) position++;
            return value;
        }

        @Override public int read(byte[] bytes, int offset, int count) throws IOException {
            if (count == 0) return 0;
            if (position >= limit) return -1;
            int max = (int) Math.min(count, limit - position);
            int read = super.read(bytes, offset, max);
            if (read > 0) position += read;
            return read;
        }

        @Override public long skip(long count) throws IOException {
            long target = Math.min(count, Math.max(0, totalSize - position));
            if (target <= 0) return 0;
            if (channel != null) {
                channel.position(position + target);
                position += target;
                return target;
            }
            long totalSkipped = 0;
            while (totalSkipped < target) {
                long skipped = super.skip(target - totalSkipped);
                if (skipped > 0) {
                    totalSkipped += skipped;
                    position += skipped;
                } else if (super.read() >= 0) {
                    totalSkipped++;
                    position++;
                } else {
                    break;
                }
            }
            return totalSkipped;
        }

        @Override public int available() {
            long avail = Math.max(0, limit - position);
            return (int) Math.min(Integer.MAX_VALUE, avail);
        }
    }

    static WebResourceResponse stream(File file, String path, boolean head, Map<String, String> request, boolean forWebView) throws IOException {
        long size = file.length();
        String requested = rangeHeader(request);
        if (requested != null && requested.contains(",")) requested = null;
        String mimeType = mime(file.getName());
        String encoding = mimeType.startsWith("text/") || mimeType.equals("application/json") ? "UTF-8" : null;
        String cacheControl = isImmutablePath(path) ? "public, max-age=86400" : "no-cache";
        long[] range = size == 0 ? null : parseRange(requested, size);
        if (size == 0 || range == null) {
            return buildRangeResponse(mimeType, encoding, cacheControl, size, null, requested, head, forWebView, empty());
        }
        long start = range[0], end = range[1];
        long length = end - start + 1;
        InputStream input = empty();
        if (!head) {
            FileInputStream fileStream = new FileInputStream(file);
            if (forWebView) {
                input = new WebViewRangeStream(fileStream, size, end);
            } else {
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
        }
        return buildRangeResponse(mimeType, encoding, cacheControl, size, range, requested, head, forWebView, input);
    }

    private static String mime(String name) {
        int dot = name.lastIndexOf('.');
        int slash = name.lastIndexOf('/');
        String ext = dot > slash ? name.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        String mime;
        switch (ext) {
            case "html": case "htm": mime = "text/html"; break;
            case "css": mime = "text/css"; break;
            case "js": case "mjs": mime = "text/javascript"; break;
            case "json": mime = "application/json"; break;
            case "svg": mime = "image/svg+xml"; break;
            case "png": mime = "image/png"; break;
            case "jpg": case "jpeg": mime = "image/jpeg"; break;
            case "webp": mime = "image/webp"; break;
            case "woff2": mime = "font/woff2"; break;
            case "woff": mime = "font/woff"; break;
            case "ttf": mime = "font/ttf"; break;
            case "otf": mime = "font/otf"; break;
            case "webm": mime = "video/webm"; break;
            case "mp4": mime = "video/mp4"; break;
            case "ogg": case "opus": mime = "audio/ogg"; break;
            case "m4a": mime = "audio/mp4"; break;
            case "mp3": mime = "audio/mpeg"; break;
            case "wav": mime = "audio/wav"; break;
            case "fnt": mime = "application/xml"; break;
            default: mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        }
        return mime == null ? "application/octet-stream" : mime;
    }

    private static InputStream empty() { return new ByteArrayInputStream(new byte[0]); }

    private static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, Collections.singletonMap("Content-Length", "0"), empty());
    }

    private void leaveGame(WebView current) {
        if (game != current) return;
        game = null;
        gameKeepScreenOn = false;
        updateKeepScreenOn();
        clearFileChooser();
        if (pendingProbe != null) { ui.removeCallbacks(pendingProbe); pendingProbe = null; }
        if (recoveryDialog != null) recoveryDialog.dismiss();
        showLauncher();
        destroyWebView(current, "ReCollectioNAndroid");
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && game != null) applySystemBars(true);
    }

    private void postApplySystemBars(boolean inGame) {
        Window w = getWindow();
        if (w == null) return;
        View decor = w.peekDecorView();
        if (decor == null) return;
        decor.post(() -> applySystemBars(inGame));
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars(boolean inGame) {
        try {
            Window w = getWindow();
            if (w == null || w.peekDecorView() == null) return;
            boolean hide = inGame && immersive;
            if (Build.VERSION.SDK_INT >= 30) {
                Api30.applySystemBars(w, hide);
            } else {
                int flags = hide
                        ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        : View.SYSTEM_UI_FLAG_VISIBLE;
                w.getDecorView().setSystemUiVisibility(flags);
            }
        } catch (Throwable error) {
            trace("SYSBAR_ERR " + error.getClass().getSimpleName());
        }
    }

    @Override public void onBackPressed() {
        if (game == null) {
            if (!InstallService.isBusy() && !storageBusy) super.onBackPressed();
            return;
        }
        WebView current = game;
        Runnable timeout = () -> {
            if (game != current || isFinishing() || isDestroyed()) return;
            trace("BACK_TIMEOUT");
            canResume = true;
            leaveGame(current);
        };
        ui.postDelayed(timeout, 1200);
        current.evaluateJavascript("window.recollectionBack?.() === true ? 1 : (window.recollectionRendererLost?.() ? 2 : 0)", handled -> {
            ui.removeCallbacks(timeout);
            if (game != current || isFinishing() || isDestroyed()) return;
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
        if (launcher != null) launcher.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        InstallService.clearReadyNotification(this);
        if (game != null) {
            game.onResume();
            applySystemBars(true);
            trace("MEDIA_FOREGROUND");
        }
        if (launcher != null) launcher.onResume();
        updateKeepScreenOn();
        syncMedia(game);
        syncMedia(launcher);
        refresh();
        if (pendingInstallApk != null) {
            if (pendingInstallApk.isFile() && getPackageManager().canRequestPackageInstalls()) {
                File apk = pendingInstallApk;
                pendingInstallApk = null;
                startApkInstallIntent(apk);
            } else if (!pendingInstallApk.isFile()) {
                pendingInstallApk = null;
            }
        }
        maybeLaunchPendingApk();
    }
}
