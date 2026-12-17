package io.recollection.mobile;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.*;
import org.json.JSONObject;

final class GameFiles {
    static final String RELEASES = "https://github.com/Jokerister/ReCollectioN/releases/";
    static final String APK_UPDATES_DIR = "apk-updates";
    private static final long MAX_ARCHIVE = 256L * 1024 * 1024;
    private static final long MAX_APK = 128L * 1024 * 1024;
    private static final long MAX_EXTRACTED = 512L * 1024 * 1024;
    private static final Pattern CONTENT_RANGE = Pattern.compile("bytes ([0-9]+)-([0-9]+)/([0-9]+)");
    private static final Pattern APK_NAME = Pattern.compile("^ReCollectioN-Android-([0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8})\\.apk$");
    private static final String[] BASE_FILES = {"data/index.json", "ui/sprites.json", "lib/live2dcubismcore.min.js", "live2d/index.json"};
    private static volatile HttpURLConnection activeConnection;

    static void setActiveConnection(HttpURLConnection conn) { activeConnection = conn; }
    static void clearActiveConnection(HttpURLConnection conn) { if (activeConnection == conn) activeConnection = null; }
    static void abortActiveConnection() {
        HttpURLConnection conn = activeConnection;
        if (conn != null) {
            try { conn.disconnect(); } catch (Throwable ignored) {}
        }
    }

    static final class CancelledException extends IOException {
        CancelledException() { super("Cancelled"); }
    }

    interface Progress { void show(String message); }

    static JSONObject readCatalog() throws Exception {
        try (InputStream in = open(RELEASES + "latest/download/feed.json"); ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            copy(in, buffer, 64 * 1024, null);
            return new JSONObject(buffer.toString("UTF-8"));
        }
    }

    static boolean validBase(File root) {
        for (String file : BASE_FILES) if (!new File(root, file).isFile()) return false;
        return true;
    }

    static boolean validAddOn(File root) {
        return root != null && new File(root, "viewer/dist/index.html").isFile() &&
                new File(root, "Update/i18n/manifest.json").isFile();
    }

    static File installAddOn(File root, String current, Progress progress) throws Exception {
        return installAddOn(root, current, readCatalog(), (msg, pct) -> progress.show(msg), () -> false);
    }

