package io.recollection.mobile;

import android.app.*;
import android.content.Intent;
import android.os.IBinder;
import java.io.IOException;

/** Keeps the loopback server alive while the browser is in the foreground. */
public final class GameBrowserService extends Service {
    private static BrowserServer server;
    private static String serverConfig;
    private static volatile boolean active;
    private static final String STOP = "io.recollection.mobile.STOP_BROWSER";

    static boolean isRunning() { return active; }

    static void refreshNotification(android.content.Context context) {
        if (!active) return;
        try { context.startService(new Intent(context, GameBrowserService.class)); }
        catch (RuntimeException ignored) {}
    }

    static synchronized String open(BrowserServer.Source source, String language, String addOn, BrowserServer.Trace trace) throws IOException {
        String config = addOn + "|" + language;
        if (server != null && config.equals(serverConfig)) return server.entryUrl();
        closeServer();
        server = new BrowserServer(source, language, trace);
        serverConfig = config;
        return server.entryUrl();
    }

    static synchronized void closeServer() {
        if (server != null) server.close();
        server = null;
        serverConfig = null;
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            manager.createNotificationChannel(new NotificationChannel("offline-browser", "Offline browser mode", NotificationManager.IMPORTANCE_LOW));
        }
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, GameBrowserService.class).setAction(STOP),
                PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this, "offline-browser")
                .setContentTitle("ReCollectioN · browser mode")
                .setContentText("Serving the installed game on this phone.")
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Stop", stop).build())
                .build();
        startForeground(52955, notification);
        if (intent != null && STOP.equals(intent.getAction())) {
            active = false;
            stopForeground(true);
            stopSelf(id);
            return START_NOT_STICKY;
        }
        active = true;
        return START_NOT_STICKY;
    }

    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onDestroy() { active = false; closeServer(); super.onDestroy(); }
}
