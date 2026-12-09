package cn.edu.hzcu.campushub.auth;

import cn.edu.hzcu.campushub.common.ApiException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

@Component
@Order(org.springframework.core.Ordered.HIGHEST_PRECEDENCE + 18)
public class BrowserSessionFilter extends OncePerRequestFilter {
    private final HandlerExceptionResolver errors;

    public BrowserSessionFilter(@Qualifier("handlerExceptionResolver") HandlerExceptionResolver errors) {
        this.errors = errors;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {
        String supplied = request.getHeader(BrowserSession.HEADER);
        if (supplied == null) {
            chain.doFilter(request, response);
            return;
        }
        String path = request.getServletPath();
        String method = request.getMethod();
        BrowserSession domain = path.equals("/api/v1/admin") || path.startsWith("/api/v1/admin/")
                ? BrowserSession.ADMIN : BrowserSession.USER;
        response.setHeader("Cache-Control", "no-store");
        try {
            if (!BrowserSession.isSameOrigin(request.getHeader("Sec-Fetch-Site"))
                    || request.getHeader("Authorization") != null) {
                throw new ApiException(HttpStatus.FORBIDDEN, "ORIGIN_FORBIDDEN", "无法验证网页请求来源");
            }
            if (domain.isLogin(path, method)) {
                chain.doFilter(request, response);
                return;
            }
            String token = domain.token(Collections.list(request.getHeaders("Cookie")));
            if (token == null) {
                throw new ApiException(HttpStatus.UNAUTHORIZED, domain == BrowserSession.ADMIN
                        ? "ADMIN_UNAUTHORIZED" : "UNAUTHORIZED", "请重新登录");
            }
            if (!domain.matches(path, method, supplied, token)) {
                throw new ApiException(HttpStatus.CONFLICT, "SESSION_CHANGED", "网页会话已变化，请刷新页面");
            }
            response.setHeader(BrowserSession.HEADER, BrowserSession.binding(token));
            var authenticated = new HttpServletRequestWrapper(request) {
                @Override public String getHeader(String name) {
                    return "Authorization".equalsIgnoreCase(name) ? "Bearer " + token : super.getHeader(name);
                }
                @Override public java.util.Enumeration<String> getHeaders(String name) {
                    return "Authorization".equalsIgnoreCase(name) ? Collections.enumeration(List.of("Bearer " + token))
                            : super.getHeaders(name);
                }
            };
            chain.doFilter(authenticated, response);
        } catch (ApiException error) {
            if (errors.resolveException(request, response, null, error) == null) throw error;
        }
    }

    public static Object login(BrowserSession domain, HttpServletRequest request, HttpServletResponse response,
            String token, Instant expiresAt, Object nativeLogin) {
        if (request.getHeader(BrowserSession.HEADER) == null) return nativeLogin;
        long seconds = Math.max(1, java.time.Duration.between(Instant.now(), expiresAt).toSeconds());
        response.addHeader("Set-Cookie", domain.cookie(token, seconds, request.getHeader("Origin")));
        return BrowserSession.Login.from(token, expiresAt);
    }

    public static void logout(BrowserSession domain, HttpServletRequest request, HttpServletResponse response) {
        if (request.getHeader(BrowserSession.HEADER) != null) {
            response.addHeader("Set-Cookie", domain.cookie("", 0, request.getHeader("Origin")));
        }
    }
}
