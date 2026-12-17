package io.recollection.mobile;

import java.io.*;
import java.net.*;
import java.nio.channels.SeekableByteChannel;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.regex.*;
import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZFile;
import org.apache.commons.compress.utils.MultiReadOnlySeekableByteChannel;
import org.json.*;

final class BaseInstaller {
    private static final long GIB = 1024L * 1024 * 1024;
    private static final Pattern PUBLIC_FILE = Pattern.compile("^(?:[^/]+/)?viewer/public/(.+)$");
    private static final Pattern CONTENT_RANGE = Pattern.compile("bytes ([0-9]+)-([0-9]+)/([0-9]+)");

    interface Progress { void show(String message, int percent); }

    static String version(File base) {
        try { return new String(Files.readAllBytes(new File(base, ".installed-version").toPath()), java.nio.charset.StandardCharsets.US_ASCII).trim(); }
        catch (IOException unused) { return ""; }
    }

    static void recover(File base) {
        File previous = new File(base.getParentFile(), "base-previous");
        if (!base.exists() && GameFiles.validBase(previous)) previous.renameTo(base);
    }

    static void install(File base, JSONObject metadata, Progress progress) throws Exception {
        install(base, metadata, progress, () -> false);
    }

    static void install(File base, JSONObject metadata, Progress progress, BooleanSupplier cancelled) throws Exception {
        String version = metadata.getString("version");
        if (!version.matches("[0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,5}")) throw new IOException("Invalid base version.");
        String current = version(base);
        if (GameFiles.validBase(base) && (current.isEmpty() || compare(current, version) >= 0)) return;
        JSONArray items = metadata.getJSONArray("parts");
        if (items.length() == 0 || items.length() > 32) throw new IOException("Invalid base archive volume count.");
        File parent = base.getParentFile();
        String expectedDir = "base-downloads-" + version;
        File[] existing = parent.listFiles();
        if (existing != null) {
            for (File child : existing) {
                if (child.isDirectory() && child.getName().startsWith("base-downloads-") && !child.getName().equals(expectedDir)) {
                    GameFiles.remove(child);
                }
            }
        }
        File partsDirectory = new File(parent, expectedDir);
        GameFiles.mkdir(partsDirectory);
        List<Volume> volumes = new ArrayList<>();
        long total = 0, missing = 0;
        for (int i = 0; i < items.length(); i++) {
            Volume volume = new Volume(items.getJSONObject(i), partsDirectory, i + 1);
            total += volume.size;
            missing += volume.size - (volume.file.length() <= volume.size ? volume.file.length() : 0);
            volumes.add(volume);
        }
        if (total > 12 * GIB) throw new IOException("Base download exceeds the supported size.");
        File stage = new File(parent, "base-stage");
        GameFiles.remove(stage);
        if (parent.getUsableSpace() < missing + 4 * GIB) throw new IOException("Not enough free space to download and unpack the base game.");
        long completed = 0;
        for (Volume volume : volumes) {
            checkCancelled(cancelled);
            download(volume, completed, total, progress, cancelled);
            completed += volume.size;
        }
        GameFiles.mkdir(stage);
        try {
            extract(volumes, stage, progress, cancelled);
            if (!GameFiles.validBase(stage)) throw new IOException("The archive did not contain an extracted viewer/public base.");
            Files.write(new File(stage, ".installed-version").toPath(), version.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            File previous = new File(parent, "base-previous");
            GameFiles.remove(previous);
            if (base.exists() && !base.renameTo(previous)) throw new IOException("Could not preserve the installed base.");
            if (!stage.renameTo(base)) {
                recover(base);
                throw new IOException("Could not activate the new base.");
            }
            GameFiles.remove(previous);
            GameFiles.remove(partsDirectory);
        } finally { GameFiles.remove(stage); }
    }

    private static void checkCancelled(BooleanSupplier cancelled) throws IOException {
        if (cancelled != null && cancelled.getAsBoolean()) throw new GameFiles.CancelledException();
    }

    private static int compare(String a, String b) {
        String[] left = a.split("\\."), right = b.split("\\.");
        if (left.length != 3) return -1;
        for (int i = 0; i < 3; i++) {
            int order;
            try { order = Integer.compare(Integer.parseInt(left[i]), Integer.parseInt(right[i])); }
            catch (NumberFormatException error) { return -1; }
            if (order != 0) return order;
        }
        return 0;
    }

    static boolean newer(String candidate, String installed) {
        return candidate.matches("[0-9]+\\.[0-9]+\\.[0-9]+") &&
                installed.matches("[0-9]+\\.[0-9]+\\.[0-9]+") && compare(candidate, installed) > 0;
    }

    private static final class Volume {
        final File file;
        final URL url;
        final long size;
        final String hash;
        Volume(JSONObject item, File root, int index) throws Exception {
            String name = String.format(Locale.ROOT, "rezelos.7z.%03d", index);
            url = new URL(item.getString("url"));
            size = item.getLong("size");
            hash = item.getString("sha256").toLowerCase(Locale.ROOT);
            if (!name.equals(item.getString("name")) || !"https".equals(url.getProtocol()) || !"github.com".equals(url.getHost()) ||
                    !url.getPath().matches("/Kumiko7/rezelos-port/releases/download/v[0-9.]+/" + Pattern.quote(name)) ||
                    size <= 0 || size > 4 * GIB || !hash.matches("[a-f0-9]{64}")) throw new IOException("Invalid upstream base archive entry.");
            file = new File(root, name);
        }
    }

    private static void download(Volume volume, long completed, long total, Progress progress, BooleanSupplier cancelled) throws Exception {
        checkCancelled(cancelled);
        long offset = volume.file.length();
        if (offset == volume.size && validHash(volume, cancelled)) return;
        if (offset >= volume.size) {
            if (!volume.file.delete()) throw new IOException("Could not replace an invalid download.");
            offset = 0;
        }
        HttpURLConnection connection = connect(volume.url, offset, volume.size);
        GameFiles.setActiveConnection(connection);
        try {
            boolean resumed = connection.getResponseCode() == 206;
            long done = resumed ? offset : 0;
            byte[] buffer = new byte[256 * 1024];
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(volume.file, resumed)) {
                long last = 0;
                for (int count; (count = in.read(buffer)) != -1;) {
                    checkCancelled(cancelled);
                    if (count > volume.size - done) throw new IOException("Base archive exceeded expected size.");
                    out.write(buffer, 0, count);
                    done += count;
                    long now = System.nanoTime();
                    if (now - last > 500000000L) {
                        int percent = (int) ((completed + done) * 100 / total);
                        progress.show("Downloading base game · " + percent + "%", percent);
                        last = now;
                    }
                }
            }
            if (done != volume.size) throw new IOException("Base download was interrupted. Tap Install to continue.");
        } finally {
            GameFiles.clearActiveConnection(connection);
            connection.disconnect();
        }
        progress.show("Verifying " + volume.file.getName() + "…", -1);
        if (!validHash(volume, cancelled)) {
            Files.deleteIfExists(volume.file.toPath());
            throw new IOException("Base archive checksum did not match. Tap Install to retry.");
        }
    }

