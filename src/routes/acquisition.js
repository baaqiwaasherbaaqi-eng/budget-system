// ============================================
// Routes: Acquisition (فرآیند تملک املاک)
// ============================================

import { toShamsi, addDaysToShamsi } from "../date.js";
import { logAction } from "../middleware/logger.js";
import { checkPermission } from "../middleware/permission.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";
import {
  STAGES,
  STATUSES,
  logWorkflow,
  updateCaseStatus,
  getCouncilQuorum,
} from "../services/workflow.service.js";

export async function handleAcquisition(request, env, ctx, url) {
  // ============================================
  // GET: لیست پرونده‌های تملک
  // ============================================
  if (url.pathname === "/api/acquisition" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "acquisition.view"
      );
      if (!hasAccess) return jsonError("دسترسی غیرمجاز", 403);

      const status = url.searchParams.get("status");
      const stage = url.searchParams.get("stage");
      const search = url.searchParams.get("q");
      const assignedToMe = url.searchParams.get("assigned_to_me");

      let query = "SELECT * FROM acquisition_cases WHERE 1=1";
      const params = [];

      if (status) {
        query += " AND current_status = ?";
        params.push(status);
      }
      if (stage) {
        query += " AND current_stage = ?";
        params.push(parseInt(stage));
      }
      if (search) {
        query += " AND (property_title LIKE ? OR property_address LIKE ? OR previous_owner_name LIKE ?)";
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      if (assignedToMe === "1") {
        query += " AND current_assignee_user_id = ?";
        params.push(auth.userData.userId);
      }

      query += " ORDER BY id DESC";

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      console.error("acquisition GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: یک پرونده خاص
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "acquisition.view"
      );
      if (!hasAccess) return jsonError("دسترسی غیرمجاز", 403);

      const id = url.pathname.split("/").pop();

      const caseData = await env.DB.prepare(
        "SELECT * FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      // گردش کار
      const workflow = await env.DB.prepare(
        "SELECT * FROM acquisition_workflow WHERE case_id = ? ORDER BY created_at DESC"
      )
        .bind(id)
        .all();

      // امضاها
      const signatures = await env.DB.prepare(
        "SELECT * FROM acquisition_signatures WHERE case_id = ? ORDER BY signed_at DESC"
      )
        .bind(id)
        .all();

      // رأی‌گیری شورا
      const votes = await env.DB.prepare(
        "SELECT * FROM council_votes WHERE case_id = ? ORDER BY voted_at DESC"
      )
        .bind(id)
        .all();

      return jsonOk({
        case: caseData,
        workflow: workflow.results,
        signatures: signatures.results,
        votes: votes.results,
      });
    } catch (error) {
      console.error("acquisition GET one error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: ایجاد پرونده جدید
  // ============================================
  if (url.pathname === "/api/acquisition" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "acquisition.add"
      );
      if (!hasAccess) return jsonError("دسترسی غیرمجاز", 403);

      const body = await request.json();

      if (!body.property_title) {
        return jsonError("عنوان ملک الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO acquisition_cases (
          property_id, property_title, property_address, property_type,
          total_area, land_area, building_area, has_document,
          document_district, document_main_no, document_sub_no,
          previous_owner_name, previous_owner_phone,
          previous_usage_type, current_usage_type,
          structure_type, acquisition_date_shamsi, structure_age_at_acquisition,
          expert_price, agreed_price, price_difference,
          area_in_project, project_title, area_outside_project, notes,
          current_stage, current_status, current_assignee_user_id, current_assignee_role,
          created_at_shamsi, updated_at_shamsi, created_by
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          1, 'draft', ?, 'property_officer', ?, ?, ?
        )`
      )
        .bind(
          body.property_id || null,
          body.property_title,
          body.property_address || null,
          body.property_type || null,
          body.total_area || null,
          body.land_area || null,
          body.building_area || null,
          body.has_document ? 1 : 0,
          body.document_district || null,
          body.document_main_no || null,
          body.document_sub_no || null,
          body.previous_owner_name || null,
          body.previous_owner_phone || null,
          body.previous_usage_type || null,
          body.current_usage_type || null,
          body.structure_type || null,
          body.acquisition_date_shamsi || null,
          body.structure_age_at_acquisition || null,
          body.expert_price || null,
          body.agreed_price || null,
          body.price_difference || null,
          body.area_in_project || null,
          body.project_title || null,
          body.area_outside_project || null,
          body.notes || null,
          auth.userData.userId,
          nowShamsi,
          nowShamsi,
          auth.userData.userId
        )
        .run();

      const caseId = result.meta.last_row_id;

      await logWorkflow(env, caseId, 1, "created", auth.userData, {
        property_title: body.property_title,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_created",
          "acquisition_cases",
          caseId,
          { property_title: body.property_title }
        )
      );

      return jsonOk({ success: true, id: caseId }, 201);
    } catch (error) {
      console.error("acquisition POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // PUT: ویرایش پرونده
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "acquisition.edit"
      );
      if (!hasAccess) return jsonError("دسترسی غیرمجاز", 403);

      const id = url.pathname.split("/").pop();
      const body = await request.json();

      const nowShamsi = toShamsi(new Date());

      const fields = [];
      const values = [];

      const updatable = [
        "property_title", "property_address", "property_type",
        "total_area", "land_area", "building_area", "has_document",
        "document_district", "document_main_no", "document_sub_no",
        "previous_owner_name", "previous_owner_phone",
        "previous_usage_type", "current_usage_type",
        "structure_type", "acquisition_date_shamsi", "structure_age_at_acquisition",
        "expert_price", "agreed_price", "price_difference",
        "area_in_project", "project_title", "area_outside_project", "notes",
      ];

      for (const key of updatable) {
        if (body[key] !== undefined) {
          fields.push(`${key} = ?`);
          values.push(body[key]);
        }
      }

      if (fields.length === 0) {
        return jsonError("داده‌ای برای به‌روزرسانی نیست", 400);
      }

      fields.push("updated_at_shamsi = ?");
      values.push(nowShamsi);
      values.push(id);

      await env.DB.prepare(
        `UPDATE acquisition_cases SET ${fields.join(", ")} WHERE id = ?`
      )
        .bind(...values)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("acquisition PUT error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // DELETE: حذف پرونده (فقط draft)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "acquisition.delete"
      );
      if (!hasAccess) return jsonError("دسترسی غیرمجاز", 403);

      const id = url.pathname.split("/").pop();

      const caseData = await env.DB.prepare(
        "SELECT current_status FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_status !== "draft") {
        return jsonError("فقط پرونده‌های پیش‌نویس قابل حذف هستند", 400);
      }

      await env.DB.prepare("DELETE FROM acquisition_cases WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("acquisition DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: انتقال به مرحله بعد (Advance)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/advance$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { action, details } = body;

      const caseData = await env.DB.prepare(
        "SELECT * FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      const currentStage = caseData.current_stage;
      const nextStage = currentStage + 1;
      const nextStageInfo = STAGES[nextStage];

      if (!nextStageInfo) {
        return jsonError("مرحله بعدی وجود ندارد", 400);
      }

      // ثبت در گردش کار
      await logWorkflow(
        env,
        id,
        currentStage,
        action || "advanced",
        auth.userData,
        details || {}
      );

      // به‌روزرسانی پرونده
      await updateCaseStatus(env, id, {
        current_stage: nextStage,
        current_status: "pending",
        current_assignee_role: nextStageInfo.role,
        deadline_shamsi: nextStage === 8 ? addDaysToShamsi(toShamsi(new Date()), 15) : null,
      });

      return jsonOk({
        success: true,
        current_stage: nextStage,
        stage_label: nextStageInfo.label,
      });
    } catch (error) {
      console.error("acquisition advance error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: کارتابل من (Inbox)
  // ============================================
  if (url.pathname === "/api/acquisition/inbox" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      // ✅ admin همه‌چیز رو می‌بینه
      const isAdmin = auth.userData.role === "admin";

      let query, params;

      if (isAdmin) {
        query = "SELECT * FROM acquisition_cases ORDER BY id DESC";
        params = [];
      } else {
        query = `SELECT * FROM acquisition_cases 
                 WHERE current_assignee_user_id = ? 
                    OR current_assignee_role = ?
                 ORDER BY id DESC`;
        params = [auth.userData.userId, auth.userData.role];
      }

      const items = await env.DB.prepare(query).bind(...params).all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("acquisition inbox error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: آمار (Summary)
  // ============================================
  if (
    url.pathname === "/api/acquisition/summary" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const total = await env.DB.prepare(
        "SELECT COUNT(*) as count FROM acquisition_cases"
      ).first();

      const byStatus = await env.DB.prepare(
        "SELECT current_status, COUNT(*) as count FROM acquisition_cases GROUP BY current_status"
      ).all();

      const byStage = await env.DB.prepare(
        "SELECT current_stage, COUNT(*) as count FROM acquisition_cases GROUP BY current_stage ORDER BY current_stage"
      ).all();

      return jsonOk({
        total: total.count || 0,
        by_status: byStatus.results,
        by_stage: byStage.results,
      });
    } catch (error) {
      console.error("acquisition summary error:", error);
      return jsonError(error.message, 500);
    }
  }


    // ============================================
  // POST: انتخاب کارشناس (مرحله ۲)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/expert$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { expert_id, details } = body;

      if (!expert_id) {
        return jsonError("شناسه کارشناس الزامی است", 400);
      }

      // چک: کارشناس وجود داره؟
      const expert = await env.DB.prepare(
        "SELECT id, full_name, license_number FROM official_experts WHERE id = ? AND is_active = 1"
      )
        .bind(expert_id)
        .first();

      if (!expert) {
        return jsonError("کارشناس یافت نشد یا غیرفعال است", 404);
      }

      // چک: پرونده توی مرحله ۲ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 2) {
        return jsonError(
          `این عملیات فقط در مرحله ۲ (انتخاب کارشناس) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      // ذخیره expert_id
      await env.DB.prepare(
        "UPDATE acquisition_cases SET expert_id = ?, updated_at_shamsi = ? WHERE id = ?"
      )
        .bind(expert_id, toShamsi(new Date()), id)
        .run();

      // ثبت در گردش کار
      await logWorkflow(env, id, 2, "expert_selected", auth.userData, {
        expert_id: expert.id,
        expert_name: expert.full_name,
        license_number: expert.license_number,
        ...details,
      });

      return jsonOk({
        success: true,
        expert_id: expert.id,
        expert_name: expert.full_name,
      });
    } catch (error) {
      console.error("acquisition expert error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}