package io.recollection.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/** Runs long-lived base/add-on downloads and imports in a foreground service so Android does not kill them. */
public final class InstallService extends Service {
    private static final String CHANNEL_ID = "install-progress";
    private static final int NOTIFICATION_ID = 52956;
    private static final int READY_NOTIFICATION_ID = 52957;
    private static final String ACTION_INSTALL = "io.recollection.mobile.INSTALL";
    private static final String ACTION_IMPORT = "io.recollection.mobile.IMPORT";
    private static final String ACTION_INSTALL_HD = "io.recollection.mobile.INSTALL_HD";
    private static final String ACTION_CANCEL = "io.recollection.mobile.CANCEL_INSTALL";

    interface Listener { void onStateChanged(); }

    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static final Object LOCK = new Object();
    private static volatile Listener listener;
    private static volatile boolean busy;
    private static volatile String status;
    private static volatile String problem;
    private static volatile String progressText;
    private static volatile int progressPercent = -1;
    private static volatile JSONObject latestCatalog;
    private static volatile File pendingApk;
    private static AtomicBoolean cancelFlag = new AtomicBoolean(false);
    private static long lastNotifyNs;
    private static int activeStartId;

    static boolean isBusy() { return busy; }
    static String status() { return status; }
    static String problem() { return problem; }
    static String progressText() { return progressText; }
    static int progressPercent() { return progressPercent; }
    static JSONObject latestCatalog() { return latestCatalog; }

    static void setListener(Listener next) { listener = next; }
    static void clearListener(Listener expected) { if (listener == expected) listener = null; }

    static void refreshNotification(Context context) {
        if (!busy) return;
        try { context.startService(new Intent(context, InstallService.class).setAction("io.recollection.mobile.REFRESH")); }
        catch (RuntimeException ignored) {}
    }

    static void clearIdleStatus() {
        synchronized (LOCK) {
            if (!busy) {
                status = null;
                problem = null;
                progressText = null;
                progressPercent = -1;
            }
        }
    }

    static File consumePendingApk() {
        synchronized (LOCK) {
            File apk = pendingApk;
            pendingApk = null;
            return apk;
        }
    }

    static void clearReadyNotification(Context context) {
        if (context == null) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(READY_NOTIFICATION_ID);
    }

    static boolean startInstall(Context context) {
        synchronized (LOCK) {
            if (busy) return false;
            busy = true;
            status = "preparing";
            problem = null;
            progressText = null;
            progressPercent = -1;
            pendingApk = null;
            cancelFlag = new AtomicBoolean(false);
        }
        clearReadyNotification(context);
        notifyListener();
        try {
            context.startForegroundService(new Intent(context, InstallService.class).setAction(ACTION_INSTALL));
        } catch (RuntimeException error) {
            synchronized (LOCK) {
                busy = false;
                status = "installError";
                problem = "Could not start background install service: " + error.getMessage();
                progressText = null;
                progressPercent = -1;
            }
            notifyListener();
            return false;
        }
        return true;
    }

    static boolean startInstallHd(Context context) {
        synchronized (LOCK) {
            if (busy) return false;
            busy = true;
            status = "preparing";
            problem = null;
            progressText = null;
            progressPercent = -1;
            cancelFlag = new AtomicBoolean(false);
        }
        notifyListener();
        try {
            context.startForegroundService(new Intent(context, InstallService.class).setAction(ACTION_INSTALL_HD));
        } catch (RuntimeException error) {
            synchronized (LOCK) {
                busy = false;
                status = "installError";
                problem = "Could not start background HD download service: " + error.getMessage();
                progressText = null;
                progressPercent = -1;
            }
            notifyListener();
            return false;
        }
        return true;
    }

