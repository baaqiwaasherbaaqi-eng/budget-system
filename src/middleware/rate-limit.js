// ============================================
// Rate Limiting ساده
// ============================================

export async function checkRateLimit(
  env,
  ip,
  action,
  maxRequests = 10,
  windowSeconds = 60
) {
  try {
    const windowStart = new Date(
      Date.now() - windowSeconds * 1000
    ).toISOString();

    const result = await env.DB.prepare(
      `
      SELECT COUNT(*) as count FROM audit_log
      WHERE ip_address = ? AND action = ? AND created_at > ?
    `
    )
      .bind(ip, action, windowStart)
      .first();

    return (result.count || 0) < maxRequests;
  } catch {
    return true; // در صورت خطا، اجازه بده
  }
}