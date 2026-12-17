package io.recollection.mobile;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

/** Exposes verified in-app APK update files read-only to Android's package installer. */
public final class ApkUpdateProvider extends ContentProvider {
    static final String AUTHORITY = "io.recollection.mobile.apkprovider";
    static final Pattern SAFE_APK_NAME = Pattern.compile("^ReCollectioN-Android-[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}\\.apk$");

    static Uri uriFor(File apk) {
        if (apk == null || !SAFE_APK_NAME.matcher(apk.getName()).matches()) {
            throw new IllegalArgumentException("Invalid APK filename.");
        }
        return new Uri.Builder()
                .scheme("content")
                .authority(AUTHORITY)
                .appendPath(apk.getName())
                .build();
    }

    @Override public boolean onCreate() { return true; }

    private File resolveFile(Uri uri) throws FileNotFoundException {
        Context context = getContext();
        if (context == null || uri == null) throw new FileNotFoundException("Missing provider context.");
        List<String> segments = uri.getPathSegments();
        if (segments == null || segments.size() != 1) throw new FileNotFoundException("Invalid APK URI.");
        String name = segments.get(0);
        if (!SAFE_APK_NAME.matcher(name).matches()) throw new FileNotFoundException("Invalid APK name.");
        try {
            File dir = new File(context.getFilesDir(), GameFiles.APK_UPDATES_DIR).getCanonicalFile();
            File file = new File(dir, name).getCanonicalFile();
            if (!file.getPath().startsWith(dir.getPath() + File.separator) || !file.isFile()) {
                throw new FileNotFoundException("APK update not found.");
            }
            return file;
        } catch (IOException error) {
            throw new FileNotFoundException("Could not resolve APK update.");
        }
    }

    @Override public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new SecurityException("Read-only provider.");
        return ParcelFileDescriptor.open(resolveFile(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        File file;
        try {
            file = resolveFile(uri);
        } catch (FileNotFoundException missing) {
            return null;
        }
        String[] cols = projection == null
                ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}
                : projection;
        Object[] values = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) values[i] = file.getName();
            else if (OpenableColumns.SIZE.equals(cols[i])) values[i] = file.length();
            else values[i] = null;
        }
        MatrixCursor cursor = new MatrixCursor(cols, 1);
        cursor.addRow(values);
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("Read-only provider");
    }

    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only provider");
    }

    @Override public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only provider");
    }
}
