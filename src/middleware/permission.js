// ============================================
// چک Permission
// ============================================

export async function checkPermission(env, userId, permissionKey) {
  try {
    // گرفتن نقش کاربر
    const user = await env.DB.prepare("SELECT role FROM users WHERE id = ?")
      .bind(userId)
      .first();

    if (!user) return false;

    // admin همیشه دسترسی داره
    if (user.role === "admin") return true;

    // چک user_permissions (override)
    const userPerm = await env.DB.prepare(
      "SELECT granted FROM user_permissions WHERE user_id = ? AND permission_key = ?"
    )
      .bind(userId, permissionKey)
      .first();

    if (userPerm) {
      return userPerm.granted === 1;
    }

    // چک role_permissions
    const rolePerm = await env.DB.prepare(
      "SELECT granted FROM role_permissions WHERE role = ? AND permission_key = ?"
    )
      .bind(user.role, permissionKey)
      .first();

    if (rolePerm) {
      return rolePerm.granted === 1;
    }

    return false;
  } catch (error) {
    console.error("checkPermission error:", error);
    return false;
  }
}