    static boolean startImport(Context context, Uri tree) {
        if (tree == null) return false;
        synchronized (LOCK) {
            if (busy) return false;
            busy = true;
            status = "preparing";
            problem = null;
            progressText = null;
            progressPercent = -1;
            cancelFlag = new AtomicBoolean(false);
        }
        notifyListener();
        try {
            context.startForegroundService(new Intent(context, InstallService.class)
                    .setAction(ACTION_IMPORT)
                    .setData(tree)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (RuntimeException error) {
            synchronized (LOCK) {
                busy = false;
                status = "installError";
                problem = "Could not start background import service: " + error.getMessage();
                progressText = null;
                progressPercent = -1;
            }
            notifyListener();
            return false;
        }
        return true;
    }

    static void requestCancel() {
        cancelFlag.set(true);
        Thread abort = new Thread(GameFiles::abortActiveConnection, "recollection-abort-http");
        abort.setDaemon(true);
        abort.start();
        synchronized (LOCK) {
            if (busy) {
                progressText = "Cancelling…";
                progressPercent = -1;
            }
        }
        notifyListener();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_CANCEL.equals(action)) {
            requestCancel();
            if (!busy) stopSelf(startId);
            return START_NOT_STICKY;
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Game installation", NotificationManager.IMPORTANCE_LOW));
        }
        if ("io.recollection.mobile.REFRESH".equals(action)) {
            String msg;
            int pct;
            synchronized (LOCK) { msg = progressText; pct = progressPercent; }
            if (busy && manager != null) manager.notify(NOTIFICATION_ID, buildNotification(msg, pct));
            return START_NOT_STICKY;
        }
        startForeground(NOTIFICATION_ID, buildNotification("Preparing…", -1));
        synchronized (LOCK) { activeStartId = startId; }
        if (ACTION_INSTALL.equals(action)) {
            new Thread(() -> runInstall(startId), "recollection-install-svc").start();
        } else if (ACTION_INSTALL_HD.equals(action)) {
            new Thread(() -> runInstallHd(startId), "recollection-hd-svc").start();
        } else if (ACTION_IMPORT.equals(action)) {
            Uri tree = intent.getData();
            new Thread(() -> runImport(tree, startId), "recollection-import-svc").start();
        } else {
            finish(startId, "installError", "Invalid install request.");
        }
        return START_NOT_STICKY;
    }

    private void runInstall(int startId) {
        String finalStatus = "installError";
        String detail = null;
        try {
            AtomicBoolean cancelled = cancelFlag;
            updateProgress("Checking for updates…", -1, true);
            JSONObject feed = GameFiles.readCatalog();
            latestCatalog = feed;
            if (cancelled.get()) throw new GameFiles.CancelledException();
            File base = new File(getFilesDir(), "base");
            File addOns = new File(getFilesDir(), "addons");
            SharedPreferences prefs = getSharedPreferences("install", MODE_PRIVATE);
            if (!GameFiles.validBase(base) || !BaseInstaller.version(base).isEmpty()) {
                BaseInstaller.install(base, feed.getJSONObject("base"), (msg, pct) -> updateProgress(msg, pct, false), cancelled::get);
            }
            try {
                GameFiles.installOpening(new File(getFilesDir(), "media"), addOns, feed,
                        (msg, pct) -> updateProgress(msg, pct, false), cancelled::get);
            } catch (GameFiles.CancelledException cancelledError) {
                throw cancelledError;
            } catch (Exception ignored) {
                // Optional external opening video; keep installation successful even if Archive.org is unavailable.
            }
            GameFiles.mkdir(addOns);
            File installed = GameFiles.installAddOn(addOns, prefs.getString("addon", ""), feed,
                    (msg, pct) -> updateProgress(msg, pct, false), cancelled::get);
            if (!prefs.edit().putString("addon", installed.getName()).commit()) {
                throw new IOException("Could not save the selected update.");
            }
            if (GameFiles.hasAndroidUpdate(feed, installedVersionName(), installedVersionCode())) {
                File apk = GameFiles.downloadAndroidApk(new File(getFilesDir(), GameFiles.APK_UPDATES_DIR), feed,
                        (msg, pct) -> updateProgress(msg, pct, false), cancelled::get);
                synchronized (LOCK) {
                    pendingApk = apk;
                }
                finalStatus = "apkReady";
                showReadyNotification(GameFiles.androidUpdateVersion(feed));
            } else {
                finalStatus = "ready";
            }
        } catch (GameFiles.CancelledException cancelled) {
            finalStatus = "cancelled";
        } catch (Exception error) {
            detail = error.getMessage() == null ? error.toString() : error.getMessage();
        }
        finish(startId, finalStatus, detail);
    }

    private void runInstallHd(int startId) {
        String finalStatus = "installError";
        String detail = null;
        try {
            AtomicBoolean cancelled = cancelFlag;
            updateProgress("Checking catalog…", -1, true);
            JSONObject feed = GameFiles.readCatalog();
            latestCatalog = feed;
            if (cancelled.get()) throw new GameFiles.CancelledException();
            GameFiles.installHdMovies(new File(getFilesDir(), "media"), feed,
                    (msg, pct) -> updateProgress(msg, pct, false), cancelled::get);
            finalStatus = "ready";
        } catch (GameFiles.CancelledException cancelled) {
            finalStatus = "cancelled";
        } catch (Exception error) {
            detail = error.getMessage() == null ? error.toString() : error.getMessage();
        }
        finish(startId, finalStatus, detail);
    }

    private void runImport(Uri tree, int startId) {
        String finalStatus = "installError";
        String detail = null;
        File base = new File(getFilesDir(), "base");
        File stage = new File(getFilesDir(), "base-stage");
        File previous = new File(getFilesDir(), "base-previous");
        GameFiles.remove(stage);
        try {
            AtomicBoolean cancelled = cancelFlag;
            updateProgress("Importing base game…", -1, true);
            GameFiles.importBase(getContentResolver(), tree, stage, (msg, pct) -> updateProgress(msg, pct, false), cancelled::get);
            GameFiles.remove(previous);
            if (base.exists() && !base.renameTo(previous)) {
                throw new IOException("Could not replace the previous base folder.");
            }
            if (!stage.renameTo(base)) {
                BaseInstaller.recover(base);
                throw new IOException("Could not activate the imported base folder.");
            }
            GameFiles.remove(previous);
            finalStatus = null;
        } catch (GameFiles.CancelledException cancelled) {
            finalStatus = "cancelled";
        } catch (Exception error) {
            detail = error.getMessage() == null ? error.toString() : error.getMessage();
        } finally {
            GameFiles.remove(stage);
        }
        finish(startId, finalStatus, detail);
    }

    private void updateProgress(String message, int percent, boolean forceNotify) {
        synchronized (LOCK) {
            progressText = message;
            progressPercent = percent;
        }
        notifyListener();
        long now = System.nanoTime();
        if (forceNotify || now - lastNotifyNs >= 500000000L) {
            lastNotifyNs = now;
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification(message, percent));
        }
    }

