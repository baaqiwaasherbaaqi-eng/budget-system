// ============================================
// ثبت لاگ (Audit Log)
// ============================================

export async function logAction(
  env,
  request,
  userData,
  action,
  entityType,
  entityId,
  details
) {
  try {
    const ip =
      request.headers.get("CF-Connecting-IP") ||
      request.headers.get("X-Forwarded-For") ||
      "unknown";
    const userAgent = request.headers.get("User-Agent") || "unknown";

    await env.DB.prepare(
      `
      INSERT INTO audit_log (user_id, username, action, entity_type, entity_id, details, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
      .bind(
        userData ? userData.userId : null,
        userData ? userData.username : null,
        action,
        entityType || null,
        entityId || null,
        details ? JSON.stringify(details) : null,
        ip,
        userAgent
      )
      .run();
  } catch (error) {
    console.error("Audit log error:", error);
  }
}