    private static HttpURLConnection connect(URL url, long offset, long size) throws IOException {
        for (int hop = 0; hop < 6; hop++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || !(host.equals("github.com") || host.endsWith(".githubusercontent.com")))
                throw new IOException("Unexpected base download host.");
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(35000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (offset != 0) connection.setRequestProperty("Range", "bytes=" + offset + "-");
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
            if (status < 300 || status > 399 || location == null) throw new IOException("Base download failed (HTTP " + status + "). Tap Install to retry.");
            url = new URL(url, location);
        }
        throw new IOException("Too many base download redirects.");
    }

    private static boolean validHash(Volume volume, BooleanSupplier cancelled) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[256 * 1024];
        try (InputStream in = new FileInputStream(volume.file)) {
            for (int count; (count = in.read(buffer)) != -1;) {
                checkCancelled(cancelled);
                digest.update(buffer, 0, count);
            }
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        return volume.hash.contentEquals(hex);
    }

    private static void extract(List<Volume> volumes, File stage, Progress progress, BooleanSupplier cancelled) throws IOException {
        List<SeekableByteChannel> channels = new ArrayList<>();
        try {
            for (Volume volume : volumes) channels.add(Files.newByteChannel(volume.file.toPath(), StandardOpenOption.READ));
            try (SeekableByteChannel joined = new MultiReadOnlySeekableByteChannel(channels);
                 SevenZFile archive = SevenZFile.builder().setSeekableByteChannel(joined).setMaxMemoryLimitKiB(64 * 1024).get()) {
                extractPublic(archive, stage, progress, cancelled);
            }
        } finally {
            for (SeekableByteChannel channel : channels) if (channel.isOpen()) channel.close();
        }
    }

    static void extractPublic(SevenZFile archive, File stage, Progress progress) throws IOException {
        extractPublic(archive, stage, progress, () -> false);
    }

    static void extractPublic(SevenZFile archive, File stage, Progress progress, BooleanSupplier cancelled) throws IOException {
        long totalBytes = 0;
        for (SevenZArchiveEntry meta : archive.getEntries()) {
            if (!meta.isDirectory() && meta.hasStream() && meta.getName() != null &&
                    PUBLIC_FILE.matcher(meta.getName().replace('\\', '/')).matches() && meta.getSize() > 0) {
                totalBytes += meta.getSize();
            }
        }
        progress.show("Unpacking base game…", totalBytes > 0 ? 0 : -1);
        byte[] buffer = new byte[256 * 1024];
        long extracted = 0;
        long lastReport = 0;
        int files = 0;
        String prefix = stage.getCanonicalPath() + File.separator;
        Set<String> seen = new HashSet<>();
        for (SevenZArchiveEntry entry; (entry = archive.getNextEntry()) != null;) {
            checkCancelled(cancelled);
            if (entry.isDirectory() || !entry.hasStream()) continue;
            String name = entry.getName();
            if (name == null) continue;
            Matcher match = PUBLIC_FILE.matcher(name.replace('\\', '/'));
            if (!match.matches()) continue;
            File file = new File(stage, match.group(1)).getCanonicalFile();
            long size = entry.getSize();
            if (!file.getPath().startsWith(prefix) || !seen.add(file.getPath()) || ++files > 100000 || size < 0 || size > 12 * GIB - extracted)
                throw new IOException("Invalid path or size in base archive.");
            GameFiles.mkdir(file.getParentFile());
            try (OutputStream output = new BufferedOutputStream(new FileOutputStream(file))) {
                long written = 0;
                for (int count; (count = archive.read(buffer)) != -1;) {
                    checkCancelled(cancelled);
                    if (count > size - written) throw new IOException("Base entry exceeded expected size.");
                    output.write(buffer, 0, count);
                    written += count;
                }
                if (written != size) throw new IOException("Incomplete file in base archive.");
            }
            extracted += size;
            long now = System.nanoTime();
            if (now - lastReport > 400000000L || files % 50 == 0) {
                int percent = totalBytes > 0 ? (int) Math.min(99, extracted * 100 / totalBytes) : -1;
                String msg = percent >= 0
                        ? "Unpacking base game · " + percent + "% (" + files + " files)"
                        : "Unpacking base game · " + files + " files";
                progress.show(msg, percent);
                lastReport = now;
            }
        }
    }
}
