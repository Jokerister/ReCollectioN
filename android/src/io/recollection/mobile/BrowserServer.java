package io.recollection.mobile;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;

/** A local-only route to the installed viewer for browsers outside Android WebView. */
final class BrowserServer implements AutoCloseable {
    static final int PORT = 52955;
    private static final String COOKIE = "recollection_session";

    interface Source { Response open(String path, boolean head, Map<String, String> headers); }
    interface Trace { void record(String event); }

    static final class Response {
        final int status;
        final String reason;
        final String mime;
        final Map<String, String> headers;
        final InputStream body;
        Response(int status, String reason, String mime, Map<String, String> headers, InputStream body) {
            this.status = status;
            this.reason = reason;
            this.mime = mime;
            this.headers = headers;
            this.body = body;
        }
    }

    private final ServerSocket listener;
    private final ExecutorService workers;
    private final Set<Socket> clients = Collections.synchronizedSet(new HashSet<>());
    private final Source source;
    private final String host;
    private final String origin;
    private final String token;
    private final String language;
    private final Trace trace;

    BrowserServer(Source source, String language, Trace trace) throws IOException {
        this.source = source;
        this.trace = trace;
        ThreadPoolExecutor pool = new ThreadPoolExecutor(16, 64, 15, TimeUnit.SECONDS, new SynchronousQueue<>());
        pool.allowCoreThreadTimeOut(true);
        this.workers = pool;
        this.language = language.matches("en|ru|ja|es|fr|pt|vi") ? language : "en";
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        ServerSocket socket = new ServerSocket();
        socket.setReuseAddress(true);
        try {
            socket.bind(new InetSocketAddress("127.0.0.1", PORT), 64);
        } catch (IOException portBusy) {
            socket.close();
            socket = new ServerSocket();
            try { socket.bind(new InetSocketAddress("127.0.0.1", 0), 64); }
            catch (IOException error) { socket.close(); throw error; }
        }
        listener = socket;
        host = "127.0.0.1:" + listener.getLocalPort();
        origin = "http://" + host;
        new Thread(this::accept, "recollection-browser").start();
    }

    String entryUrl() { return origin + "/open/" + token; }

    private void accept() {
        while (!listener.isClosed()) {
            Socket client;
            try { client = listener.accept(); }
            catch (IOException closed) { return; }
            clients.add(client);
            try { workers.execute(() -> serve(client)); }
            catch (RejectedExecutionException full) { clients.remove(client); closeSocket(client); }
        }
    }

