package cn.edu.hzcu.campushub.auth;

import cn.edu.hzcu.campushub.common.ApiException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import tools.jackson.databind.JsonNode;

public final class AuthInput {
    /** 学生校园邮箱域名。 */
    public static final String STUDENT_EMAIL_DOMAIN = "stu.hzcu.edu.cn";
    /** 教师校园邮箱域名。 */
    public static final String TEACHER_EMAIL_DOMAIN = "hzcu.edu.cn";
    /** 规则接口展示用的校园邮箱域名说明。 */
    public static final String CAMPUS_EMAIL_DOMAIN = STUDENT_EMAIL_DOMAIN + " / " + TEACHER_EMAIL_DOMAIN;
    private static final Pattern CAMPUS_EMAIL = Pattern.compile(
            "[a-z0-9](?:[a-z0-9._+%\\-]{0,62}[a-z0-9])?@(?:"
                    + Pattern.quote(STUDENT_EMAIL_DOMAIN) + "|" + Pattern.quote(TEACHER_EMAIL_DOMAIN) + ")");
    private AuthInput() {}
    public static String email(String value) {
        if (value == null) throw ApiException.invalid();
        String email = value.strip().toLowerCase(Locale.ROOT);
        if (!CAMPUS_EMAIL.matcher(email).matches() || email.contains("..")) throw ApiException.invalid();
        return email;
    }
    public static String password(String value) {
        if (value == null) throw ApiException.invalid();
        int characters = value.codePointCount(0,value.length());
        if (characters < 8 || characters > 64 || !StandardCharsets.UTF_8.newEncoder().canEncode(value)
                || value.getBytes(StandardCharsets.UTF_8).length > 72) throw ApiException.invalid();
        return value;
    }
    public static String challenge(String value) {
        if (value == null || !value.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) throw ApiException.invalid();
        return value;
    }
    public static String code(String value) {
        if (value == null || !value.matches("[0-9]{6}")) throw ApiException.invalid();
        return value;
    }
    public static void fields(JsonNode body, String... fields) {
        if (body == null || !body.isObject() || body.size() != fields.length) throw ApiException.invalid();
        Set<String> expected = Set.of(fields);
        for (var field : body.properties()) if (!expected.contains(field.getKey()) || !field.getValue().isString()) throw ApiException.invalid();
    }
    public static String value(JsonNode body,String field) { return body.path(field).asString(); }
}
