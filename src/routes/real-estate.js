// ============================================
// Routes: Real Estate (ماژول املاک)
// ============================================

import { toShamsi } from "../date.js";
import { logAction } from "../middleware/logger.js";
import { checkPermission } from "../middleware/permission.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

// ============================================
// ثابت‌های نوع دارایی و نوع ساخت
// ============================================
const PROPERTY_TYPES = {
  land: "زمین",
  building: "ساختمان",
  hall: "سالن",
  highway: "بزرگراه",
  street: "خیابان",
  passage: "معبر",
  sidewalk: "پیاده‌رو",
  other: "سایر",
};

const STRUCTURE_TYPES = {
  concrete: "بتنی",
  steel: "فلزی",
  brick: "آجری",
  adobe: "خشتی",
  other: "سایر",
};

// ============================================
// Helper: ساخت payload برای INSERT/UPDATE
// ============================================
function buildPropertyPayload(body) {
  const {
    base_data_id,
    property_type,
    title,
    address,
    utm_x1, utm_y1,
    utm_x2, utm_y2,
    utm_x3, utm_y3,
    utm_x4, utm_y4,
    has_document,
    document_district,
    document_main_no,
    document_sub_no,
    previous_owner_name,
    previous_owner_phone,
    previous_usage_type,
    current_usage_type,
    total_area,
    land_area,
    building_area,
    structure_type,
    acquisition_date_shamsi,
    structure_age_at_acquisition,
    expert_price,
    agreed_price,
    price_difference,
    operation_date_shamsi,
    documents_archive,
    area_in_project,
    project_title,
    area_outside_project,
    notes,
    extra_data,
  } = body;

  // محاسبه خودکار تفاوت قیمت (اگه دستی نیومده)
  let finalDifference = price_difference;
  if (
    (finalDifference === undefined || finalDifference === null) &&
    expert_price != null &&
    agreed_price != null
  ) {
    finalDifference = parseFloat(agreed_price) - parseFloat(expert_price);
  }

  return {
    base_data_id: base_data_id || null,
    property_type,
    title,
    address: address || null,
    utm_x1: utm_x1 || null,
    utm_y1: utm_y1 || null,
    utm_x2: utm_x2 || null,
    utm_y2: utm_y2 || null,
    utm_x3: utm_x3 || null,
    utm_y3: utm_y3 || null,
    utm_x4: utm_x4 || null,
    utm_y4: utm_y4 || null,
    has_document: has_document ? 1 : 0,
    document_district: document_district || null,
    document_main_no: document_main_no || null,
    document_sub_no: document_sub_no || null,
    previous_owner_name: previous_owner_name || null,
    previous_owner_phone: previous_owner_phone || null,
    previous_usage_type: previous_usage_type || null,
    current_usage_type: current_usage_type || null,
    total_area: total_area != null ? parseFloat(total_area) : null,
    land_area: land_area != null ? parseFloat(land_area) : null,
    building_area: building_area != null ? parseFloat(building_area) : null,
    structure_type: structure_type || null,
    acquisition_date_shamsi: acquisition_date_shamsi || null,
    structure_age_at_acquisition:
      structure_age_at_acquisition != null
        ? parseInt(structure_age_at_acquisition)
        : null,
    expert_price: expert_price != null ? parseFloat(expert_price) : null,
    agreed_price: agreed_price != null ? parseFloat(agreed_price) : null,
    price_difference:
      finalDifference != null ? parseFloat(finalDifference) : null,
    operation_date_shamsi: operation_date_shamsi || null,
    documents_archive: documents_archive || null,
    area_in_project: area_in_project != null ? parseFloat(area_in_project) : null,
    project_title: project_title || null,
    area_outside_project:
      area_outside_project != null ? parseFloat(area_outside_project) : null,
    notes: notes || null,
    extra_data: extra_data ? JSON.stringify(extra_data) : null,
  };
}

