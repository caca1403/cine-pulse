package com.cinepulse.studio;

import android.content.Context;
import android.webkit.CookieManager;
import fi.iki.elonen.NanoHTTPD;
import java.io.*;
import java.net.*;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;
import java.util.zip.GZIPInputStream;
import org.json.*;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/** Device-local transport. Playlists, segments and keys share headers and cookies. */
final class NativeMediaGateway extends NanoHTTPD {
    private final JSONObject routes;
    private final MainActivity activity;
    private final String token = UUID.randomUUID().toString();
    private static final int MAX_PLAYLIST_BYTES = 4 * 1024 * 1024;
    private static final long DOH_TTL_MS = 10L * 60L * 1000L;
    private static final ConcurrentHashMap<String, String[]> DOH_CACHE = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Boolean> POISONED_HOST_CACHE = new ConcurrentHashMap<>();

    static boolean isHostPoisoned(String host) {
        if (host == null || host.isEmpty() || host.matches("^\\d+\\.\\d+\\.\\d+\\.\\d+$")) return false;
        String key = host.toLowerCase(Locale.ROOT);
        Boolean cached = POISONED_HOST_CACHE.get(key);
        if (cached != null) return cached;
        boolean poisoned = false;
        try {
            for (InetAddress address : InetAddress.getAllByName(key)) {
                if ("195.175.254.2".equals(address.getHostAddress())) {
                    poisoned = true;
                    break;
                }
            }
        } catch (UnknownHostException uhe) {
            poisoned = true;
        } catch (Exception ignored) {
            return false;
        }
        POISONED_HOST_CACHE.put(key, poisoned);
        return poisoned;
    }

    static android.webkit.WebResourceResponse dohInterceptIfPoisoned(android.webkit.WebResourceRequest request) {
        try {
            if (request == null || request.getUrl() == null) return null;
            if (!"GET".equalsIgnoreCase(request.getMethod())) return null;
            String scheme = request.getUrl().getScheme();
            if (!"https".equalsIgnoreCase(scheme)) return null;
            String host = request.getUrl().getHost();
            if (!isHostPoisoned(host)) return null;
            String dohIp = dohResolveIpv4(host);
            if (dohIp == null) {
                android.util.Log.w("CP-DoH", "dohIp=null for " + host);
                return null;
            }
            String target = request.getUrl().toString();
            URL url = new URL(target);
            int port = url.getPort() > 0 ? url.getPort() : 443;
            URL ipUrl = new URL("https", dohIp, port, url.getFile());
            HttpsURLConnection hc = (HttpsURLConnection) ipUrl.openConnection();
            hc.setSSLSocketFactory(createSniSocketFactory(host));
            hc.setHostnameVerifier((h, session) -> HttpsURLConnection.getDefaultHostnameVerifier().verify(host, session));
            hc.setInstanceFollowRedirects(true);
            hc.setConnectTimeout(8000);
            hc.setReadTimeout(15000);
            hc.setRequestProperty("Host", url.getAuthority());
            Map<String, String> rh = request.getRequestHeaders();
            if (rh != null) {
                for (Map.Entry<String, String> e : rh.entrySet()) {
                    String k = e.getKey();
                    if (k == null) continue;
                    String lk = k.toLowerCase(Locale.ROOT);
                    if ("host".equals(lk) || "accept-encoding".equals(lk) || "content-length".equals(lk) || "connection".equals(lk)) continue;
                    if (e.getValue() != null && !e.getValue().isEmpty()) hc.setRequestProperty(k, e.getValue());
                }
            }
            String cookies = CookieManager.getInstance().getCookie(target);
            if (cookies != null && !cookies.isEmpty()) hc.setRequestProperty("Cookie", cookies);
            int status = hc.getResponseCode();
            for (Map.Entry<String, List<String>> e : hc.getHeaderFields().entrySet()) {
                if (e.getKey() != null && e.getKey().equalsIgnoreCase("Set-Cookie")) {
                    for (String ck : e.getValue()) CookieManager.getInstance().setCookie(target, ck);
                }
            }
            String rawCt = hc.getContentType();
            byte[] data;
            if (status == 204 || status == 304) {
                data = new byte[0];
            } else {
                InputStream stream = (status >= 400) ? hc.getErrorStream() : hc.getInputStream();
                if (stream == null) stream = new ByteArrayInputStream(new byte[0]);
                data = readLimited(stream, MAX_PLAYLIST_BYTES);
            }
            hc.disconnect();
            String mime = "text/html";
            String charset = "utf-8";
            if (rawCt != null && !rawCt.isEmpty()) {
                String[] parts = rawCt.split(";");
                mime = parts[0].trim();
                for (int i = 1; i < parts.length; i++) {
                    String pt = parts[i].trim().toLowerCase(Locale.ROOT);
                    if (pt.startsWith("charset=")) charset = parts[i].trim().substring(8).trim();
                }
            }
            android.util.Log.w("CP-DoH", "OK " + status + " " + host + " -> " + dohIp + " len=" + data.length + " " + request.getUrl().getPath());
            Map<String, String> respHeaders = new HashMap<>();
            respHeaders.put("Access-Control-Allow-Origin", "*");
            return new android.webkit.WebResourceResponse(mime, charset, status, status >= 400 ? "Error" : "OK", respHeaders, new ByteArrayInputStream(data));
        } catch (Throwable err) {
            android.util.Log.w("CP-DoH", "ERR " + String.valueOf(err));
            return null;
        }
    }