    static File installAddOn(File root, String current, JSONObject feed, BaseInstaller.Progress progress, BooleanSupplier cancelled) throws Exception {
        JSONObject addOn = feed.getJSONObject("addOn");
        JSONObject archive = addOn.getJSONObject("archive");
        String version = addOn.getString("version");
        if (!version.matches("[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}")) throw new IOException("Invalid update version.");
        String expectedName = "ReCollectioN-AddOn-" + version + ".zip";
        String archiveUrl = archive.getString("url");
        URL parsedUrl = new URL(archiveUrl);
        long size = archive.getLong("size");
        String hash = archive.getString("sha256").toLowerCase(Locale.ROOT);
        if (!expectedName.equals(archive.getString("name")) ||
                !"https".equals(parsedUrl.getProtocol()) ||
                !"github.com".equals(parsedUrl.getHost()) ||
                !parsedUrl.getPath().matches("/Jokerister/ReCollectioN/releases/download/v[0-9.]+/" + Pattern.quote(expectedName)) ||
                size <= 0 || size > MAX_ARCHIVE || !hash.matches("[0-9a-f]{64}")) {
            throw new IOException("Invalid update catalog.");
        }
        if (current.matches("[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}") && compareVersions(version, current) < 0 && validAddOn(new File(root, current))) {
            return new File(root, current);
        }
        File installed = new File(root, version);
        if (validAddOn(installed)) {
            cleanupOldAddOns(root, version);
            return installed;
        }
        File legacyPart = new File(root, "download.part");
        if (legacyPart.exists()) remove(legacyPart);
        File download = new File(root, "addon-" + version + ".part");
        File stage = new File(root, "update-stage");
        remove(stage);
        mkdir(stage);
        boolean deleteDownload = false;
        try {
            checkCancelled(cancelled);
            long offset = download.length();
            if (offset > size) {
                if (!download.delete()) throw new IOException("Could not replace an invalid add-on download.");
                offset = 0;
            }
            if (offset < size) {
                HttpURLConnection connection = openRange(archiveUrl, offset, size, false);
                setActiveConnection(connection);
                try {
                    boolean resumed = connection.getResponseCode() == 206;
                    long done = resumed ? offset : 0;
                    byte[] buffer = new byte[64 * 1024];
                    long last = 0;
                    try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(download, resumed)) {
                        for (int count; (count = in.read(buffer)) != -1;) {
                            checkCancelled(cancelled);
                            if (count > size - done) throw new IOException("Update exceeded declared size.");
                            out.write(buffer, 0, count);
                            done += count;
                            long now = System.nanoTime();
                            if (now - last > 300000000L) {
                                int percent = (int) (done * 100 / size);
                                progress.show("Downloading add-on " + version + " · " + percent + "%", percent);
                                last = now;
                            }
                        }
                    }
                    if (done != size) throw new IOException("Incomplete update download.");
                } finally {
                    clearActiveConnection(connection);
                    connection.disconnect();
                }
            }
            progress.show("Verifying add-on " + version + "…", -1);
            if (!hash.contentEquals(sha256(download, cancelled))) {
                deleteDownload = true;
                throw new IOException("Update checksum did not match.");
            }
            progress.show("Unpacking add-on " + version + "…", -1);
            unzip(download, stage, cancelled);
            if (!validAddOn(stage)) throw new IOException("The update is missing viewer or translation files.");
            if (installed.exists()) remove(installed);
            if (!stage.renameTo(installed)) throw new IOException("Could not activate the update.");
            deleteDownload = true;
            cleanupOldAddOns(root, version);
            return installed;
        } catch (CancelledException cancelledError) {
            throw cancelledError;
        } catch (IOException | RuntimeException error) {
            if (deleteDownload) remove(download);
            throw error;
        } finally {
            if (deleteDownload) remove(download);
            remove(stage);
        }
    }

    private static final class AndroidUpdate {
        final String version;
        final int versionCode;
        final String name;
        final String url;
        final long size;
        final String sha256;

        AndroidUpdate(String version, int versionCode, String name, String url, long size, String sha256) {
            this.version = version;
            this.versionCode = versionCode;
            this.name = name;
            this.url = url;
            this.size = size;
            this.sha256 = sha256;
        }
    }

    private static AndroidUpdate parseAndroidUpdate(JSONObject feed) {
        if (feed == null) return null;
        JSONObject android = feed.optJSONObject("android");
        if (android == null) return null;
        JSONObject archive = android.optJSONObject("archive");
        if (archive == null) return null;
        String version = android.optString("version");
        if (!version.matches("[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}")) return null;
        String expectedName = "ReCollectioN-Android-" + version + ".apk";
        String name = archive.optString("name");
        String archiveUrl = archive.optString("url");
        long size = archive.optLong("size");
        String hash = archive.optString("sha256").toLowerCase(Locale.ROOT);
        int versionCode = android.optInt("versionCode", 0);
        if (!expectedName.equals(name) || size <= 0 || size > MAX_APK || !hash.matches("[0-9a-f]{64}")) {
            return null;
        }
        try {
            URL parsedUrl = new URL(archiveUrl);
            if (!"https".equals(parsedUrl.getProtocol()) ||
                    !"github.com".equals(parsedUrl.getHost()) ||
                    !parsedUrl.getPath().matches("/Jokerister/ReCollectioN/releases/download/v[0-9.]+/" + Pattern.quote(expectedName))) {
                return null;
            }
        } catch (MalformedURLException invalid) {
            return null;
        }
        return new AndroidUpdate(version, versionCode, name, archiveUrl, size, hash);
    }

    static boolean hasAndroidUpdate(JSONObject feed, String currentVersion, int currentVersionCode) {
        AndroidUpdate u = parseAndroidUpdate(feed);
        if (u == null) return false;
        if (u.versionCode > 0 && currentVersionCode > 0) {
            return u.versionCode > currentVersionCode;
        }
        return BaseInstaller.newer(u.version, currentVersion == null ? "" : currentVersion);
    }

    static String androidUpdateVersion(JSONObject feed) {
        AndroidUpdate u = parseAndroidUpdate(feed);
        return u == null ? "" : u.version;
    }

    static long androidUpdateSize(JSONObject feed) {
        AndroidUpdate u = parseAndroidUpdate(feed);
        return u == null ? 0L : u.size;
    }

    static File downloadAndroidApk(File updatesDir, JSONObject feed, BaseInstaller.Progress progress, BooleanSupplier cancelled) throws Exception {
        AndroidUpdate u = parseAndroidUpdate(feed);
        if (u == null) throw new IOException("Invalid Android update catalog.");
        mkdir(updatesDir);
        File target = new File(updatesDir, u.name);
        if (target.isFile() && target.length() == u.size) {
            progress.show("Verifying app " + u.version + "…", -1);
            if (u.sha256.contentEquals(sha256(target, cancelled))) {
                cleanupOldApks(updatesDir, u.name);
                return target;
            }
            remove(target);
        }
        File part = new File(updatesDir, u.name + ".part");
        boolean deletePart = false;
        try {
            checkCancelled(cancelled);
            long offset = part.length();
            if (offset > u.size) {
                if (!part.delete()) throw new IOException("Could not replace an invalid app update download.");
                offset = 0;
            }
            if (offset < u.size) {
                HttpURLConnection connection = openRange(u.url, offset, u.size, false);
                setActiveConnection(connection);
                try {
                    boolean resumed = connection.getResponseCode() == 206;
                    long done = resumed ? offset : 0;
                    byte[] buffer = new byte[64 * 1024];
                    long last = 0;
                    try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(part, resumed)) {
                        for (int count; (count = in.read(buffer)) != -1;) {
                            checkCancelled(cancelled);
                            if (count > u.size - done) throw new IOException("App update exceeded declared size.");
                            out.write(buffer, 0, count);
                            done += count;
                            long now = System.nanoTime();
                            if (now - last > 300000000L) {
                                int percent = (int) (done * 100 / u.size);
                                progress.show("Downloading app " + u.version + " · " + percent + "%", percent);
                                last = now;
                            }
                        }
                    }
                    if (done != u.size) throw new IOException("Incomplete app update download.");
                } finally {
                    clearActiveConnection(connection);
                    connection.disconnect();
                }
            }
            progress.show("Verifying app " + u.version + "…", -1);
            if (!u.sha256.contentEquals(sha256(part, cancelled))) {
                deletePart = true;
                throw new IOException("App update checksum did not match.");
            }
            if (target.exists()) remove(target);
            if (!part.renameTo(target)) {
                deletePart = true;
                throw new IOException("Could not save the app update.");
            }
            cleanupOldApks(updatesDir, u.name);
            return target;
        } catch (CancelledException cancelledError) {
            throw cancelledError;
        } catch (IOException | RuntimeException error) {
            if (deletePart) remove(part);
            throw error;
        }
    }

    static void cleanupOldApks(File updatesDir, String keepName) {
        File[] children = updatesDir == null ? null : updatesDir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (!child.getName().equals(keepName)) remove(child);
        }
    }

    static void cleanupInstalledApks(File updatesDir, String currentVersion) {
        if (updatesDir == null || !updatesDir.isDirectory() || currentVersion == null || currentVersion.isEmpty()) return;
        File[] children = updatesDir.listFiles();
        if (children == null) return;
        for (File child : children) {
            String name = child.getName();
            String apkName = name.endsWith(".part") ? name.substring(0, name.length() - 5) : name;
            Matcher m = APK_NAME.matcher(apkName);
            if (m.matches() && compareVersions(m.group(1), currentVersion) <= 0) {
                remove(child);
            }
        }
    }

    static void installOpening(File mediaRoot, File addOnsRoot, JSONObject feed, BaseInstaller.Progress progress, BooleanSupplier cancelled) throws Exception {
        JSONObject base = feed == null ? null : feed.optJSONObject("base");
        JSONObject opening = base == null ? null : base.optJSONObject("opening");
        if (opening == null) return;
        String name = opening.optString("name");
        String archiveUrl = opening.optString("url");
        long size = opening.optLong("size");
        String hash = opening.optString("sha256").toLowerCase(Locale.ROOT);
        URL parsedUrl = new URL(archiveUrl);
        String host = parsedUrl.getHost();
        if (!"opening.webm".equals(name) || !"https".equals(parsedUrl.getProtocol()) ||
                !(host.equals("archive.org") || host.endsWith(".archive.org")) ||
                size <= 0 || size > 64L * 1024 * 1024 || !hash.matches("[0-9a-f]{64}")) {
            return;
        }
        File target = new File(mediaRoot, "movie/opening.webm");
        if (target.isFile() && target.length() == size && hash.contentEquals(sha256(target, cancelled))) {
            return;
        }
        if (addOnsRoot != null && addOnsRoot.isDirectory()) {
            File[] children = addOnsRoot.listFiles();
            if (children != null) {
                for (File child : children) {
                    checkCancelled(cancelled);
                    File candidate = new File(child, "Update/movie/opening.webm");
                    if (candidate.isFile() && candidate.length() == size && hash.contentEquals(sha256(candidate, cancelled))) {
                        mkdir(target.getParentFile());
                        File temp = new File(target.getPath() + ".tmp");
                        try {
                            try (InputStream in = new BufferedInputStream(new FileInputStream(candidate));
                                 OutputStream out = new BufferedOutputStream(new FileOutputStream(temp))) {
                                copy(in, out, size, null, cancelled);
                            }
                            if (target.exists()) target.delete();
                            if (temp.renameTo(target)) return;
                        } finally {
                            temp.delete();
                        }
                    }
                }
            }
        }
        mkdir(target.getParentFile());
        File download = new File(mediaRoot, "opening.webm.part");
        boolean deleteDownload = false;
        try {
            checkCancelled(cancelled);
            long offset = download.length();
            if (offset > size) {
                if (!download.delete()) return;
                offset = 0;
            }
            if (offset < size) {
                HttpURLConnection connection = openRange(archiveUrl, offset, size, true);
                setActiveConnection(connection);
                try {
                    boolean resumed = connection.getResponseCode() == 206;
                    long done = resumed ? offset : 0;
                    byte[] buffer = new byte[64 * 1024];
                    long last = 0;
                    try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(download, resumed)) {
                        for (int count; (count = in.read(buffer)) != -1;) {
                            checkCancelled(cancelled);
                            if (count > size - done) throw new IOException("Opening video exceeded declared size.");
                            out.write(buffer, 0, count);
                            done += count;
                            long now = System.nanoTime();
                            if (now - last > 300000000L) {
                                int percent = (int) (done * 100 / size);
                                progress.show("Downloading opening video · " + percent + "%", percent);
                                last = now;
                            }
                        }
                    }
                    if (done != size) throw new IOException("Incomplete opening download.");
                } finally {
                    clearActiveConnection(connection);
                    connection.disconnect();
                }
            }
            progress.show("Verifying opening video…", -1);
            if (!hash.contentEquals(sha256(download, cancelled))) {
                deleteDownload = true;
                throw new IOException("Opening checksum did not match.");
            }
            if (target.exists()) target.delete();
            if (!download.renameTo(target)) throw new IOException("Could not save opening video.");
        } catch (CancelledException cancelledError) {
            throw cancelledError;
        } catch (IOException | RuntimeException error) {
            if (deleteDownload) remove(download);
            throw error;
        }
    }

    static boolean validHdMovies(File mediaRoot) {
        return validHdMovies(mediaRoot, null);
    }

    static boolean validHdMovies(File mediaRoot, String expectedVersion) {
        if (mediaRoot == null) return false;
        File dir = new File(mediaRoot, "movie-hd");
        if (!new File(dir, "index.json").isFile()) return false;
        if (expectedVersion == null || expectedVersion.isEmpty()) return true;
        File marker = new File(dir, ".version");
        if (!marker.isFile()) return false;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(new FileInputStream(marker), "UTF-8"))) {
            String line = reader.readLine();
            return expectedVersion.equals(line == null ? "" : line.trim());
        } catch (IOException error) {
            return false;
        }
    }

    static void installHdMovies(File mediaRoot, JSONObject feed, BaseInstaller.Progress progress, BooleanSupplier cancelled) throws Exception {
        JSONObject base = feed == null ? null : feed.optJSONObject("base");
        JSONObject hd = base == null ? null : base.optJSONObject("hdMovies");
        if (hd == null) throw new IOException("HD video pack is not available in the catalog.");
        String version = hd.optString("version");
        String name = hd.optString("name");
        String archiveUrl = hd.optString("url");
        long size = hd.optLong("size");
        String hash = hd.optString("sha256").toLowerCase(Locale.ROOT);
        URL parsedUrl = new URL(archiveUrl);
        if (!version.matches("[0-9A-Za-z._-]{1,16}") ||
                !name.matches("ReZERO-LIM-HD-v[0-9]+\\.zip") ||
                !"https".equals(parsedUrl.getProtocol()) ||
                !"github.com".equals(parsedUrl.getHost()) ||
                !parsedUrl.getPath().matches("/fpqc/rezero-lim-en/releases/download/hd-v[0-9]+/" + Pattern.quote(name)) ||
                size <= 0 || size > 3L * 1024 * 1024 * 1024 || !hash.matches("[0-9a-f]{64}")) {
            throw new IOException("Invalid HD video pack catalog entry.");
        }
        if (validHdMovies(mediaRoot, version)) return;

        mkdir(mediaRoot);
        File download = new File(mediaRoot, "hd-v" + version + ".part");
        File stage = new File(mediaRoot, "movie-hd-stage");
        File backup = new File(mediaRoot, "movie-hd-old");
        remove(stage);
        remove(backup);
        boolean deleteDownload = false;
        try {
            checkCancelled(cancelled);
            long offset = download.length();
            if (offset > size) {
                if (!download.delete()) throw new IOException("Could not replace an invalid HD download.");
                offset = 0;
            }
            long needed = (size - offset) + size + 256L * 1024 * 1024;
            if (mediaRoot.getUsableSpace() < needed) {
                throw new IOException("Not enough free space for HD videos (about 3.2 GB free required during installation).");
            }
            if (offset < size) {
                HttpURLConnection connection = openRange(archiveUrl, offset, size, false);
                setActiveConnection(connection);
                try {
                    boolean resumed = connection.getResponseCode() == 206;
                    long done = resumed ? offset : 0;
                    byte[] buffer = new byte[64 * 1024];
                    long last = 0;
                    try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(download, resumed)) {
                        for (int count; (count = in.read(buffer)) != -1;) {
                            checkCancelled(cancelled);
                            if (count > size - done) throw new IOException("HD video pack exceeded declared size.");
                            out.write(buffer, 0, count);
                            done += count;
                            long now = System.nanoTime();
                            if (now - last > 300000000L) {
                                int percent = (int) (done * 100 / size);
                                progress.show("Downloading HD videos · " + percent + "%", percent);
                                last = now;
                            }
                        }
                    }
                    if (done != size) throw new IOException("Incomplete HD video download.");
                } finally {
                    clearActiveConnection(connection);
                    connection.disconnect();
                }
            }
            progress.show("Verifying HD videos…", -1);
            if (!hash.contentEquals(sha256(download, cancelled))) {
                deleteDownload = true;
                throw new IOException("HD video checksum did not match.");
            }
            mkdir(stage);
            long remaining = 2500L * 1024 * 1024;
            int entries = 0;
            try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(new FileInputStream(download)))) {
                for (ZipEntry entry; (entry = zip.getNextEntry()) != null; zip.closeEntry()) {
                    checkCancelled(cancelled);
                    String entryName = entry.getName();
                    if (++entries > 500 || !entryName.startsWith("movie-hd/") || entryName.indexOf('\\') >= 0) {
                        throw new IOException("Unexpected file in HD video pack.");
                    }
                    File output = new File(stage, entryName).getCanonicalFile();
                    if (!output.getPath().startsWith(stage.getCanonicalPath() + File.separator)) {
                        throw new IOException("Invalid HD video path.");
                    }
                    if (entry.isDirectory()) {
                        mkdir(output);
                    } else {
                        mkdir(output.getParentFile());
                        try (OutputStream out = new BufferedOutputStream(new FileOutputStream(output))) {
                            remaining -= copy(zip, out, remaining, null, cancelled);
                        }
                    }
                    if (entries == 1 || entries % 5 == 0 || entries >= 154) {
                        int percent = Math.min(100, entries * 100 / 154);
                        progress.show("Unpacking HD videos · " + Math.min(entries, 154) + "/154", percent);
                    }
                }
            }
            File stagedHd = new File(stage, "movie-hd");
            if (!new File(stagedHd, "index.json").isFile()) {
                throw new IOException("HD video pack is missing index.json.");
            }
            try (OutputStream marker = new FileOutputStream(new File(stagedHd, ".version"))) {
                marker.write((version + "\n").getBytes("UTF-8"));
            }
            File target = new File(mediaRoot, "movie-hd");
            if (target.exists() && !target.renameTo(backup)) {
                remove(target);
            }
            if (!stagedHd.renameTo(target)) {
                if (backup.exists() && !target.exists()) backup.renameTo(target);
                throw new IOException("Could not activate HD video pack.");
            }
            remove(backup);
            deleteDownload = true;
            File[] mediaChildren = mediaRoot.listFiles();
            if (mediaChildren != null) {
                for (File child : mediaChildren) {
                    if (child.isFile() && child.getName().startsWith("hd-") && child.getName().endsWith(".part")) {
                        remove(child);
                    }
                }
            }
        } catch (CancelledException cancelledError) {
            throw cancelledError;
        } catch (IOException | RuntimeException error) {
            if (deleteDownload) remove(download);
            throw error;
        } finally {
            if (deleteDownload) remove(download);
            remove(stage);
            remove(backup);
        }
    }

    static void cleanupOldAddOns(File root, String keepVersion) {
        File[] children = root.listFiles();
        if (children == null) return;
        for (File child : children) {
            String name = child.getName();
            if (child.isDirectory() && name.matches("[0-9]+\\.[0-9]+\\.[0-9]+") && !name.equals(keepVersion)) {
                remove(child);
            } else if (child.isFile() && name.startsWith("addon-") && name.endsWith(".part") &&
                    !name.equals("addon-" + keepVersion + ".part")) {
                remove(child);
            }
        }
    }

    private static void checkCancelled(BooleanSupplier cancelled) throws IOException {
        if (cancelled != null && cancelled.getAsBoolean()) throw new CancelledException();
    }

    private static String sha256(File file, BooleanSupplier cancelled) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[64 * 1024];
        try (InputStream in = new FileInputStream(file)) {
            for (int count; (count = in.read(buffer)) != -1;) {
                checkCancelled(cancelled);
                digest.update(buffer, 0, count);
            }
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        return hex.toString();
    }

    static int compareVersions(String first, String second) {
        if (first == null || first.trim().isEmpty()) return (second == null || second.trim().isEmpty()) ? 0 : -1;
        if (second == null || second.trim().isEmpty()) return 1;
        String[] a = first.trim().split("\\."), b = second.trim().split("\\.");
        int len = Math.max(a.length, b.length);
        for (int i = 0; i < len; i++) {
            int ai, bi;
            try {
                ai = i < a.length ? Integer.parseInt(a[i]) : 0;
                bi = i < b.length ? Integer.parseInt(b[i]) : 0;
            } catch (NumberFormatException error) {
                return -1;
            }
            int comparison = Integer.compare(ai, bi);
            if (comparison != 0) return comparison;
        }
        return 0;
    }

    private static boolean allowedDownloadHost(String host, boolean allowArchive) {
        if (host.equals("github.com") || host.endsWith(".githubusercontent.com")) return true;
        return allowArchive && (host.equals("archive.org") || host.endsWith(".archive.org"));
    }

    private static HttpURLConnection openRange(String address, long offset, long size, boolean allowArchive) throws IOException {
        URL url = new URL(address);
        for (int hop = 0; hop < 6; hop++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || !allowedDownloadHost(host, allowArchive)) {
                throw new IOException("Unexpected download host.");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (allowArchive) connection.setRequestProperty("User-Agent", "ReCollectioN-Android/1.0");
            if (offset > 0) connection.setRequestProperty("Range", "bytes=" + offset + "-");
            int status = connection.getResponseCode();
            if (status == 200) return connection;
            if (status == 206 && offset > 0) {
                String range = connection.getHeaderField("Content-Range");
                Matcher match = CONTENT_RANGE.matcher(range == null ? "" : range);
                if (match.matches() && match.group(1).equals(Long.toString(offset)) &&
                        match.group(2).equals(Long.toString(size - 1)) && match.group(3).equals(Long.toString(size))) return connection;
            }
            String location = connection.getHeaderField("Location");
            connection.disconnect();
            if (status < 300 || status > 399 || location == null) throw new IOException("Download failed (HTTP " + status + ").");
            url = new URL(url, location);
        }
        throw new IOException("Too many download redirects.");
    }

    private static InputStream open(String address) throws IOException {
        URL url = new URL(address);
        for (int hop = 0; hop < 6; hop++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) ||
                    !(host.equals("github.com") || host.endsWith(".githubusercontent.com"))) throw new IOException("Unexpected download host.");
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(false);
            int status = connection.getResponseCode();
            if (status == 200) return new FilterInputStream(connection.getInputStream()) {
                @Override public void close() throws IOException { try { super.close(); } finally { connection.disconnect(); } }
            };
            String location = connection.getHeaderField("Location");
            connection.disconnect();
            if (status < 300 || status > 399 || location == null) throw new IOException("Download failed (HTTP " + status + ").");
            url = new URL(url, location);
        }
        throw new IOException("Too many download redirects.");
    }

    private static void unzip(File archive, File root, BooleanSupplier cancelled) throws IOException {
        long remaining = MAX_EXTRACTED;
        int entries = 0;
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(new FileInputStream(archive)))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; zip.closeEntry()) {
                checkCancelled(cancelled);
                String name = entry.getName();
                if (++entries > 20000 || !(name.startsWith("viewer/dist/") || name.startsWith("Update/")) || name.indexOf('\\') >= 0)
                    throw new IOException("Unexpected file in update.");
                File output = new File(root, name).getCanonicalFile();
                if (!output.getPath().startsWith(root.getCanonicalPath() + File.separator)) throw new IOException("Invalid update path.");
                if (entry.isDirectory()) mkdir(output);
                else {
                    mkdir(output.getParentFile());
                    try (OutputStream out = new BufferedOutputStream(new FileOutputStream(output))) { remaining -= copy(zip, out, remaining, null, cancelled); }
                }
            }
        }
    }

    static void importBase(ContentResolver resolver, Uri tree, File stage, BaseInstaller.Progress progress, BooleanSupplier cancelled) throws IOException {
        checkCancelled(cancelled);
        String rootId = DocumentsContract.getTreeDocumentId(tree);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, rootId);
        String[] columns = {DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE};
        Set<String> required = new HashSet<>(Arrays.asList("data", "ui", "lib", "live2d"));
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            if (cursor == null) throw new IOException("Could not read the selected folder.");
            while (cursor.moveToNext()) {
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(1))) required.remove(cursor.getString(0));
            }
        }
        if (!required.isEmpty()) throw new IOException("Select the extracted viewer/public folder containing data, ui, lib and live2d.");
        File parent = stage.getParentFile();
        if (parent != null && parent.getUsableSpace() < 4L * 1024 * 1024 * 1024) {
            throw new IOException("Not enough free space to import the base game (at least 4 GB free required).");
        }
        mkdir(stage);
        copyTree(resolver, tree, rootId, stage, progress, 0, cancelled);
        if (!validBase(stage)) throw new IOException("Select the extracted viewer/public folder containing data, ui, lib and live2d.");
    }

    private static void copyTree(ContentResolver resolver, Uri tree, String id, File target, BaseInstaller.Progress progress, int depth, BooleanSupplier cancelled) throws IOException {
        checkCancelled(cancelled);
        if (depth > 25) throw new IOException("Folder structure is too deeply nested.");
        String[] columns = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE};
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id);
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            if (cursor == null) throw new IOException("Could not read the selected folder.");
            while (cursor.moveToNext()) {
                checkCancelled(cancelled);
                String child = cursor.getString(0), name = cursor.getString(1), type = cursor.getString(2);
                if (name == null || name.isEmpty() || name.startsWith(".") || name.contains("/") || name.contains("\\")) continue;
                if (depth == 0 && (name.equals("i18n") || name.equals("dist") || name.equals("node_modules"))) continue;
                File output = new File(target, name);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(type)) {
                    if (depth == 0) progress.show("Importing base: " + name + "…", -1);
                    mkdir(output);
                    copyTree(resolver, tree, child, output, progress, depth + 1, cancelled);
                } else {
                    Uri document = DocumentsContract.buildDocumentUriUsingTree(tree, child);
                    try (InputStream in = resolver.openInputStream(document); OutputStream out = new BufferedOutputStream(new FileOutputStream(output))) {
                        if (in == null) throw new IOException("Could not read " + name);
                        copy(in, out, Long.MAX_VALUE, null, cancelled);
                    }
                }
            }
        }
    }

    static long directorySize(File file) {
        if (file == null || !file.exists()) return 0;
        if (file.isFile()) return file.length();
        long sum = 0;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) sum += directorySize(child);
        return sum;
    }

    static void mkdir(File folder) throws IOException {
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Could not create " + folder.getName());
    }

    static void remove(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) remove(child);
        file.delete();
    }

    private static long copy(InputStream in, OutputStream out, long limit, MessageDigest digest) throws IOException {
        return copy(in, out, limit, digest, null);
    }

    private static long copy(InputStream in, OutputStream out, long limit, MessageDigest digest, BooleanSupplier cancelled) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        for (int count; (count = in.read(buffer)) != -1;) {
            checkCancelled(cancelled);
            if (count > limit - total) throw new IOException("File exceeds the declared size.");
            out.write(buffer, 0, count);
            if (digest != null) digest.update(buffer, 0, count);
            total += count;
        }
        return total;
    }
}
