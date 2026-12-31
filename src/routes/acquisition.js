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

    // ============================================
  // POST: دعوت مالک (مرحله ۳ — Mock SMS)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/invite-owner$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { mobile, meeting_date_shamsi, meeting_time, meeting_location, message } = body;

      if (!mobile) {
        return jsonError("شماره موبایل مالک الزامی است", 400);
      }

      if (!meeting_date_shamsi) {
        return jsonError("تاریخ جلسه الزامی است", 400);
      }

      // چک: پرونده توی مرحله ۳ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 3) {
        return jsonError(
          `این عملیات فقط در مرحله ۳ (دعوت مالک) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      const nowShamsi = toShamsi(new Date());

      // متن پیامک پیش‌فرض
      const smsText = message || `جناب مالک محترم، به استناد پرونده تملک «${caseData.property_title}»، به جلسه توافق در تاریخ ${meeting_date_shamsi} ساعت ${meeting_time || "۱۰:۰۰"} در ${meeting_location || "شهرداری"} دعوت می‌شوید.`;

      // ۱. ثبت در sms_log (Mock)
      const smsResult = await env.DB.prepare(
        `INSERT INTO sms_log 
         (mobile, message, message_type, provider, status, case_id, template_key, sent_at_shamsi, entity_type, entity_id)
         VALUES (?, ?, 'invitation', 'mock', 'sent', ?, 'owner_invitation', ?, 'acquisition_case', ?)`
      )
        .bind(mobile, smsText, id, nowShamsi, id)
        .run();

      // ۲. Mock SMS — نمایش در Console
      console.log(`📱 [MOCK SMS] دعوت مالک به ${mobile}:`);
      console.log(`   ${smsText}`);

      // ۳. ثبت در گردش کار
      await logWorkflow(env, id, 3, "owner_invited", auth.userData, {
        mobile,
        meeting_date_shamsi,
        meeting_time: meeting_time || null,
        meeting_location: meeting_location || null,
        sms_id: smsResult.meta.last_row_id,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_owner_invited",
          "acquisition_cases",
          parseInt(id),
          { mobile, meeting_date_shamsi }
        )
      );

      return jsonOk({
        success: true,
        sms_id: smsResult.meta.last_row_id,
        mock_sms: smsText,
      });
    } catch (error) {
      console.error("acquisition invite-owner error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // GET: تاریخچه پیامک‌های یک پرونده
  // ============================================
  if (
    url.pathname === "/api/sms-log" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const caseId = url.searchParams.get("case_id");

      let query = "SELECT * FROM sms_log WHERE case_id IS NOT NULL";
      const params = [];

      if (caseId) {
        query += " AND case_id = ?";
        params.push(parseInt(caseId));
      }

      query += " ORDER BY id DESC LIMIT 100";

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      console.error("sms-log GET error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // POST: ثبت توافق و صورتجلسه (مرحله ۴)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/negotiation$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const {
        agreed_price,
        meeting_date_shamsi,
        meeting_location,
        committee_members,
        minutes_text,
      } = body;

      if (!agreed_price || agreed_price <= 0) {
        return jsonError("قیمت توافقی الزامی است", 400);
      }

      // چک: پرونده توی مرحله ۴ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage, expert_price, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 4) {
        return jsonError(
          `این عملیات فقط در مرحله ۴ (توافق و صورتجلسه) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      const expertPrice = parseFloat(caseData.expert_price) || 0;
      const agreedPrice = parseFloat(agreed_price);
      const priceDifference = agreedPrice - expertPrice;

      const nowShamsi = toShamsi(new Date());

      // ۱. ذخیره در acquisition_cases
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          agreed_price = ?,
          price_difference = ?,
          final_price = ?,
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(agreedPrice, priceDifference, agreedPrice, nowShamsi, id)
        .run();

      // ۲. ثبت اعضای کمیته در acquisition_signatures (اگه آرایه باشه)
      if (Array.isArray(committee_members) && committee_members.length > 0) {
        for (const member of committee_members) {
          if (!member.name) continue;
          await env.DB.prepare(
            `INSERT INTO acquisition_signatures
             (case_id, stage, signer_type, signer_name, is_approved, signed_at_shamsi)
             VALUES (?, 4, 'committee', ?, ?, ?)`
          )
            .bind(id, member.name, member.signed ? 1 : 0, nowShamsi)
            .run();
        }
      }

      // ۳. ثبت در گردش کار
      await logWorkflow(env, id, 4, "negotiated", auth.userData, {
        agreed_price: agreedPrice,
        expert_price: expertPrice,
        price_difference: priceDifference,
        meeting_date_shamsi: meeting_date_shamsi || null,
        meeting_location: meeting_location || null,
        committee_count: Array.isArray(committee_members) ? committee_members.length : 0,
        minutes_text: minutes_text ? minutes_text.substring(0, 200) : null,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_negotiated",
          "acquisition_cases",
          parseInt(id),
          { agreed_price: agreedPrice, price_difference: priceDifference }
        )
      );

      return jsonOk({
        success: true,
        agreed_price: agreedPrice,
        price_difference: priceDifference,
      });
    } catch (error) {
      console.error("acquisition negotiation error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // POST: ارسال به شهردار (مرحله ۵)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/send-to-mayor$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];

      // چک: پرونده توی مرحله ۵ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, agreed_price, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 5) {
        return jsonError(
          `این عملیات فقط در مرحله ۵ (امضای شهردار) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      const nowShamsi = toShamsi(new Date());

      // به‌روزرسانی: مسئول = mayor
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          current_assignee_role = 'mayor',
          current_status = 'pending',
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(nowShamsi, id)
        .run();

      // ثبت در گردش کار
      await logWorkflow(env, id, 5, "sent_to_mayor", auth.userData, {
        agreed_price: caseData.agreed_price,
        property_title: caseData.property_title,
      });

      return jsonOk({
        success: true,
        message: "پرونده به شهردار ارسال شد",
      });
    } catch (error) {
      console.error("acquisition send-to-mayor error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // POST: امضای شهردار (مرحله ۵ → ۶)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/mayor-approve$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { comment } = body || {};

      // چک: پرونده توی مرحله ۵ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 5) {
        return jsonError(
          `این عملیات فقط در مرحله ۵ (امضای شهردار) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      // چک: کاربر شهردار یا admin هست؟
      if (!["admin", "mayor"].includes(auth.userData.role)) {
        return jsonError("فقط شهردار یا مدیر سیستم می‌تواند امضا کند", 403);
      }

      const nowShamsi = toShamsi(new Date());

      // ۱. ثبت امضا
      await env.DB.prepare(
        `INSERT INTO acquisition_signatures
         (case_id, stage, signer_type, signer_user_id, signer_name, is_approved, signed_at_shamsi)
         VALUES (?, 5, 'mayor', ?, ?, 1, ?)`
      )
        .bind(id, auth.userData.userId, auth.userData.username, nowShamsi)
        .run();

      // ۲. به‌روزرسانی پرونده → مرحله ۶
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          current_stage = 6,
          current_status = 'pending',
          current_assignee_role = 'council_secretary',
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(nowShamsi, id)
        .run();

      // ۳. ثبت در گردش کار
      await logWorkflow(env, id, 5, "mayor_approved", auth.userData, {
        comment: comment || null,
        property_title: caseData.property_title,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_mayor_approved",
          "acquisition_cases",
          parseInt(id),
          { comment }
        )
      );

      return jsonOk({
        success: true,
        current_stage: 6,
        message: "امضای شهردار ثبت شد — پرونده به دبیرخانه شورا ارسال شد",
      });
    } catch (error) {
      console.error("acquisition mayor-approve error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // POST: ارسال به اعضای شورا (مرحله ۶ → ۷)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/send-to-council$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];

      // چک: پرونده توی مرحله ۶ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, property_title, agreed_price FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 6) {
        return jsonError(
          `این عملیات فقط در مرحله ۶ (دبیرخانه شورا) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      const nowShamsi = toShamsi(new Date());

      // به‌روزرسانی: مرحله ۷، مسئول = council_member
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          current_stage = 7,
          current_status = 'pending',
          current_assignee_role = 'council_member',
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(nowShamsi, id)
        .run();

      // ثبت در گردش کار
      await logWorkflow(env, id, 6, "sent_to_council", auth.userData, {
        property_title: caseData.property_title,
        agreed_price: caseData.agreed_price,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_sent_to_council",
          "acquisition_cases",
          parseInt(id),
          {}
        )
      );

      return jsonOk({
        success: true,
        current_stage: 7,
        message: "پرونده به اعضای شورا ارسال شد — در انتظار رأی‌گیری",
      });
    } catch (error) {
      console.error("acquisition send-to-council error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // GET: لیست اعضای شورا (برای رأی‌گیری)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/council-members$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const members = await env.DB.prepare(
        "SELECT id, full_name, position, position_order FROM council_members WHERE is_active = 1 ORDER BY position_order, id"
      ).all();

      // حد نصاب
      const total = members.results.length;
      const required = Math.floor(total / 2) + 1;

      // رأی‌های فعلی این پرونده
      const id = url.pathname.split("/")[3];
      const votes = await env.DB.prepare(
        "SELECT * FROM council_votes WHERE case_id = ?"
      )
        .bind(id)
        .all();

      const votesByMember = {};
      for (const v of votes.results) {
        votesByMember[v.council_member_id] = v;
      }

      const enriched = members.results.map(m => ({
        ...m,
        current_vote: votesByMember[m.id] || null,
      }));

      return jsonOk({
        members: enriched,
        total_members: total,
        required_votes: required,
      });
    } catch (error) {
      console.error("acquisition council-members error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // POST: ثبت رأی‌های شورا (مرحله ۷)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/council-vote$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { votes } = body; // آرایه: [{ council_member_id, vote, comment }]

      if (!Array.isArray(votes) || votes.length === 0) {
        return jsonError("لیست رأی‌ها خالی است", 400);
      }

      // چک: پرونده توی مرحله ۷ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 7) {
        return jsonError(
          `این عملیات فقط در مرحله ۷ (رأی‌گیری شورا) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      const nowShamsi = toShamsi(new Date());

      // ۱. حذف رأی‌های قبلی (اگه دوباره رأی‌گیری می‌شه)
      await env.DB.prepare("DELETE FROM council_votes WHERE case_id = ?")
        .bind(id)
        .run();

      // ۲. ثبت رأی‌های جدید
      let approveCount = 0;
      let rejectCount = 0;
      let abstainCount = 0;

      for (const v of votes) {
        if (!v.council_member_id || !v.vote) continue;

        // گرفتن نام عضو
        const member = await env.DB.prepare(
          "SELECT full_name FROM council_members WHERE id = ?"
        )
          .bind(v.council_member_id)
          .first();

        await env.DB.prepare(
          `INSERT INTO council_votes
           (case_id, council_member_id, member_name, vote, comment, voted_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
          .bind(
            id,
            v.council_member_id,
            member ? member.full_name : null,
            v.vote,
            v.comment || null,
            nowShamsi
          )
          .run();

        if (v.vote === "approve") approveCount++;
        else if (v.vote === "reject") rejectCount++;
        else if (v.vote === "abstain") abstainCount++;
      }

      // ۳. محاسبه حد نصاب
      const totalMembers = await env.DB.prepare(
        "SELECT COUNT(*) as count FROM council_members WHERE is_active = 1"
      ).first();

      const total = totalMembers?.count || 0;
      const required = Math.floor(total / 2) + 1;

      const approved = approveCount >= required;

      // ۴. به‌روزرسانی پرونده
      if (approved) {
        // تصویب → مرحله ۸ (هیئت تطبیق)
        await env.DB.prepare(
          `UPDATE acquisition_cases SET
            current_stage = 8,
            current_status = 'pending',
            current_assignee_role = 'governor',
            deadline_shamsi = ?,
            updated_at_shamsi = ?
           WHERE id = ?`
        )
          .bind(addDaysToShamsi(toShamsi(new Date()), 15), nowShamsi, id)
          .run();
      } else {
        // رد
        await env.DB.prepare(
          `UPDATE acquisition_cases SET
            current_status = 'rejected',
            updated_at_shamsi = ?
           WHERE id = ?`
        )
          .bind(nowShamsi, id)
          .run();
      }

      // ۵. ثبت در گردش کار
      await logWorkflow(env, id, 7, approved ? "council_approved" : "council_rejected", auth.userData, {
        approve_count: approveCount,
        reject_count: rejectCount,
        abstain_count: abstainCount,
        total_members: total,
        required_votes: required,
        result: approved ? "approved" : "rejected",
        property_title: caseData.property_title,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          approved ? "acquisition_council_approved" : "acquisition_council_rejected",
          "acquisition_cases",
          parseInt(id),
          { approve: approveCount, reject: rejectCount, abstain: abstainCount, required }
        )
      );

      return jsonOk({
        success: true,
        approved,
        approve_count: approveCount,
        reject_count: rejectCount,
        abstain_count: abstainCount,
        total_members: total,
        required_votes: required,
        current_stage: approved ? 8 : 7,
        message: approved
          ? `شورا تصویب کرد (${approveCount} از ${required} رأی موافق) — پرونده به هیئت تطبیق ارسال شد`
          : `شورا رد کرد (${approveCount} از ${required} رأی موافق)`,
      });
    } catch (error) {
      console.error("acquisition council-vote error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // POST: امضای فرماندار (مرحله ۸ → ۹)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/governor-approve$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { comment } = body || {};

      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 8) {
        return jsonError(
          `این عملیات فقط در مرحله ۸ (هیئت تطبیق) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      // چک: کاربر فرماندار یا admin؟
      if (!["admin", "governor"].includes(auth.userData.role)) {
        return jsonError("فقط فرماندار یا مدیر سیستم می‌تواند امضا کند", 403);
      }

      const nowShamsi = toShamsi(new Date());

      // ۱. ثبت امضا
      await env.DB.prepare(
        `INSERT INTO acquisition_signatures
         (case_id, stage, signer_type, signer_user_id, signer_name, is_approved, signed_at_shamsi)
         VALUES (?, 8, 'governor', ?, ?, 1, ?)`
      )
        .bind(id, auth.userData.userId, auth.userData.username, nowShamsi)
        .run();

      // ۲. به‌روزرسانی پرونده → مرحله ۹
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          current_stage = 9,
          current_status = 'approved',
          current_assignee_role = 'mayor',
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(nowShamsi, id)
        .run();

      // ۳. ثبت در گردش کار
      await logWorkflow(env, id, 8, "governor_approved", auth.userData, {
        comment: comment || null,
        property_title: caseData.property_title,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_governor_approved",
          "acquisition_cases",
          parseInt(id),
          { comment }
        )
      );

      return jsonOk({
        success: true,
        current_stage: 9,
        message: "امضای فرماندار ثبت شد — پرونده تصویب شد و به شهردار ارسال شد",
      });
    } catch (error) {
      console.error("acquisition governor-approve error:", error);
      return jsonError(error.message, 500);
    }
  }

    // ============================================
  // POST: ایراد هیئت تطبیق (مرحله ۸ → برگشت به دبیرخانه)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/governor-objection$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { reason } = body || {};

      if (!reason || !reason.trim()) {
        return jsonError("دلیل ایراد الزامی است", 400);
      }

      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 8) {
        return jsonError(
          `این عملیات فقط در مرحله ۸ (هیئت تطبیق) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      if (!["admin", "governor"].includes(auth.userData.role)) {
        return jsonError("فقط فرماندار یا مدیر سیستم می‌تواند ایراد بگیرد", 403);
      }

      const nowShamsi = toShamsi(new Date());

      // ۱. ثبت امضا (رد)
      await env.DB.prepare(
        `INSERT INTO acquisition_signatures
         (case_id, stage, signer_type, signer_user_id, signer_name, is_approved, signed_at_shamsi)
         VALUES (?, 8, 'governor', ?, ?, 0, ?)`
      )
        .bind(id, auth.userData.userId, auth.userData.username, nowShamsi)
        .run();

      // ۲. به‌روزرسانی پرونده → برگشت به دبیرخانه (مرحله ۶)
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          current_stage = 6,
          current_status = 'objection',
          current_assignee_role = 'council_secretary',
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(nowShamsi, id)
        .run();

      // ۳. ثبت در گردش کار
      await logWorkflow(env, id, 8, "governor_objection", auth.userData, {
        reason: reason,
        property_title: caseData.property_title,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_governor_objection",
          "acquisition_cases",
          parseInt(id),
          { reason }
        )
      );

      return jsonOk({
        success: true,
        current_stage: 6,
        message: "ایراد هیئت تطبیق ثبت شد — پرونده به دبیرخانه شورا برگشت",
      });
    } catch (error) {
      console.error("acquisition governor-objection error:", error);
      return jsonError(error.message, 500);
    }
  }


    // ============================================
  // POST: شروع اجرا (مرحله ۱۰)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/execution$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const {
        handover_date_shamsi,
        handover_minutes_no,
        notary_referral_date_shamsi,
        notary_name,
        notary_referral_no,
        registry_referral_date_shamsi,
        registry_referral_no,
        finance_referral_date_shamsi,
        finance_doc_no,
        finance_amount,
        notes,
      } = body;

      // چک: پرونده توی مرحله ۹ هست؟
      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, property_title, final_price FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 9) {
        return jsonError(
          `این عملیات فقط در مرحله ۹ (تصویب شد) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      if (!["approved", "auto_approved"].includes(caseData.current_status)) {
        return jsonError(
          `پرونده باید تصویب شده باشد. وضعیت فعلی: ${caseData.current_status}`,
          400
        );
      }

      const nowShamsi = toShamsi(new Date());

      // ۱. به‌روزرسانی پرونده → مرحله ۱۰ (در حال اجرا)
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          current_stage = 10,
          current_status = 'pending',
          current_assignee_role = 'property_officer',
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(nowShamsi, id)
        .run();

      // ۲. ثبت در گردش کار
      await logWorkflow(env, id, 9, "execution_started", auth.userData, {
        property_title: caseData.property_title,
        handover_date_shamsi: handover_date_shamsi || null,
        handover_minutes_no: handover_minutes_no || null,
        notary_referral_date_shamsi: notary_referral_date_shamsi || null,
        notary_name: notary_name || null,
        notary_referral_no: notary_referral_no || null,
        registry_referral_date_shamsi: registry_referral_date_shamsi || null,
        registry_referral_no: registry_referral_no || null,
        finance_referral_date_shamsi: finance_referral_date_shamsi || null,
        finance_doc_no: finance_doc_no || null,
        finance_amount: finance_amount || null,
        notes: notes || null,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_execution_started",
          "acquisition_cases",
          parseInt(id),
          { handover_date_shamsi, notary_name, registry_referral_no }
        )
      );

      return jsonOk({
        success: true,
        current_stage: 10,
        message: "اجرای مصوبه شروع شد — پرونده در حال اجرا",
      });
    } catch (error) {
      console.error("acquisition execution error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: تکمیل پرونده (مرحله ۱۰ → ۱۱)
  // ============================================
  if (
    url.pathname.match(/^\/api\/acquisition\/\d+\/complete$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { notes } = body || {};

      const caseData = await env.DB.prepare(
        "SELECT current_stage, current_status, property_title FROM acquisition_cases WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!caseData) return jsonError("پرونده یافت نشد", 404);

      if (caseData.current_stage !== 10) {
        return jsonError(
          `این عملیات فقط در مرحله ۱۰ (در حال اجرا) مجاز است. مرحله فعلی: ${caseData.current_stage}`,
          400
        );
      }

      const nowShamsi = toShamsi(new Date());

      // ۱. به‌روزرسانی پرونده → مرحله ۱۱ (تکمیل شد)
      await env.DB.prepare(
        `UPDATE acquisition_cases SET
          current_stage = 11,
          current_status = 'completed',
          current_assignee_role = 'property_officer',
          completed_at_shamsi = ?,
          updated_at_shamsi = ?
         WHERE id = ?`
      )
        .bind(nowShamsi, nowShamsi, id)
        .run();

      // ۲. ثبت در گردش کار
      await logWorkflow(env, id, 10, "completed", auth.userData, {
        property_title: caseData.property_title,
        completed_at_shamsi: nowShamsi,
        notes: notes || null,
      });

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "acquisition_completed",
          "acquisition_cases",
          parseInt(id),
          { notes }
        )
      );

      return jsonOk({
        success: true,
        current_stage: 11,
        message: "پرونده تکمیل شد ✅",
      });
    } catch (error) {
      console.error("acquisition complete error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}