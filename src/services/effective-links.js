// ============================================
// سرویس effective-links — منطق inherit/exclusion
// ============================================

/**
 * گرفتن اطلاعات denormalized از منبع
 */
export async function getLinkTargetInfo(env, linkType, targetId) {
  try {
    if (linkType === "person") {
      const p = await env.DB.prepare(
        "SELECT code, full_name, level FROM persons WHERE id = ?"
      )
        .bind(targetId)
        .first();
      if (p) return { code: p.code, title: p.full_name, level: p.level };
    } else if (linkType === "decree_type") {
      const t = await env.DB.prepare(
        "SELECT code, title FROM base_data WHERE id = ? AND section = 'decree_type'"
      )
        .bind(targetId)
        .first();
      if (t) return { code: t.code, title: t.title };
    } else {
      // goods, organization
      const t = await env.DB.prepare(
        "SELECT code, title, level FROM base_data WHERE id = ?"
      )
        .bind(targetId)
        .first();
      if (t) return { code: t.code, title: t.title, level: t.level };
    }
  } catch (e) {
    console.error("getLinkTargetInfo error:", e);
  }
  return null;
}

/**
 * گرفتن همه سطح ۴های زیر یک شاخه از persons
 */
export async function getPersonDescendantsLevel4(env, personId) {
  const rows = await env.DB.prepare(
    `WITH RECURSIVE subtree(id) AS (
      SELECT id FROM persons WHERE id = ?
      UNION ALL
      SELECT p.id FROM persons p
      INNER JOIN subtree s ON p.parent_id = s.id
    )
    SELECT id FROM persons
    WHERE id IN (SELECT id FROM subtree) AND level = 4 AND is_active = 1`
  )
    .bind(personId)
    .all();
  return (rows.results || []).map((r) => r.id);
}