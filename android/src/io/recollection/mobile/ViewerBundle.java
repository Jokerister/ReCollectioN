package io.recollection.mobile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

final class ViewerBundle {
    private static final String PREFIX = "assets/viewer";
    private final Map<String, byte[]> files;
    private final String version;

    private ViewerBundle(Map<String, byte[]> files, String version) {
        this.files = files;
        this.version = version;
    }

    static ViewerBundle load(String apk) throws IOException {
        Map<String, byte[]> files = new HashMap<>();
        String version = null;
        try (ZipFile archive = new ZipFile(apk)) {
            byte[] buffer = new byte[16384];
            Enumeration<? extends ZipEntry> entries = archive.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                String name = entry.getName();
                if (entry.isDirectory() || !(name.equals(PREFIX + "/index.html") ||
                        name.equals(PREFIX + "/.version") ||
                        name.startsWith(PREFIX + "/assets/"))) continue;
                try (InputStream input = archive.getInputStream(entry)) {
                    ByteArrayOutputStream contents = new ByteArrayOutputStream();
                    for (int size; (size = input.read(buffer)) != -1;) contents.write(buffer, 0, size);
                    if (name.equals(PREFIX + "/.version")) {
                        String v = new String(contents.toByteArray(), java.nio.charset.StandardCharsets.UTF_8).trim();
                        if (!v.isEmpty()) version = v;
                    } else {
                        files.put(name.substring(PREFIX.length()), contents.toByteArray());
                    }
                }
            }
        }
        if (!files.containsKey("/index.html") || files.size() < 2) {
            throw new IOException("Missing mobile viewer files");
        }
        return new ViewerBundle(files, version);
    }

    String version() {
        return version;
    }

    byte[] get(String path) {
        return files.get(path);
    }
}
