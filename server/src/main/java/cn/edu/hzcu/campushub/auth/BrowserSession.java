package cn.edu.hzcu.campushub.auth;

import java.time.Instant;
import java.util.List;

/** Cookie transport for same-origin browser requests. Native clients keep Bearer transport. */
public enum BrowserSession {
    USER("campushub_user", "/api/v1", "/api/v1/me"),
    ADMIN("campushub_admin", "/api/v1/admin", "/api/v1/admin/me"),
    OPS("campushub_ops", "/api/v1/ops", "/api/v1/ops/me");

    public static final String HEADER = "X-CampusHub-Session";
    public static final String BOOTSTRAP = "cookie";
    private final String name;
    private final String path;
    private final String identityPath;

    BrowserSession(String name, String path, String identityPath) {
        this.name = name;
        this.path = path;
        this.identityPath = identityPath;
    }

    public boolean isLogin(String requestPath, String method) {
        return "POST".equals(method) && (path + "/auth/login").equals(requestPath);
    }

    public boolean isLogout(String requestPath, String method) {
        return "POST".equals(method) && (path + "/auth/logout").equals(requestPath);
    }

    public static boolean isSameOrigin(String metadata) {
        return "same-origin".equals(metadata);
    }

    public String token(List<String> cookieHeaders) {
        String token = null;
        for (String header : cookieHeaders) {
            for (String part : header.split(";")) {
                String entry = part.trim();
                if (!entry.startsWith(name + "=")) continue;
                String value = entry.substring(name.length() + 1);
                if (token != null || !value.matches("[a-zA-Z0-9_-]{16,128}")) return null;
                token = value;
            }
        }
        return token;
    }

    public boolean matches(String requestPath, String method, String supplied, String token) {
        return (identityPath.equals(requestPath) && "GET".equals(method) && BOOTSTRAP.equals(supplied))
                || binding(token).equals(supplied);
    }

    public static String binding(String token) {
        // A proof of which session the tab last verified, never an authentication credential.
        return AuthCrypto.tokenDigest("browser-session:" + token).substring(0, 32);
    }

    public record Login(String tokenType, String sessionId, Instant expiresAt) {
        public static Login from(String token, Instant expiresAt) {
            return new Login("Cookie", binding(token), expiresAt);
        }
    }

    public String cookie(String token, long maxAge, String origin) {
        // All non-loopback browser deployments require HTTPS.
        boolean localHttp = origin != null && origin.matches("http://(?:localhost|127\\.0\\.0\\.1|\\[::1\\])(?::[0-9]{1,5})?");
        return name + "=" + token + "; Path=" + path + "; Max-Age=" + maxAge
                + "; HttpOnly; SameSite=Strict" + (localHttp ? "" : "; Secure");
    }
}