    private void finish(int startId, String finalStatus, String detail) {
        synchronized (LOCK) {
            if (startId != activeStartId) return;
            stopForeground(true);
            stopSelf(startId);
            busy = false;
            status = finalStatus;
            problem = detail;
            progressText = null;
            progressPercent = -1;
        }
        notifyListener();
    }

    private Notification buildNotification(String text, int percent) {
        Intent openIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPending = PendingIntent.getActivity(this, 0, openIntent, PendingIntent.FLAG_IMMUTABLE);
        PendingIntent cancelPending = PendingIntent.getService(this, 2,
                new Intent(this, InstallService.class).setAction(ACTION_CANCEL), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("ReCollectioN")
                .setContentText(text == null ? "Installing…" : text)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentIntent(openPending)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setProgress(100, Math.max(0, percent), percent < 0)
                .addAction(new Notification.Action.Builder(null, "Cancel", cancelPending).build())
                .build();
    }

    private String installedVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName == null ? "" : info.versionName;
        } catch (Throwable ignored) {
            return "";
        }
    }

    @SuppressWarnings("deprecation")
    private int installedVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? (int) info.getLongVersionCode() : info.versionCode;
        } catch (Throwable ignored) {
            return 0;
        }
    }

    private void showReadyNotification(String version) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Game installation", NotificationManager.IMPORTANCE_LOW));
        Intent openIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPending = PendingIntent.getActivity(this, 1, openIntent, PendingIntent.FLAG_IMMUTABLE);
        String verText = version == null || version.isEmpty() ? "" : " " + version;
        Notification note = new Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("ReCollectioN update ready")
                .setContentText("Tap to install app update" + verText)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentIntent(openPending)
                .setAutoCancel(true)
                .build();
        manager.notify(READY_NOTIFICATION_ID, note);
    }

    private static void notifyListener() {
        Listener current = listener;
        if (current != null) UI.post(current::onStateChanged);
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