    private static boolean isPoisonedOrLocalIp(String ip) {
        if (ip == null || ip.isEmpty()) return true;
        if (ip.equals("195.175.254.2") || ip.equals("0.0.0.0") || ip.equals("127.0.0.1")) return true;
        return ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("127.") || ip.startsWith("169.254.");
    }

    private static String dohResolveIpv4(String host) {
        if (host == null || host.isEmpty() || host.matches("^\\d+\\.\\d+\\.\\d+\\.\\d+$")) return null;
        String key = host.toLowerCase(Locale.ROOT);
        String[] cached = DOH_CACHE.get(key);
        long now = System.currentTimeMillis();
        if (cached != null && cached.length == 2) {
            try {
                if (now - Long.parseLong(cached[1]) < DOH_TTL_MS) return cached[0];
            } catch (Exception ignored) {}
        }
        String[] endpoints = new String[] {
            "https://dns.google/resolve?name=" + key + "&type=A",
            "https://cloudflare-dns.com/dns-query?name=" + key + "&type=A"
        };
        for (String ep : endpoints) {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(ep).openConnection();
                c.setConnectTimeout(4000);
                c.setReadTimeout(4000);
                c.setRequestProperty("Accept", "application/dns-json");
                if (c.getResponseCode() != 200) continue;
                try (InputStream in = c.getInputStream()) {
                    String json = new String(readLimited(in, 65536), StandardCharsets.UTF_8);
                    JSONArray answers = new JSONObject(json).optJSONArray("Answer");
                    if (answers == null) continue;
                    for (int i = 0; i < answers.length(); i++) {
                        JSONObject a = answers.optJSONObject(i);
                        if (a != null && a.optInt("type") == 1) {
                            String ip = a.optString("data", "").trim();
                            if (!isPoisonedOrLocalIp(ip)) {
                                DOH_CACHE.put(key, new String[] { ip, String.valueOf(now) });
                                return ip;
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (c != null) try { c.disconnect(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private static SSLSocketFactory createSniSocketFactory(final String sniHost) {
        final SSLSocketFactory base = (SSLSocketFactory) SSLSocketFactory.getDefault();
        return new SSLSocketFactory() {
            @Override public String[] getDefaultCipherSuites() { return base.getDefaultCipherSuites(); }
            @Override public String[] getSupportedCipherSuites() { return base.getSupportedCipherSuites(); }
            private Socket applySni(Socket s) {
                if (s instanceof SSLSocket) {
                    SSLSocket ssl = (SSLSocket) s;
                    SSLParameters params = ssl.getSSLParameters();
                    if (params == null) params = new SSLParameters();
                    params.setServerNames(Collections.singletonList(new javax.net.ssl.SNIHostName(sniHost)));
                    ssl.setSSLParameters(params);
                }
                return s;
            }
            @Override public Socket createSocket(Socket s, String host, int port, boolean autoClose) throws IOException {
                return applySni(base.createSocket(s, sniHost, port, autoClose));
            }
            @Override public Socket createSocket(String host, int port) throws IOException {
                return applySni(base.createSocket(host, port));
            }
            @Override public Socket createSocket(String host, int port, InetAddress localHost, int localPort) throws IOException {
                return applySni(base.createSocket(host, port, localHost, localPort));
            }
            @Override public Socket createSocket(InetAddress host, int port) throws IOException {
                return applySni(base.createSocket(host, port));
            }
            @Override public Socket createSocket(InetAddress address, int port, InetAddress localAddress, int localPort) throws IOException {
                return applySni(base.createSocket(address, port, localAddress, localPort));
            }
        };
    }

    NativeMediaGateway(MainActivity context) throws Exception {
        super("127.0.0.1", 0);
        activity = context;
        try (InputStream in = context.getAssets().open("native-routes.json")) {
            routes = new JSONObject(new String(readLimited(in, MAX_PLAYLIST_BYTES), StandardCharsets.UTF_8));
        }
    }

    String origin() { return "http://127.0.0.1:" + getListeningPort() + "/" + token; }

    private Response reply(Response response) {
        response.addHeader("Access-Control-Allow-Origin", "https://localhost");
        response.addHeader("Access-Control-Allow-Headers", "Content-Type,Range,Accept,Accept-Language,X-Requested-With,X-Hdf-Nonce,X-Proxy-Cookie,X-Proxy-Referer,Cf-Control,Language,Site,Device,User-Profile,User-Session");
        response.addHeader("Access-Control-Allow-Methods", "GET,HEAD,POST,OPTIONS");
        response.addHeader("Access-Control-Expose-Headers", "Content-Length,Content-Range,Accept-Ranges,X-Upstream-URL");
        response.addHeader("Cache-Control", "no-store");
        return response;
    }

    @Override public Response serve(IHTTPSession session) {
        String prefix = "/" + token + "/api/";
        if (!session.getUri().startsWith(prefix)) return reply(newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Not found"));
        if (session.getMethod() == Method.OPTIONS) return reply(newFixedLengthResponse(Response.Status.NO_CONTENT, "text/plain", ""));
        if (session.getMethod() != Method.GET && session.getMethod() != Method.HEAD && session.getMethod() != Method.POST)
            return reply(newFixedLengthResponse(Response.Status.METHOD_NOT_ALLOWED, "text/plain", "Unsupported method"));
        try {
            String path = session.getUri().substring(prefix.length());
            // ALT YAZI DOSYALARI: oynatıcı fabrikası http şeması bekler; WebView
            // tarafının yazdığı WebVTT dosyaları yalnız bu ada kalıbıyla (cache
            // dışı okunmaz) sunulur. (2026-10-25)
            if (path.startsWith("altyazi/")) {
                String ad = path.substring("altyazi/".length());
                if (!ad.matches("cp_altyazi_\\d+\\.vtt")) return reply(newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "Bad name"));
                java.io.File f = new java.io.File(activity.getCacheDir(), ad);
                if (!f.isFile() || f.length() > 4 * 1024 * 1024) return reply(newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Not found"));
                return reply(newFixedLengthResponse(Response.Status.OK, "text/vtt; charset=utf-8", new String(java.nio.file.Files.readAllBytes(f.toPath()), java.nio.charset.StandardCharsets.UTF_8)));
            }
            String route = path.split("/", 2)[0];
            Map<String, String> params = session.getParms();
            if (route.equals("subtitles")) {
                return handleLocalSubtitleProxy(session, params);
            }
            if (route.equals("resolve")) {
                synchronized (Python.class) {
                    if (!Python.isStarted()) Python.start(new AndroidPlatform(activity));
                }
                String payload = Python.getInstance().getModule("cinepulse_runtime")
                    .callAttr("resolve_json", new JSONObject(params).toString(), origin()).toString();
                return reply(newFixedLengthResponse(Response.Status.OK, "application/json", payload));
            }
            if (route.equals("native_page")) {
                final CountDownLatch latch = new CountDownLatch(1);
                final String[] payload = {"{\"ok\":false,\"challenge\":true}"};
                activity.resolveNativePage(params.get("url"), params.getOrDefault("ua", ""), (id, json) -> {
                    payload[0] = json; latch.countDown();
                });
                latch.await(45, TimeUnit.SECONDS);
                return reply(newFixedLengthResponse(Response.Status.OK, "application/json", payload[0]));
            }
            String target;
            String ref = params.getOrDefault("ref", "");
            Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            for (Map.Entry<String, String> e : session.getHeaders().entrySet()) {
                String key = e.getKey();
                String lower = key.toLowerCase(Locale.ROOT);
                // 2026-10-31: WebView'den gelen tum "sec-*" istek basliklari
                // (Sec-Fetch-Site: same-origin vb.) Java baglantisina tasininca
                // dramadizilerim /api/playback "Istek kaynagi dogrulanamadi"
                // (403) donuyor; CapacitorHttp (sec-* yok) 200 veriyor.
                // Tarayici-ici parmak izleri upstream'e tasinmaz.
                if (lower.startsWith("sec-") || lower.startsWith("x-proxy-")) continue;
                if (!Arrays.asList("host", "connection", "content-length", "accept-encoding", "origin").contains(lower))
                    headers.put(key, e.getValue());
            }
            if (ref.isEmpty()) ref = session.getHeaders().getOrDefault("referer", "");
            // YEDEK ALANLAR (2026-11-13): native-routes.json girislerindeki
            // "mirrors" listesi. Web worker ayni listeyi uyguluyor; mobil kopru
            // de uygulamazsa parite asimetrisi olusur (birincil dusunce web
            // yedekle kurtarir, mobil 0 kaynak doner). Birincil 5xx/ag hatasi
            // verirse siradaki taban denenir; yanit ayni istege seffaf doner.
            List<String> yedekHedefler = new ArrayList<>();
            boolean playlistProxy = route.equals("hls_proxy") || route.equals("mkv_stream");
            if (route.equals("proxy") || playlistProxy || route.equals("stream_proxy")) {
                target = params.get("url");
            } else if (routes.has(route)) {
                JSONObject config = routes.getJSONObject(route);
                String sub = params.getOrDefault("path", path.substring(route.length()));
                String base = config.getString("base");
                target = base + (sub.isEmpty() || sub.startsWith("/") ? sub : "/" + sub);
                List<String> query = new ArrayList<>();
                for (Map.Entry<String, List<String>> e : session.getParameters().entrySet()) {
                    if (e.getKey().equals("path")) continue;
                    for (String value : e.getValue()) query.add(enc(e.getKey()) + "=" + enc(value));
                }
                if (!query.isEmpty()) target += (target.contains("?") ? "&" : "?") + String.join("&", query);
                org.json.JSONArray mirrors = config.optJSONArray("mirrors");
                if (mirrors != null) for (int mi = 0; mi < mirrors.length(); mi++) {
                    String mbase = mirrors.optString(mi, "");
                    if (!mbase.startsWith("http")) continue;
                    String mtarget = mbase + (sub.isEmpty() || sub.startsWith("/") ? sub : "/" + sub);
                    if (!query.isEmpty()) mtarget += (mtarget.contains("?") ? "&" : "?") + String.join("&", query);
                    if (!mtarget.equals(target)) yedekHedefler.add(mtarget);
                }
                ref = config.optString("referer", base + "/");
                JSONObject configured = config.optJSONObject("headers");
                if (configured != null) for (Iterator<String> it = configured.keys(); it.hasNext();) {
                    String name = it.next(); headers.put(name, configured.getString(name));
                }
            } else {
                return reply(newFixedLengthResponse(Response.Status.NOT_IMPLEMENTED, "application/json", "{\"success\":false,\"error\":\"native-route-unavailable\"}"));
            }
            String encodedHeaders = params.get("headers");
            if (encodedHeaders != null && encodedHeaders.length() < 16384) {
                JSONObject supplied = new JSONObject(encodedHeaders);
                for (Iterator<String> it = supplied.keys(); it.hasNext();) {
                    String name = it.next();
                    if (!Arrays.asList("host", "connection", "content-length", "accept-encoding").contains(name.toLowerCase(Locale.ROOT)))
                        headers.put(name, supplied.getString(name));
                }
            }
            if (!ref.isEmpty()) headers.put("Referer", ref);
            /* Olculen hata (2026-10-31): dramadizilerim /api/playback → 403 "Istek
               kaynagi dogrulanamadi". Ayni istek CapacitorHttp'ten 200 donuyor;
               fark: CapacitorHttp WebView cookie kutusunu (CookieManager) kullanir,
               bu gateway HttpURLConnection'u ciplak gonderiyordu. Site, izleme
               sayfasiyla kurulan oturum cereziyle playback istegini eslestiriyor.
               Cozum: hedef URL icin WebView cerezlerini aynen esle (yukaridan
               baslik olarak verildiyse ona dokunma). */
            if (headers.get("Cookie") == null) {
                try {
                    String jar = android.webkit.CookieManager.getInstance().getCookie(target);
                    if (jar != null && !jar.isEmpty()) headers.put("Cookie", jar);
                } catch (Throwable ignored) { }
            }
            String range = session.getHeaders().get("range");
            // Olculen hata (2026-10-16): imzali HLS uclari (dizisol, streamcorecdn,
            // zenoak) Range gordugunde 500/timeout donuyor. Oynatici ilk acilista
            // "bytes=0-" gonderir; bu gercek bir parc istegi degildir, yukariya
            // iletilmez - iletilince kaynak acilip video oynamiyordu. Gercek aralik
            // istekleri (bytes=N-, N-M) aynen aktarilir, arama (seek) bozulmaz.
            if (range != null && !range.trim().equalsIgnoreCase("bytes=0-")) {
                headers.put("Range", range);
            }
            String existingUa = headers.get("User-Agent");
            if (existingUa == null || existingUa.isEmpty() || existingUa.contains("; wv)")) {
                String reqUa = session.getHeaders().get("user-agent");
                String fallbackUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
                headers.put("User-Agent", (reqUa != null && !reqUa.isEmpty() && !reqUa.contains("; wv)")) ? reqUa : fallbackUa);
            }
            headers.putIfAbsent("Accept", session.getHeaders().getOrDefault("accept", "*/*"));
            byte[] body = null;
            if (session.getMethod() == Method.POST) {
                Map<String, List<String>> queryParams = new HashMap<>();
                for (Map.Entry<String, List<String>> qe : session.getParameters().entrySet()) {
                    queryParams.put(qe.getKey(), new ArrayList<>(qe.getValue()));
                }
                Map<String, String> files = new HashMap<>(); session.parseBody(files);
                headers.put("Content-Type", session.getHeaders().getOrDefault("content-type", "application/x-www-form-urlencoded"));
                headers.put("X-Requested-With", "XMLHttpRequest");
                String postData = files.get("postData");
                if (postData != null && !postData.isEmpty()) {
                    body = postData.getBytes(StandardCharsets.UTF_8);
                } else {
                    Set<String> metaKeys = new HashSet<>(Arrays.asList("url", "ref", "headers", "path", "ua", "origin"));
                    List<String> pairs = new ArrayList<>();
                    for (Map.Entry<String, List<String>> fe : session.getParameters().entrySet()) {
                        String fk = fe.getKey();
                        if (metaKeys.contains(fk)) continue;
                        List<String> allVals = fe.getValue();
                        List<String> qVals = queryParams.get(fk);
                        int skip = qVals != null ? qVals.size() : 0;
                        if (allVals != null) {
                            for (int vi = skip; vi < allVals.size(); vi++) {
                                pairs.add(enc(fk) + "=" + enc(allVals.get(vi)));
                            }
                        }
                    }
                    body = String.join("&", pairs).getBytes(StandardCharsets.UTF_8);
                }
            }
            String spSeed = headers.remove("X-Cp-Sp-Seed");
            if (spSeed != null && !spSeed.trim().isEmpty()) {
                spSeed = spSeed.trim();
                headers.remove("X-Sp");
            } else {
                spSeed = null;
            }
            List<String> adayHedefler = new ArrayList<>();
            adayHedefler.add(target);
            adayHedefler.addAll(yedekHedefler);
            HttpURLConnection conn = null;
            int status = 0;
            String mime = "application/octet-stream";
            for (int adayNo = 0; adayNo < adayHedefler.size(); adayNo++) {
                String aday = adayHedefler.get(adayNo);
                boolean sonAday = adayNo == adayHedefler.size() - 1;
                Map<String, String> reqHeaders = headers;
                if (spSeed != null && isManifestUrl(aday)) {
                    reqHeaders = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
                    reqHeaders.putAll(headers);
                    reqHeaders.put("X-Sp", mintFastplayXSp(spSeed));
                }
                HttpURLConnection deneme = connectWithRetry(aday, session.getMethod().name(), reqHeaders, body);
                int denemeDurum = deneme.getResponseCode();
                String denemeMime = deneme.getContentType();
                if (denemeDurum < 500 || sonAday) {
                    conn = deneme; status = denemeDurum;
                    if (denemeMime != null) mime = denemeMime;
                    if (adayNo > 0) target = aday;
                    break;
                }
                deneme.disconnect();
            }
            if (conn == null) {
                return reply(newFixedLengthResponse(Response.Status.SERVICE_UNAVAILABLE, "application/json", "{\"success\":false,\"error\":\"native-upstream-failed\"}"));
            }
            InputStream raw = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (raw == null) raw = new ByteArrayInputStream(new byte[0]);
            PushbackInputStream sniffed = new PushbackInputStream(raw, 32);
            byte[] beginning = new byte[32]; int prefixLength = sniffed.read(beginning);
            if (prefixLength > 0) sniffed.unread(beginning, 0, prefixLength);
            boolean playlistBody = prefixLength > 0 && new String(beginning, 0, prefixLength, StandardCharsets.UTF_8)
                .replace("\uFEFF", "").trim().startsWith("#EXTM3U");
            final HttpURLConnection opened = conn;
            InputStream stream = new FilterInputStream(sniffed) {
                @Override public void close() throws IOException { try { super.close(); } finally { opened.disconnect(); } }
            };
            // Anonim sinifa yalniz effectively-final degisken gecebilir: dongude
            // atanan `status` dogrudan kullanilamaz.
            final int sonDurum = status;
            Response.IStatus code = new Response.IStatus() {
                public int getRequestStatus() { return sonDurum; }
                public String getDescription() { return sonDurum + " Upstream"; }
            };
            boolean isBinaryTs = prefixLength > 0 && (beginning[0] & 0xFF) == 0x47;
            String outMime = isBinaryTs ? "video/mp2t" : mime;
            Response response;
            boolean isPlaylist = !isBinaryTs && (playlistBody || (prefixLength == 0 && (mime.toLowerCase(Locale.ROOT).contains("mpegurl") || conn.getURL().getPath().toLowerCase(Locale.ROOT).endsWith(".m3u8"))));
            if (playlistProxy && status >= 200 && status < 300 && isPlaylist) {
                String text;
                try (InputStream in = stream) { text = new String(readLimited(in, MAX_PLAYLIST_BYTES), StandardCharsets.UTF_8); }
                Map<String, String> childHeaders = headers;
                if (spSeed != null) {
                    childHeaders = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
                    childHeaders.putAll(headers);
                    childHeaders.put("X-Cp-Sp-Seed", spSeed);
                }
                text = MediaPlaylist.rewrite(text, conn.getURL().toString(), origin(), ref, new JSONObject(childHeaders).toString());
                response = newFixedLengthResponse(code, "application/vnd.apple.mpegurl", text);
            } else {
                long length = conn.getContentLengthLong();
                response = length >= 0 ? newFixedLengthResponse(code, outMime, stream, length) : newChunkedResponse(code, outMime, stream);
            }
            for (String key : new String[]{"Content-Range", "Accept-Ranges"}) {
                String value = conn.getHeaderField(key); if (value != null) response.addHeader(key, value);
            }
            response.addHeader("X-Upstream-URL", conn.getURL().toString());
            return reply(response);
        } catch (Exception error) {
            return reply(newFixedLengthResponse(Response.Status.SERVICE_UNAVAILABLE, "application/json", "{\"success\":false,\"error\":\"native-upstream-failed\"}"));
        }
    }

    private static boolean isManifestUrl(String url) {
        try {
            String path = new URL(url).getPath();
            return path != null && path.contains("/manifests/");
        } catch (Exception ignored) {
            return url != null && url.contains("/manifests/");
        }
    }

    private static String mintFastplayXSp(String spSeed) {
        long n = System.currentTimeMillis() / 1000L;
        long randVal = (long) (2176782336.0 * Math.random());
        String r = Long.toString(randVal, 36);
        String str = spSeed + "|" + n + "|" + r;
        int t = 0x811c9dc5;
        for (int i = 0; i < str.length(); i++) {
            t ^= (str.charAt(i) & 0xff);
            t *= 0x01000193;
        }
        return n + "." + r + "." + Integer.toHexString(t);
    }

    private String resolveOpenSubtitlesUrl(Map<String, String> params) {
        try {
            String imdbId = params.getOrDefault("imdbId", "").trim();
            String tmdbId = params.getOrDefault("tmdbId", "").trim();
            String season = params.getOrDefault("season", "").trim();
            String episode = params.getOrDefault("episode", "").trim();
            String rawType = params.getOrDefault("type", "").trim();
            String mediaType = rawType.isEmpty() ? (season.isEmpty() ? "movie" : "tv") : ("movie".equalsIgnoreCase(rawType) ? "movie" : "tv");
            String dilKodu = "en".equalsIgnoreCase(params.getOrDefault("dil", "tr").trim()) ? "eng" : "tur";

            String lookupTmdb = !tmdbId.isEmpty() ? tmdbId : (!imdbId.isEmpty() && !imdbId.startsWith("tt") ? imdbId : "");
            if (!imdbId.startsWith("tt") && !lookupTmdb.isEmpty()) {
                String[] tmdbKeys = {"4e44d9029b1270a757cddc766a1bcb63", "844dba0bfd8f3a4f3799f6130ef9e335"};
                for (String key : tmdbKeys) {
                    String extUrl = "https://api.themoviedb.org/3/" + mediaType + "/" + enc(lookupTmdb) + "/external_ids?api_key=" + key;
                    String extJson = fetchSmallUtf8(extUrl);
                    if (extJson != null && extJson.startsWith("{")) {
                        String candidateImdb = new JSONObject(extJson).optString("imdb_id", "").trim();
                        if (candidateImdb.startsWith("tt")) {
                            imdbId = candidateImdb;
                            break;
                        }
                    }
                }
            }

            if (!imdbId.startsWith("tt")) return "";
            String stremioUrl = (!season.isEmpty() && !episode.isEmpty())
                ? "https://opensubtitles-v3.strem.io/subtitles/series/" + enc(imdbId) + ":" + enc(season) + ":" + enc(episode) + ".json"
                : "https://opensubtitles-v3.strem.io/subtitles/movie/" + enc(imdbId) + ".json";
            String metaJson = fetchSmallUtf8(stremioUrl);
            if (metaJson == null || !metaJson.trim().startsWith("{")) return "";
            org.json.JSONArray subs = new JSONObject(metaJson).optJSONArray("subtitles");
            if (subs == null) return "";
            String fallbackUrl = "";
            for (int i = 0; i < subs.length(); i++) {
                JSONObject item = subs.optJSONObject(i);
                if (item == null) continue;
                if (!dilKodu.equalsIgnoreCase(item.optString("lang", "").trim())) continue;
                String candidate = item.optString("url", "").trim();
                if (!candidate.startsWith("http")) continue;
                if (item.optString("subtitleFileName", "").toLowerCase(Locale.ROOT).endsWith(".srt")) {
                    return candidate;
                }
                if (fallbackUrl.isEmpty()) fallbackUrl = candidate;
            }
            return fallbackUrl;
        } catch (Exception ignored) {
            return "";
        }
    }

    private String fetchSmallUtf8(String target) {
        try {
            Map<String, String> hdrs = new HashMap<>(Collections.singletonMap(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            ));
            HttpURLConnection conn = connectWithRetry(target, "GET", hdrs, null);
            int status = conn.getResponseCode();
            if (status < 200 || status >= 400) {
                conn.disconnect();
                return null;
            }
            byte[] rawBytes;
            try (InputStream in = conn.getInputStream()) {
                rawBytes = readLimited(in, MAX_PLAYLIST_BYTES);
            } finally {
                conn.disconnect();
            }
            if (rawBytes.length > 2 && (rawBytes[0] & 0xff) == 0x1f && (rawBytes[1] & 0xff) == 0x8b) {
                try (GZIPInputStream gz = new GZIPInputStream(new ByteArrayInputStream(rawBytes))) {
                    rawBytes = readLimited(gz, MAX_PLAYLIST_BYTES);
                } catch (Exception ignored) {}
            }
            return new String(rawBytes, StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            return null;
        }
    }

    private Response handleLocalSubtitleProxy(IHTTPSession session, Map<String, String> params) {
        try {
            String rawUrl = params.get("url");
            String target = rawUrl == null ? "" : rawUrl.trim();
            if (target.isEmpty()) {
                target = resolveOpenSubtitlesUrl(params);
            }
            if (target.isEmpty()) {
                return reply(newFixedLengthResponse(Response.Status.OK, "text/vtt; charset=utf-8", "WEBVTT\n\n"));
            }
            String ref = params.getOrDefault("ref", "");
            Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            headers.put("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36");
            String encodedHeaders = params.get("headers");
            if (encodedHeaders != null && encodedHeaders.length() < 16384) {
                JSONObject supplied = new JSONObject(encodedHeaders);
                for (Iterator<String> it = supplied.keys(); it.hasNext();) {
                    String name = it.next();
                    String low = name.toLowerCase(Locale.ROOT);
                    if (!Arrays.asList("host", "connection", "content-length", "accept-encoding").contains(low)) {
                        headers.put(name, supplied.getString(name));
                    }
                }
            }
            if (!ref.isEmpty()) headers.put("Referer", ref);
            else if (!headers.containsKey("Referer")) {
                try {
                    URL u = new URL(target);
                    headers.put("Referer", u.getProtocol() + "://" + u.getAuthority() + "/");
                } catch (Exception ignored) {}
            }
            HttpURLConnection conn = connectWithRetry(target, "GET", headers, null);
            int status = conn.getResponseCode();
            if (status < 200 || status >= 400) {
                conn.disconnect();
                return reply(newFixedLengthResponse(Response.Status.OK, "text/vtt; charset=utf-8", "WEBVTT\n\n"));
            }
            byte[] rawBytes;
            try (InputStream in = conn.getInputStream()) {
                rawBytes = readLimited(in, MAX_PLAYLIST_BYTES);
            } finally {
                conn.disconnect();
            }
            if (rawBytes.length > 2 && (rawBytes[0] & 0xff) == 0x1f && (rawBytes[1] & 0xff) == 0x8b) {
                try (GZIPInputStream gz = new GZIPInputStream(new ByteArrayInputStream(rawBytes))) {
                    rawBytes = readLimited(gz, MAX_PLAYLIST_BYTES);
                } catch (Exception ignored) {}
            }
            String text = new String(rawBytes, StandardCharsets.UTF_8);
            if (text.indexOf('\uFFFD') >= 0) {
                try { text = new String(rawBytes, Charset.forName("windows-1254")); } catch (Exception ignored) {}
            }
            String vtt = convertSrtToVtt(text);
            return reply(newFixedLengthResponse(Response.Status.OK, "text/vtt; charset=utf-8", vtt));
        } catch (Exception ignored) {
            return reply(newFixedLengthResponse(Response.Status.OK, "text/vtt; charset=utf-8", "WEBVTT\n\n"));
        }
    }

    private static String convertSrtToVtt(String rawText) {
        String text = (rawText == null ? "" : rawText).replace("\uFEFF", "").replace("\r\n", "\n").replace("\r", "\n").trim();
        if (text.startsWith("WEBVTT")) return text;
        text = text.replaceAll("(?im)^.*(?:OpenSubtitles|osdb\\.link|ai\\.OpenSubtitles|VIP\\s*üyelik).*\\n?", "");
        text = text.replaceAll("(\\d{1,2}:\\d{2}:\\d{2})[,.](\\d{3})", "$1.$2");
        text = text.replaceAll("(?m)^(\\d):(\\d{2}:\\d{2}\\.\\d{3})", "0$1:$2");
        return "WEBVTT\n\n" + text.trim() + "\n";
    }

    private HttpURLConnection connectWithRetry(String target, String method, Map<String, String> headers, byte[] body) throws Exception {
        boolean canRetry = "GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method);
        try {
            return connect(target, method, headers, body);
        } catch (IOException firstError) {
            if (!canRetry) throw firstError;
            try { Thread.sleep(150); } catch (InterruptedException ignored) {}
            return connect(target, method, headers, body);
        }
    }

    private HttpURLConnection connect(String target, String method, Map<String, String> headers, byte[] body) throws Exception {
        for (int hop = 0; hop < 6; hop++) {
            URL url = new URL(target);
            if (!url.getProtocol().equals("https") && !url.getProtocol().equals("http")) throw new IOException("Unsupported scheme");
            if (url.getUserInfo() != null) throw new IOException("User info not allowed");
            String origHost = url.getHost();
            String dohIp = null;
            boolean needDoh = false;
            try {
                for (InetAddress address : InetAddress.getAllByName(origHost)) {
                    if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()) throw new IOException("Local destination");
                    if ("195.175.254.2".equals(address.getHostAddress())) needDoh = true;
                }
            } catch (UnknownHostException uhe) {
                needDoh = true;
            }
            if (needDoh && "https".equals(url.getProtocol())) {
                dohIp = dohResolveIpv4(origHost);
            }
            HttpURLConnection conn;
            if (dohIp != null) {
                int port = url.getPort() > 0 ? url.getPort() : 443;
                URL ipUrl = new URL("https", dohIp, port, url.getFile());
                HttpsURLConnection hc = (HttpsURLConnection) ipUrl.openConnection();
                hc.setSSLSocketFactory(createSniSocketFactory(origHost));
                hc.setHostnameVerifier((h, session) -> HttpsURLConnection.getDefaultHostnameVerifier().verify(origHost, session));
                hc.setRequestProperty("Host", url.getAuthority());
                conn = hc;
            } else {
                conn = (HttpURLConnection) url.openConnection();
            }
            conn.setInstanceFollowRedirects(false); conn.setConnectTimeout(8000); conn.setReadTimeout(25000); conn.setRequestMethod(method);
            for (Map.Entry<String, String> e : headers.entrySet()) conn.setRequestProperty(e.getKey(), e.getValue());
            String cookies = CookieManager.getInstance().getCookie(target);
            if (cookies != null && !cookies.isEmpty()) conn.setRequestProperty("Cookie", cookies);
            if (body != null) { conn.setDoOutput(true); try (OutputStream out = conn.getOutputStream()) { out.write(body); } }
            int status = conn.getResponseCode();
            for (Map.Entry<String, List<String>> e : conn.getHeaderFields().entrySet()) {
                if (e.getKey() != null && e.getKey().equalsIgnoreCase("Set-Cookie")) for (String cookie : e.getValue()) CookieManager.getInstance().setCookie(target, cookie);
            }
            if (status != 301 && status != 302 && status != 303 && status != 307 && status != 308) return conn;
            String location = conn.getHeaderField("Location"); conn.disconnect();
            if (location == null) throw new IOException("Missing redirect");
            URL next = new URL(url, location);
            if (!next.getHost().equalsIgnoreCase(url.getHost())) {
                headers.remove("Authorization"); headers.remove("Cookie");
            }
            target = next.toString();
            if (status == 303 || ((status == 301 || status == 302) && method.equals("POST"))) { method = "GET"; body = null; }
        }
        throw new IOException("Redirect limit");
    }

    private static String enc(String value) throws Exception { return URLEncoder.encode(value, "UTF-8"); }
    private static byte[] readLimited(InputStream in, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buffer = new byte[8192]; int count;
        while ((count = in.read(buffer)) != -1) { if (out.size() + count > limit) throw new IOException("Response too large"); out.write(buffer, 0, count); }
        return out.toByteArray();
    }
}
