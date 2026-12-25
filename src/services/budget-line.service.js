// ============================================
// سرویس budget_lines — upsert خودکار
// ============================================

export async function upsertBudgetLine(env, data) {
  const existing = await env.DB.prepare(
    `SELECT id, description_edited FROM budget_lines WHERE unique_hash = ?`
  )
    .bind(data.unique_hash)
    .first();

  if (existing) {
    if (!existing.description_edited) {
      await env.DB.prepare(
        `UPDATE budget_lines SET 
          description = ?, 
          organization_id = COALESCE(organization_id, ?),
          operational_id = COALESCE(operational_id, ?),
          is_active = 1,
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(
          data.description,
          data.organization_id,
          data.operational_id || null,
          data.nowShamsi,
          existing.id
        )
        .run();
      return "updated";
    }

    // اگه description ویرایش شده، فقط is_active رو برگردون
    if (existing.description_edited) {
      await env.DB.prepare(
        `UPDATE budget_lines SET is_active = 1 WHERE id = ?`
      )
        .bind(existing.id)
        .run();
      return "updated";
    }
    return null;
  }

  await env.DB.prepare(
    `INSERT INTO budget_lines
     (fiscal_year_id, unique_hash, link_type, link_target_id, task_id,
      decree_item_code, organization_id, person_id, goods_id, operational_id,
      description, description_edited, is_auto_generated,
      priority, quantity, unit_price_current, inflation_rate,
      unit_price_adjusted, total_amount, status, is_active,
      created_by, created_at_shamsi, updated_at_shamsi)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1,
             1, 1, 0, 0, 0, 0, 'draft', 1, ?, ?, ?)`
  )
    .bind(
      data.fiscal_year_id,
      data.unique_hash,
      data.link_type,
      data.link_target_id,
      data.task_id || null,
      data.decree_item_code || null,
      data.organization_id || null,
      data.person_id || null,
      data.goods_id || null,
      data.operational_id || null,
      data.description,
      data.created_by,
      data.nowShamsi,
      data.nowShamsi
    )
    .run();

  return "created";
}