// ============================================
// Routes: Revisions (اصلاح بودجه)
// ============================================

import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleRevisions(request, env, ctx, url) {
  // GET: لیست اصلاحات
  if (url.pathname === "/api/revisions" && request.method === "GET") {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    let query = `
      SELECT br.*, 
             bp.title as budget_title,
             u1.full_name as creator_name,
             u2.full_name as approver_name
      FROM budget_revisions br
      LEFT JOIN budget_proposals bp ON br.budget_proposal_id = bp.id
      LEFT JOIN users u1 ON br.created_by = u1.id
      LEFT JOIN users u2 ON br.approved_by = u2.id
    `;
    const params = [];

    if (fiscalYearId) {
      query += " WHERE br.fiscal_year_id = ?";
      params.push(fiscalYearId);
    }

    query += " ORDER BY br.created_at DESC";

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // POST: ثبت اصلاح جدید
  if (url.pathname === "/api/revisions" && request.method === "POST") {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const {
      fiscal_year_id,
      budget_proposal_id,
      revision_type,
      new_amount,
      reason,
    } = await request.json();

    if (!fiscal_year_id || !revision_type || !reason) {
      return jsonError("همه فیلدهای الزامی را پر کنید", 400);
    }

    let old_amount = 0;
    let difference = 0;

    // برای increase/decrease/remove باید budget_proposal_id باشه
    if (revision_type !== "add") {
      if (!budget_proposal_id) {
        return jsonError("بودجه را انتخاب کنید", 400);
      }

      const budget = await env.DB.prepare(
        "SELECT amount FROM budget_proposals WHERE id = ?"
      )
        .bind(budget_proposal_id)
        .first();

      if (!budget) {
        return jsonError("بودجه یافت نشد", 404);
      }

      old_amount = budget.amount;

      if (revision_type === "increase") {
        if (!new_amount || new_amount <= 0) {
          return jsonError("مبلغ افزایش الزامی است", 400);
        }
        difference = parseFloat(new_amount);
      } else if (revision_type === "decrease") {
        if (!new_amount || new_amount <= 0) {
          return jsonError("مبلغ کاهش الزامی است", 400);
        }
        difference = -parseFloat(new_amount);
      } else if (revision_type === "remove") {
        difference = -old_amount;
      }
      // BUG FIX: else if (revision_type === "add") حذف شد (کد مرده بود)
    } else {
      // add
      if (!new_amount || new_amount <= 0) {
        return jsonError("مبلغ الزامی است", 400);
      }
      difference = parseFloat(new_amount);
    }

    try {
      const result = await env.DB.prepare(
        `INSERT INTO budget_revisions 
        (fiscal_year_id, budget_proposal_id, revision_type, old_amount, new_amount, difference, reason, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          fiscal_year_id,
          budget_proposal_id || null,
          revision_type,
          old_amount,
          new_amount || null,
          difference,
          reason,
          auth.userData.userId
        )
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      return jsonError("خطا در ثبت: " + error.message, 400);
    }
  }

  // PUT: تأیید یا رد اصلاح
  if (url.pathname === "/api/revisions/approve" && request.method === "PUT") {
    const auth = await requireAuth(request, env, ["admin", "manager"]);
    if (!auth.ok) return auth.response;

    const { id, status } = await request.json();

    if (!id || !["approved", "rejected"].includes(status)) {
      return jsonError("اطلاعات ناقص", 400);
    }

    if (status === "approved") {
      const revision = await env.DB.prepare(
        "SELECT * FROM budget_revisions WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!revision) {
        return jsonError("اصلاح یافت نشد", 404);
      }

      if (revision.status !== "pending") {
        return jsonError("این اصلاح قبلاً بررسی شده", 400);
      }

      if (revision.revision_type === "add") {
        // ⚠️ BUG FIX: organization_id و economic_class_id از revision خونده می‌شن
        // اگه توی DB ذخیره نشدن، از اولین سازمان/طبقه‌بندی موجود استفاده می‌کنیم
        const firstOrg = await env.DB.prepare(
          "SELECT id FROM base_data WHERE section = 'organization' AND is_active = 1 LIMIT 1"
        ).first();
        const firstEcon = await env.DB.prepare(
          "SELECT id FROM base_data WHERE section = 'economic' AND is_active = 1 LIMIT 1"
        ).first();

        const orgId = revision.organization_id || (firstOrg ? firstOrg.id : 1);
        const econId =
          revision.economic_class_id || (firstEcon ? firstEcon.id : 1);

        await env.DB.prepare(
          `INSERT INTO budget_proposals 
          (fiscal_year_id, organization_id, economic_class_id, title, amount, status, proposed_by)
          VALUES (?, ?, ?, ?, ?, 'approved', ?)`
        )
          .bind(
            revision.fiscal_year_id,
            orgId,
            econId,
            revision.title || "ردیف جدید (اصلاح بودجه)",
            revision.new_amount,
            revision.created_by
          )
          .run();
      } else if (revision.revision_type === "increase") {
        const currentBudget = await env.DB.prepare(
          "SELECT amount FROM budget_proposals WHERE id = ?"
        )
          .bind(revision.budget_proposal_id)
          .first();

        const newTotal = currentBudget.amount + revision.new_amount;
        await env.DB.prepare(
          `UPDATE budget_proposals SET amount = ? WHERE id = ?`
        )
          .bind(newTotal, revision.budget_proposal_id)
          .run();
      } else if (revision.revision_type === "decrease") {
        const currentBudget = await env.DB.prepare(
          "SELECT amount FROM budget_proposals WHERE id = ?"
        )
          .bind(revision.budget_proposal_id)
          .first();

        const newTotal = currentBudget.amount - revision.new_amount;
        await env.DB.prepare(
          `UPDATE budget_proposals SET amount = ? WHERE id = ?`
        )
          .bind(newTotal, revision.budget_proposal_id)
          .run();
      }
    }

    await env.DB.prepare(
      `UPDATE budget_revisions 
      SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP
      WHERE id = ?`
    )
      .bind(status, auth.userData.userId, id)
      .run();

    return jsonOk({ success: true });
  }

  return null;
}