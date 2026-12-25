// ============================================
// Auth Guard — کاهش تکرار چک احراز هویت
// ============================================
import { verifyToken } from "../auth.js";
import { corsHeaders } from "../middleware/cors.js";

/**
 * چک احراز هویت + نقش
 * @param {Request} request
 * @param {object} env
 * @param {string[]} allowedRoles - نقش‌های مجاز (مثلاً ["admin", "manager"])
 * @returns {{ ok: true, userData } | { ok: false, response: Response }}
 */
export async function requireAuth(request, env, allowedRoles = null) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: "احراز هویت لازم است" }),
        { status: 401, headers: corsHeaders }
      ),
    };
  }

  const token = authHeader.replace("Bearer ", "");
  const userData = await verifyToken(token, env.JWT_SECRET);

  if (!userData) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: "توکن نامعتبر" }),
        { status: 401, headers: corsHeaders }
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(userData.role)) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: "دسترسی غیرمجاز" }),
        { status: 403, headers: corsHeaders }
      ),
    };
  }

  return { ok: true, userData };
}

/**
 * پاسخ JSON موفق
 */
export function jsonOk(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders,
  });
}

/**
 * پاسخ JSON خطا
 */
export function jsonError(message, status = 400) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: corsHeaders,
  });
}