    private void serve(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(3000);
            InputStream input = new BufferedInputStream(socket.getInputStream());
            OutputStream output = new BufferedOutputStream(socket.getOutputStream());
            for (int requests = 0; requests < 64; requests++) {
                String requestLine;
                try { requestLine = line(input); }
                catch (EOFException eof) { return; }
                if (requestLine.isEmpty()) return;
                String[] parts = requestLine.split(" ", -1);
                if (parts.length != 3 || !parts[2].matches("HTTP/1\\.[01]") || !parts[1].startsWith("/")) return;
                Map<String, String> headers = new HashMap<>();
                int total = 0;
                for (String field; !(field = line(input)).isEmpty();) {
                    if ((total += field.length()) > 16384) return;
                    int colon = field.indexOf(':');
                    if (colon < 1) return;
                    headers.put(field.substring(0, colon).toLowerCase(Locale.ROOT), field.substring(colon + 1).trim());
                }
                boolean head = parts[0].equals("HEAD");
                if ((!head && !parts[0].equals("GET")) || !host.equals(headers.get("host"))) {
                    trace.record("BROWSER_REJECT_HOST_OR_METHOD");
                    write(output, message(403, "Forbidden", "Open browser mode from the ReCollectioN launcher."), head, false);
                    return;
                }
                if (!head && parts[1].equals("/open/" + token)) {
                    trace.record("BROWSER_ENTRY_OK");
                    String path = "/?platform=android&lang=" + language;
                    String html = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
                            + "<title>ReCollectioN</title><a href='" + path.replace("&", "&amp;") + "'>Open ReCollectioN</a>"
                            + "<script>location.replace('" + path + "');</script>";
                    byte[] bodyBytes = html.getBytes(StandardCharsets.UTF_8);
                    Map<String, String> auth = new HashMap<>();
                    auth.put("Cache-Control", "no-store");
                    auth.put("Content-Length", Integer.toString(bodyBytes.length));
                    auth.put("Set-Cookie", COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Lax");
                    boolean keepAlive = parts[2].equals("HTTP/1.1") && !"close".equalsIgnoreCase(headers.get("connection"));
                    write(output, new Response(200, "OK", "text/html; charset=utf-8", auth, new ByteArrayInputStream(bodyBytes)), false, keepAlive);
                    if (!keepAlive) return;
                    continue;
                }
                if (headers.containsKey("origin") && !origin.equals(headers.get("origin"))) {
                    trace.record("BROWSER_REJECT_ORIGIN");
                    write(output, message(403, "Forbidden", "Open browser mode from the ReCollectioN launcher."), head, false);
                    return;
                }
                String cookie = headers.getOrDefault("cookie", "");
                if (Arrays.stream(cookie.split(";")).map(String::trim).noneMatch(pair -> pair.equals(COOKIE + "=" + token))) {
                    trace.record("BROWSER_REJECT_SESSION");
                    write(output, message(403, "Forbidden", "Browser session missing. Open browser mode again from the launcher. If this keeps happening, try another browser that accepts local site cookies."), head, false);
                    return;
                }
                URI target = URI.create(parts[1]);
                if (target.getRawAuthority() != null || target.getFragment() != null) {
                    write(output, simple(400, "Bad Request"), true, false);
                    return;
                }
                if (target.getPath().equals("/")) trace.record("BROWSER_VIEWER_REQUEST");
                Response response = source.open(target.getPath(), head, headers);
                boolean hasLength = response.headers.containsKey("Content-Length") || (head && response.body == null);
                boolean keepAlive = hasLength && parts[2].equals("HTTP/1.1") && !"close".equalsIgnoreCase(headers.get("connection"));
                write(output, response, head, keepAlive);
                if (!keepAlive) return;
            }
        } catch (IOException | IllegalArgumentException ignored) {
            // Browsers can cancel media and image requests as scenes change.
        } finally { clients.remove(client); }
    }

    private static String line(InputStream input) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int next; (next = input.read()) != -1;) {
            if (next == '\n') return bytes.toString("US-ASCII").replaceFirst("\\r$", "");
            if (bytes.size() >= 8192) throw new IOException("Header too long");
            bytes.write(next);
        }
        throw new EOFException();
    }

    private static Response simple(int code, String reason) {
        return new Response(code, reason, "text/plain", Collections.singletonMap("Content-Length", "0"), null);
    }

    private static Response message(int code, String reason, String text) {
        byte[] raw = text.getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("Content-Length", Integer.toString(raw.length));
        return new Response(code, reason, "text/plain; charset=utf-8", headers, new ByteArrayInputStream(raw));
    }

    private static void write(OutputStream output, Response response, boolean head, boolean keepAlive) throws IOException {
        try (InputStream body = response.body) {
            StringBuilder h = new StringBuilder("HTTP/1.1 ").append(response.status).append(' ').append(response.reason).append("\r\n")
                    .append("Content-Type: ").append(response.mime).append("\r\n")
                    .append("Connection: ").append(keepAlive ? "keep-alive\r\nKeep-Alive: timeout=3, max=64" : "close").append("\r\n")
                    .append("Referrer-Policy: no-referrer\r\n")
                    .append("X-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\n");
            for (Map.Entry<String, String> field : response.headers.entrySet()) h.append(field.getKey()).append(": ").append(field.getValue()).append("\r\n");
            output.write(h.append("\r\n").toString().getBytes(StandardCharsets.US_ASCII));
            if (!head && body != null) {
                byte[] bytes = new byte[64 * 1024];
                for (int count; (count = body.read(bytes)) != -1;) output.write(bytes, 0, count);
            }
            output.flush();
        }
    }

    private static void closeSocket(Socket socket) { try { socket.close(); } catch (IOException ignored) {} }

    @Override public void close() {
        try { listener.close(); } catch (IOException ignored) {}
        workers.shutdownNow();
        synchronized (clients) { for (Socket client : clients) closeSocket(client); }
    }
}