// ============================================
// Handler اصلی
// ============================================
export async function handleRealEstate(request, env, ctx, url) {
  // ============================================
  // GET: لیست املاک (با فیلتر)
  // ============================================
  if (url.pathname === "/api/real-estate" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "real_estate.view"
      );
      if (!hasAccess) {
        return jsonError("دسترسی غیرمجاز", 403);
      }

      const propertyType = url.searchParams.get("property_type");
      const hasDocument = url.searchParams.get("has_document");
      const search = url.searchParams.get("q");
      const neighborhoodId = url.searchParams.get("neighborhood_id");

      let query = "SELECT * FROM properties WHERE 1=1";
      const params = [];

      if (propertyType) {
        query += " AND property_type = ?";
        params.push(propertyType);
      }
      if (hasDocument === "1" || hasDocument === "0") {
        query += " AND has_document = ?";
        params.push(parseInt(hasDocument));
      }
      if (search) {
        query += " AND (title LIKE ? OR address LIKE ? OR previous_owner_name LIKE ?)";
        const like = `%${search}%`;
        params.push(like, like, like);
      }

      query += " ORDER BY id DESC";

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      console.error("real-estate GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: یک ملک خاص
  // ============================================
  if (
    url.pathname.match(/^\/api\/real-estate\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "real_estate.view"
      );
      if (!hasAccess) {
        return jsonError("دسترسی غیرمجاز", 403);
      }

      const id = url.pathname.split("/").pop();

      const item = await env.DB.prepare(
        "SELECT * FROM properties WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!item) {
        return jsonError("ملک یافت نشد", 404);
      }

      return jsonOk(item);
    } catch (error) {
      console.error("real-estate GET one error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: افزودن ملک جدید
  // ============================================
  if (url.pathname === "/api/real-estate" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "real_estate.add"
      );
      if (!hasAccess) {
        return jsonError("دسترسی غیرمجاز", 403);
      }

      const body = await request.json();

      if (!body.property_type || !body.title) {
        return jsonError("نوع دارایی و عنوان الزامی است", 400);
      }

      if (!PROPERTY_TYPES[body.property_type]) {
        return jsonError("نوع دارایی نامعتبر", 400);
      }

      const p = buildPropertyPayload(body);
      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO properties (
          base_data_id, property_type, title, address,
          utm_x1, utm_y1, utm_x2, utm_y2, utm_x3, utm_y3, utm_x4, utm_y4,
          has_document, document_district, document_main_no, document_sub_no,
          previous_owner_name, previous_owner_phone, previous_usage_type, current_usage_type,
          total_area, land_area, building_area,
          structure_type, acquisition_date_shamsi, structure_age_at_acquisition,
          expert_price, agreed_price, price_difference,
          operation_date_shamsi, documents_archive,
          area_in_project, project_title, area_outside_project,
          notes, extra_data,
          created_at_shamsi, updated_at_shamsi, created_by
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        )`
      )
        .bind(
          p.base_data_id, p.property_type, p.title, p.address,
          p.utm_x1, p.utm_y1, p.utm_x2, p.utm_y2, p.utm_x3, p.utm_y3, p.utm_x4, p.utm_y4,
          p.has_document, p.document_district, p.document_main_no, p.document_sub_no,
          p.previous_owner_name, p.previous_owner_phone, p.previous_usage_type, p.current_usage_type,
          p.total_area, p.land_area, p.building_area,
          p.structure_type, p.acquisition_date_shamsi, p.structure_age_at_acquisition,
          p.expert_price, p.agreed_price, p.price_difference,
          p.operation_date_shamsi, p.documents_archive,
          p.area_in_project, p.project_title, p.area_outside_project,
          p.notes, p.extra_data,
          nowShamsi, nowShamsi, auth.userData.userId
        )
        .run();

      const newId = result.meta.last_row_id;

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "real_estate_created",
          "properties",
          newId,
          { title: p.title, property_type: p.property_type }
        )
      );

      return jsonOk({ success: true, id: newId }, 201);
    } catch (error) {
      console.error("real-estate POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // PUT: ویرایش ملک
  // ============================================
  if (
    url.pathname.match(/^\/api\/real-estate\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "real_estate.edit"
      );
      if (!hasAccess) {
        return jsonError("دسترسی غیرمجاز", 403);
      }

      const id = url.pathname.split("/").pop();
      const body = await request.json();

      if (!body.property_type || !body.title) {
        return jsonError("نوع دارایی و عنوان الزامی است", 400);
      }

      const p = buildPropertyPayload(body);
      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `UPDATE properties SET
          base_data_id = ?, property_type = ?, title = ?, address = ?,
          utm_x1 = ?, utm_y1 = ?, utm_x2 = ?, utm_y2 = ?,
          utm_x3 = ?, utm_y3 = ?, utm_x4 = ?, utm_y4 = ?,
          has_document = ?, document_district = ?, document_main_no = ?, document_sub_no = ?,
          previous_owner_name = ?, previous_owner_phone = ?,
          previous_usage_type = ?, current_usage_type = ?,
          total_area = ?, land_area = ?, building_area = ?,
          structure_type = ?, acquisition_date_shamsi = ?, structure_age_at_acquisition = ?,
          expert_price = ?, agreed_price = ?, price_difference = ?,
          operation_date_shamsi = ?, documents_archive = ?,
          area_in_project = ?, project_title = ?, area_outside_project = ?,
          notes = ?, extra_data = ?,
          updated_at_shamsi = ?, updated_by = ?
        WHERE id = ?`
      )
        .bind(
          p.base_data_id, p.property_type, p.title, p.address,
          p.utm_x1, p.utm_y1, p.utm_x2, p.utm_y2, p.utm_x3, p.utm_y3, p.utm_x4, p.utm_y4,
          p.has_document, p.document_district, p.document_main_no, p.document_sub_no,
          p.previous_owner_name, p.previous_owner_phone,
          p.previous_usage_type, p.current_usage_type,
          p.total_area, p.land_area, p.building_area,
          p.structure_type, p.acquisition_date_shamsi, p.structure_age_at_acquisition,
          p.expert_price, p.agreed_price, p.price_difference,
          p.operation_date_shamsi, p.documents_archive,
          p.area_in_project, p.project_title, p.area_outside_project,
          p.notes, p.extra_data,
          nowShamsi, auth.userData.userId,
          id
        )
        .run();

      if (result.meta.changes === 0) {
        return jsonError("ملک یافت نشد", 404);
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "real_estate_updated",
          "properties",
          parseInt(id),
          { title: p.title }
        )
      );

      return jsonOk({ success: true });
    } catch (error) {
      console.error("real-estate PUT error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // DELETE: حذف ملک
  // ============================================
  if (
    url.pathname.match(/^\/api\/real-estate\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "real_estate.delete"
      );
      if (!hasAccess) {
        return jsonError("دسترسی غیرمجاز", 403);
      }

      const id = url.pathname.split("/").pop();

      const result = await env.DB.prepare(
        "DELETE FROM properties WHERE id = ?"
      )
        .bind(id)
        .run();

      if (result.meta.changes === 0) {
        return jsonError("ملک یافت نشد", 404);
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "real_estate_deleted",
          "properties",
          parseInt(id),
          {}
        )
      );

      return jsonOk({ success: true });
    } catch (error) {
      console.error("real-estate DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: لیست ثابت‌ها (برای dropdown ها)
  // ============================================
  if (
    url.pathname === "/api/real-estate/constants" &&
    request.method === "GET"
  ) {
    return jsonOk({
      property_types: PROPERTY_TYPES,
      structure_types: STRUCTURE_TYPES,
    });
  }

  // ============================================
  // GET: خلاصه آماری
  // ============================================
  if (
    url.pathname === "/api/real-estate/summary" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const hasAccess = await checkPermission(
        env,
        auth.userData.userId,
        "real_estate.view"
      );
      if (!hasAccess) {
        return jsonError("دسترسی غیرمجاز", 403);
      }

      const total = await env.DB.prepare(
        "SELECT COUNT(*) as count, SUM(total_area) as total_area FROM properties"
      ).first();

      const byType = await env.DB.prepare(
        "SELECT property_type, COUNT(*) as count FROM properties GROUP BY property_type"
      ).all();

      const withDocument = await env.DB.prepare(
        "SELECT COUNT(*) as count FROM properties WHERE has_document = 1"
      ).first();

      return jsonOk({
        total_count: total.count || 0,
        total_area: total.total_area || 0,
        with_document: withDocument.count || 0,
        by_type: byType.results,
      });
    } catch (error) {
      console.error("real-estate summary error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}