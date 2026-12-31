import { toShamsi } from "../date.js";

// ============================================
// Workflow Service — موتور گردش کار تملک
// ============================================

export const STAGES = {
  1: { key: "info", label: "اطلاعات ملک", role: "property_officer" },
  2: { key: "expert", label: "انتخاب کارشناس", role: "property_officer" },
  3: { key: "invite", label: "دعوت مالک", role: "property_officer" },
  4: { key: "negotiate", label: "توافق و صورتجلسه", role: "property_officer" },
  5: { key: "mayor", label: "امضای شهردار", role: "mayor" },
  6: { key: "council_secretariat", label: "دبیرخانه شورا", role: "council_secretary" },
  7: { key: "council_vote", label: "رأی‌گیری شورا", role: "council_member" },
  8: { key: "governor", label: "هیئت تطبیق", role: "governor" },
  9: { key: "approved", label: "تصویب شد", role: "mayor" },
  10: { key: "execution", label: "در حال اجرا", role: "property_officer" },
  11: { key: "completed", label: "تکمیل شد", role: "property_officer" },
};

export const STATUSES = {
  draft: "پیش‌نویس",
  pending: "در انتظار",
  approved: "تصویب شده",
  rejected: "رد شده",
  completed: "تکمیل شده",
  objection: "ایراد هیئت تطبیق",
  auto_approved: "تصویب خودکار",
};

/**
 * ثبت یک عمل در تاریخچه گردش کار
 */
export async function logWorkflow(env, caseId, stage, action, actor, details = {}) {
  const nowShamsi = toShamsi(new Date());

  // ✅ جدید: اگه full_name نداریم، از users بگیر
  let actorName = actor?.fullName || actor?.username || null;
  if (actor?.userId && !actor?.fullName) {
    try {
      const user = await env.DB.prepare(
        "SELECT full_name FROM users WHERE id = ?"
      )
        .bind(actor.userId)
        .first();
      if (user && user.full_name) {
        actorName = user.full_name;
      }
    } catch (e) {}
  }

  await env.DB.prepare(
    `INSERT INTO acquisition_workflow 
     (case_id, stage, action, actor_user_id, actor_role, actor_name, details, created_at_shamsi)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      caseId,
      stage,
      action,
      actor?.userId || null,
      actor?.role || null,
      actorName,
      JSON.stringify(details),
      nowShamsi
    )
    .run();
}

/**
 * به‌روزرسانی وضعیت پرونده
 */
export async function updateCaseStatus(env, caseId, updates) {
  const fields = [];
  const values = [];

  if (updates.current_stage !== undefined) {
    fields.push("current_stage = ?");
    values.push(updates.current_stage);
  }
  if (updates.current_status !== undefined) {
    fields.push("current_status = ?");
    values.push(updates.current_status);
  }
  if (updates.current_assignee_user_id !== undefined) {
    fields.push("current_assignee_user_id = ?");
    values.push(updates.current_assignee_user_id);
  }
  if (updates.current_assignee_role !== undefined) {
    fields.push("current_assignee_role = ?");
    values.push(updates.current_assignee_role);
  }
  if (updates.deadline_shamsi !== undefined) {
    fields.push("deadline_shamsi = ?");
    values.push(updates.deadline_shamsi);
  }
  if (updates.final_price !== undefined) {
    fields.push("final_price = ?");
    values.push(updates.final_price);
  }
  if (updates.completed_at_shamsi !== undefined) {
    fields.push("completed_at_shamsi = ?");
    values.push(updates.completed_at_shamsi);
  }

  fields.push("updated_at_shamsi = ?");
  values.push(toShamsi(new Date()));

  if (values.length === 1) return;

  values.push(caseId);

  await env.DB.prepare(
    `UPDATE acquisition_cases SET ${fields.join(", ")} WHERE id = ?`
  )
    .bind(...values)
    .run();
}

/**
 * محاسبه حد نصاب شورا (نصف + ۱)
 */
export async function getCouncilQuorum(env) {
  const total = await env.DB.prepare(
    "SELECT COUNT(*) as count FROM council_members WHERE is_active = 1"
  ).first();

  const count = total?.count || 0;
  return {
    total: count,
    required: Math.floor(count / 2) + 1,
  };
}

