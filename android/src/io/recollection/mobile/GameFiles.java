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
import java.util.zip.*;
import org.json.JSONObject;

final class GameFiles {
    static final String RELEASES = "https://github.com/Jokerister/ReCollectioN/releases/";
    private static final long MAX_ARCHIVE = 256L * 1024 * 1024;
    private static final long MAX_EXTRACTED = 512L * 1024 * 1024;
    private static final String[] BASE_FILES = {"data/index.json", "ui/sprites.json", "lib/live2dcubismcore.min.js", "live2d/index.json"};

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
        return installAddOn(root, current, readCatalog(), progress);
    }

    static File installAddOn(File root, String current, JSONObject feed, Progress progress) throws Exception {
        JSONObject addOn = feed.getJSONObject("addOn");
        JSONObject archive = addOn.getJSONObject("archive");
        String version = addOn.getString("version");
        if (!version.matches("[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}")) throw new IOException("Invalid update version.");
        String expectedName = "ReCollectioN-AddOn-" + version + ".zip";
        String expectedUrl = RELEASES + "download/v" + version + "/" + expectedName;
        long size = archive.getLong("size");
        String hash = archive.getString("sha256").toLowerCase(Locale.ROOT);
        if (!expectedName.equals(archive.getString("name")) || !expectedUrl.equals(archive.getString("url")) ||
                size <= 0 || size > MAX_ARCHIVE || !hash.matches("[0-9a-f]{64}")) throw new IOException("Invalid update catalog.");
        if (current.matches("[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}") && compareVersions(version, current) < 0 && validAddOn(new File(root, current))) {
            return new File(root, current);
        }
        File installed = new File(root, version);
        if (validAddOn(installed)) return installed;
        File download = new File(root, "download.part");
        File stage = new File(root, "update-stage");
        remove(stage);
        mkdir(stage);
        try {
            progress.show("Downloading add-on " + version + "…");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = open(expectedUrl); OutputStream out = new FileOutputStream(download)) {
                if (copy(in, out, size, digest) != size) throw new IOException("Incomplete update download.");
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
            if (!hash.contentEquals(hex)) throw new IOException("Update checksum did not match.");
            unzip(download, stage);
            if (!validAddOn(stage)) throw new IOException("The update is missing viewer or translation files.");
            if (installed.exists()) remove(installed);
            if (!stage.renameTo(installed)) throw new IOException("Could not activate the update.");
            return installed;
        } finally {
            remove(download);
            remove(stage);
        }
    }

    private static int compareVersions(String first, String second) {
        String[] a = first.split("\\."), b = second.split("\\.");
        for (int i = 0; i < 3; i++) {
            int comparison = Integer.compare(Integer.parseInt(a[i]), Integer.parseInt(b[i]));
            if (comparison != 0) return comparison;
        }
        return 0;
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

    private static void unzip(File archive, File root) throws IOException {
        long remaining = MAX_EXTRACTED;
        int entries = 0;
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(new FileInputStream(archive)))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; zip.closeEntry()) {
                String name = entry.getName();
                if (++entries > 20000 || !(name.startsWith("viewer/dist/") || name.startsWith("Update/")) || name.indexOf('\\') >= 0)
                    throw new IOException("Unexpected file in update.");
                File output = new File(root, name).getCanonicalFile();
                if (!output.getPath().startsWith(root.getCanonicalPath() + File.separator)) throw new IOException("Invalid update path.");
                if (entry.isDirectory()) mkdir(output);
                else {
                    mkdir(output.getParentFile());
                    try (OutputStream out = new BufferedOutputStream(new FileOutputStream(output))) { remaining -= copy(zip, out, remaining, null); }
                }
            }
        }
    }

    static void importBase(ContentResolver resolver, Uri tree, File stage, Progress progress) throws IOException {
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
        mkdir(stage);
        copyTree(resolver, tree, rootId, stage, progress, 0);
        if (!validBase(stage)) throw new IOException("Select the extracted viewer/public folder containing data, ui, lib and live2d.");
    }

    private static void copyTree(ContentResolver resolver, Uri tree, String id, File target, Progress progress, int depth) throws IOException {
        if (depth > 25) throw new IOException("Folder structure is too deeply nested.");
        String[] columns = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE};
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id);
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            if (cursor == null) throw new IOException("Could not read the selected folder.");
            while (cursor.moveToNext()) {
                String child = cursor.getString(0), name = cursor.getString(1), type = cursor.getString(2);
                if (name == null || name.isEmpty() || name.startsWith(".") || name.contains("/") || name.contains("\\")) continue;
                if (depth == 0 && (name.equals("i18n") || name.equals("dist") || name.equals("node_modules"))) continue;
                File output = new File(target, name);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(type)) {
                    if (depth == 0) progress.show("Importing base: " + name + "…");
                    mkdir(output);
                    copyTree(resolver, tree, child, output, progress, depth + 1);
                } else {
                    Uri document = DocumentsContract.buildDocumentUriUsingTree(tree, child);
                    try (InputStream in = resolver.openInputStream(document); OutputStream out = new BufferedOutputStream(new FileOutputStream(output))) {
                        if (in == null) throw new IOException("Could not read " + name);
                        copy(in, out, Long.MAX_VALUE, null);
                    }
                }
            }
        }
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
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        for (int count; (count = in.read(buffer)) != -1;) {
            if (count > limit - total) throw new IOException("File exceeds the declared size.");
            out.write(buffer, 0, count);
            if (digest != null) digest.update(buffer, 0, count);
            total += count;
        }
        return total;
    }
}
