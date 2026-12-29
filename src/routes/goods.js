// ============================================
// Routes: Goods (کالا و خدمات)
// ============================================

import { toShamsi } from "../date.js";
import { logAction } from "../middleware/logger.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleGoods(request, env, ctx, url) {
  // ============================================
  // GET: جزئیات یک کالا + اشخاص مربوط
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/details$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);

      const details = await env.DB.prepare(
        "SELECT * FROM goods_details WHERE base_data_id = ?"
      )
        .bind(goodsId)
        .first();

      // ✅ خواندن is_property و property_type از base_data
      const baseData = await env.DB.prepare(
        "SELECT is_property, property_type FROM base_data WHERE id = ?"
      )
        .bind(goodsId)
        .first();

      // ✅ جدید: گرفتن property_id از properties
      const propData = await env.DB.prepare(
        "SELECT id FROM properties WHERE base_data_id = ?"
      )
        .bind(goodsId)
        .first();

      const persons = await env.DB.prepare(
        `SELECT gp.*, 
                p.full_name as person_full_name,
                p.national_id as person_national_id,
                p.code as person_code
         FROM goods_persons gp
         LEFT JOIN persons p ON gp.person_id = p.id
         WHERE gp.base_data_id = ?
         ORDER BY gp.id`
      )
        .bind(goodsId)
        .all();

      // برای هر شخص، وظایف انتخاب‌شده
      for (const gp of persons.results) {
        const tasks = await env.DB.prepare(
          `SELECT gpt.id as link_id, gpt.task_id, et.task_title, et.task_type
           FROM goods_person_tasks gpt
           LEFT JOIN employee_tasks et ON gpt.task_id = et.id
           WHERE gpt.goods_person_id = ? AND gpt.is_active = 1
           ORDER BY et.task_title`
        )
          .bind(gp.id)
          .all();
        gp.selected_tasks = tasks.results || [];
      }

      const tires = await env.DB.prepare(
        "SELECT * FROM goods_tires WHERE base_data_id = ? ORDER BY is_active DESC, tire_number, sort_order"
      )
        .bind(goodsId)
        .all();

      const batteries = await env.DB.prepare(
        "SELECT * FROM goods_batteries WHERE base_data_id = ? ORDER BY is_active DESC, battery_number, sort_order"
      )
        .bind(goodsId)
        .all();

      // پارس JSONها
      let customFields = [],
        vehicleCustomFields = [];
      let serviceVehicle = null,
        serviceOilFilter = null,
        serviceAirFilter = null;
      let serviceAcFilter = null,
        serviceAntifreeze = null,
        serviceTimingBelt = null;
      let fuelStandard = null;

      if (details) {
        const parseSafe = (str) => {
          if (!str) return null;
          try {
            return JSON.parse(str);
          } catch {
            return null;
          }
        };
        customFields = parseSafe(details.custom_fields) || [];
        vehicleCustomFields = parseSafe(details.vehicle_custom_fields) || [];
        serviceVehicle = parseSafe(details.service_vehicle_standard);
        serviceOilFilter = parseSafe(details.service_oil_filter_standard);
        serviceAirFilter = parseSafe(details.service_air_filter_standard);
        serviceAcFilter = parseSafe(details.service_ac_filter_standard);
        serviceAntifreeze = parseSafe(details.service_antifreeze_standard);
        serviceTimingBelt = parseSafe(details.service_timing_belt_standard);
        fuelStandard = parseSafe(details.fuel_standard);
      }

      return jsonOk({
        details: details
          ? {
              ...details,
              custom_fields_parsed: customFields,
              vehicle_custom_fields_parsed: vehicleCustomFields,
              service_vehicle_parsed: serviceVehicle,
              service_oil_filter_parsed: serviceOilFilter,
              service_air_filter_parsed: serviceAirFilter,
              service_ac_filter_parsed: serviceAcFilter,
              service_antifreeze_parsed: serviceAntifreeze,
              service_timing_belt_parsed: serviceTimingBelt,
              fuel_standard_parsed: fuelStandard,
            }
          : null,
        persons: persons.results || [],
        tires: tires.results || [],
        batteries: batteries.results || [],
        is_property: baseData?.is_property || 0,
        property_type: baseData?.property_type || null,
        property_id: propData?.id || null,   // ✅ جدید
      });
    } catch (error) {
      console.error("goods details GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: ذخیره جزئیات کالا (upsert)
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/details$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);
      const body = await request.json();

      const goods = await env.DB.prepare(
        "SELECT id FROM base_data WHERE id = ? AND section = 'goods'"
      )
        .bind(goodsId)
        .first();
      if (!goods) {
        return jsonError("کالا یافت نشد", 404);
      }

      const {
        asset_number,
        purchase_date_shamsi,
        operation_date_shamsi,
        storage_location,
        purchase_price,
        custom_fields,
        is_vehicle,
        tire_count,
        tire_basis,
        battery_count,
        battery_last_replace_shamsi,
        service_vehicle_standard,
        service_oil_filter_standard,
        service_air_filter_standard,
        service_ac_filter_standard,
        service_antifreeze_standard,
        service_timing_belt_standard,
        fuel_standard,
        vehicle_custom_fields,
        current_km,
        notes,
        is_property,
        property_type,
      } = body;

      const nowShamsi = toShamsi(new Date());

      // ذخیره is_property و property_type در base_data
      if (is_property !== undefined || property_type !== undefined) {
        await env.DB.prepare(
          "UPDATE base_data SET is_property = ?, property_type = ? WHERE id = ?"
        )
          .bind(is_property ? 1 : 0, property_type || null, goodsId)
          .run();
      }

      // ✅ جدید: برای برگرداندن property_id
      let createdPropertyId = null;

      // خودکار ساخت/آپدیت پرونده ملک
      if (is_property) {
        const goodsInfo = await env.DB.prepare(
          "SELECT title, code FROM base_data WHERE id = ?"
        )
          .bind(goodsId)
          .first();

        const existingProp = await env.DB.prepare(
          "SELECT id FROM properties WHERE base_data_id = ?"
        )
          .bind(goodsId)
          .first();

        if (!existingProp && goodsInfo) {
          const insertResult = await env.DB.prepare(
            `INSERT INTO properties 
             (base_data_id, property_type, title, created_at_shamsi, updated_at_shamsi, created_by)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
            .bind(
              goodsId,
              property_type || "other",
              goodsInfo.title || "ملک بدون عنوان",
              nowShamsi,
              nowShamsi,
              auth.userData.userId
            )
            .run();

          createdPropertyId = insertResult.meta.last_row_id;
        } else if (existingProp && property_type) {
          await env.DB.prepare(
            "UPDATE properties SET property_type = ? WHERE id = ?"
          )
            .bind(property_type, existingProp.id)
            .run();

          createdPropertyId = existingProp.id;
        }
      }

      const jsonify = (val) => {
        if (val === null || val === undefined) return null;
        if (typeof val === "string") return val || null;
        return JSON.stringify(val);
      };

      const existing = await env.DB.prepare(
        "SELECT id FROM goods_details WHERE base_data_id = ?"
      )
        .bind(goodsId)
        .first();

      if (existing) {
        await env.DB.prepare(
          `UPDATE goods_details SET
            asset_number = ?, purchase_date_shamsi = ?, operation_date_shamsi = ?,
            storage_location = ?, purchase_price = ?, custom_fields = ?,
            is_vehicle = ?, tire_count = ?, tire_basis = ?,
            battery_count = ?, battery_last_replace_shamsi = ?,
            service_vehicle_standard = ?, service_oil_filter_standard = ?,
            service_air_filter_standard = ?, service_ac_filter_standard = ?,
            service_antifreeze_standard = ?, service_timing_belt_standard = ?,
            fuel_standard = ?, vehicle_custom_fields = ?,
            current_km = ?, current_km_updated_at_shamsi = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ?
           WHERE base_data_id = ?`
        )
          .bind(
            asset_number || null,
            purchase_date_shamsi || null,
            operation_date_shamsi || null,
            storage_location || null,
            purchase_price || null,
            jsonify(custom_fields),
            is_vehicle ? 1 : 0,
            tire_count || null,
            tire_basis || null,
            battery_count || null,
            battery_last_replace_shamsi || null,
            jsonify(service_vehicle_standard),
            jsonify(service_oil_filter_standard),
            jsonify(service_air_filter_standard),
            jsonify(service_ac_filter_standard),
            jsonify(service_antifreeze_standard),
            jsonify(service_timing_belt_standard),
            jsonify(fuel_standard),
            jsonify(vehicle_custom_fields),
            current_km || null,
            current_km ? nowShamsi : null,
            notes || null,
            nowShamsi,
            goodsId
          )
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO goods_details
            (base_data_id, asset_number, purchase_date_shamsi, operation_date_shamsi,
             storage_location, purchase_price, custom_fields,
             is_vehicle, tire_count, tire_basis,
             battery_count, battery_last_replace_shamsi,
             service_vehicle_standard, service_oil_filter_standard,
             service_air_filter_standard, service_ac_filter_standard,
             service_antifreeze_standard, service_timing_belt_standard,
             fuel_standard, vehicle_custom_fields,
             current_km, current_km_updated_at_shamsi, notes,
             created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            goodsId,
            asset_number || null,
            purchase_date_shamsi || null,
            operation_date_shamsi || null,
            storage_location || null,
            purchase_price || null,
            jsonify(custom_fields),
            is_vehicle ? 1 : 0,
            tire_count || null,
            tire_basis || null,
            battery_count || null,
            battery_last_replace_shamsi || null,
            jsonify(service_vehicle_standard),
            jsonify(service_oil_filter_standard),
            jsonify(service_air_filter_standard),
            jsonify(service_ac_filter_standard),
            jsonify(service_antifreeze_standard),
            jsonify(service_timing_belt_standard),
            jsonify(fuel_standard),
            jsonify(vehicle_custom_fields),
            current_km || null,
            current_km ? nowShamsi : null,
            notes || null,
            nowShamsi,
            nowShamsi
          )
          .run();
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "goods_details_saved",
          "goods",
          goodsId,
          { asset_number, is_property }
        )
      );
      return jsonOk({
        success: true,
        property_id: createdPropertyId,
      });
    } catch (error) {
      console.error("goods details POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: تنظیم is_property برای کالا (اختیاری)
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/property-flag$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);
      const { is_property, property_type } = await request.json();

      await env.DB.prepare(
        "UPDATE base_data SET is_property = ?, property_type = ? WHERE id = ?"
      )
        .bind(is_property ? 1 : 0, property_type || null, goodsId)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("goods property-flag POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: افزودن شخص به کالا
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/persons$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);
      const { person_id, relation_type, notes } = await request.json();

      if (!person_id) {
        return jsonError("شخص الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());
      const result = await env.DB.prepare(
        `INSERT INTO goods_persons
            (base_data_id, person_id, relation_type, notes, created_at_shamsi)
         VALUES (?, ?, ?, ?, ?)`
      )
        .bind(
          goodsId,
          person_id,
          relation_type || "owner",
          notes || null,
          nowShamsi
        )
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      console.error("goods persons POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: لیست لاستیک‌های یک کالا
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/tires$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);
      const items = await env.DB.prepare(
        "SELECT * FROM goods_tires WHERE base_data_id = ? ORDER BY is_active DESC, tire_number, sort_order"
      )
        .bind(goodsId)
        .all();
      return jsonOk(items.results);
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: ذخیره bulk لاستیک‌ها
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/tires$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);
      const { tires } = await request.json();
      const nowShamsi = toShamsi(new Date());

      const goods = await env.DB.prepare(
        "SELECT id FROM base_data WHERE id = ? AND section = 'goods'"
      )
        .bind(goodsId)
        .first();
      if (!goods) return jsonError("کالا یافت نشد", 404);

      await env.DB.prepare("DELETE FROM goods_tires WHERE base_data_id = ?")
        .bind(goodsId)
        .run();

      let inserted = 0;
      for (const t of tires || []) {
        if (!t.tire_number && !t.position && !t.install_date_shamsi) continue;

        await env.DB.prepare(
          `INSERT INTO goods_tires
           (base_data_id, tire_number, position, brand, size,
            install_date_shamsi, install_km, expected_life_km, expected_life_months,
            tolerance_km, tolerance_months,
            removed_date_shamsi, removed_km, removal_reason,
            is_active, notes, sort_order, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            goodsId,
            t.tire_number || inserted + 1,
            t.position || null,
            t.brand || null,
            t.size || null,
            t.install_date_shamsi || null,
            t.install_km != null ? parseInt(t.install_km) : null,
            t.expected_life_km != null ? parseInt(t.expected_life_km) : null,
            t.expected_life_months != null
              ? parseInt(t.expected_life_months)
              : null,
            t.tolerance_km != null ? parseInt(t.tolerance_km) : null,
            t.tolerance_months != null ? parseInt(t.tolerance_months) : null,
            t.removed_date_shamsi || null,
            t.removed_km != null ? parseInt(t.removed_km) : null,
            t.removal_reason || null,
            t.is_active === 0 ? 0 : 1,
            t.notes || null,
            t.sort_order != null ? t.sort_order : inserted,
            nowShamsi,
            nowShamsi
          )
          .run();
        inserted++;
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "goods_tires_saved",
          "goods",
          goodsId,
          { count: inserted }
        )
      );
      return jsonOk({ success: true, count: inserted });
    } catch (error) {
      console.error("goods tires POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: لیست باتری‌های یک کالا
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/batteries$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);
      const items = await env.DB.prepare(
        "SELECT * FROM goods_batteries WHERE base_data_id = ? ORDER BY is_active DESC, battery_number, sort_order"
      )
        .bind(goodsId)
        .all();
      return jsonOk(items.results);
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: ذخیره bulk باتری‌ها
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/\d+\/batteries$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const goodsId = parseInt(url.pathname.split("/")[3]);
      const { batteries } = await request.json();
      const nowShamsi = toShamsi(new Date());

      const goods = await env.DB.prepare(
        "SELECT id FROM base_data WHERE id = ? AND section = 'goods'"
      )
        .bind(goodsId)
        .first();
      if (!goods) return jsonError("کالا یافت نشد", 404);

      await env.DB.prepare(
        "DELETE FROM goods_batteries WHERE base_data_id = ?"
      )
        .bind(goodsId)
        .run();

      let inserted = 0;
      for (const b of batteries || []) {
        if (!b.battery_number && !b.brand && !b.install_date_shamsi) continue;

        await env.DB.prepare(
          `INSERT INTO goods_batteries
           (base_data_id, battery_number, brand, model, capacity_amp,
            install_date_shamsi, install_km,
            expected_life_months, expected_life_km,
            tolerance_months, tolerance_km,
            warranty_until_shamsi,
            removed_date_shamsi, removed_km, removal_reason,
            is_active, notes, sort_order, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            goodsId,
            b.battery_number || inserted + 1,
            b.brand || null,
            b.model || null,
            b.capacity_amp != null ? parseFloat(b.capacity_amp) : null,
            b.install_date_shamsi || null,
            b.install_km != null ? parseInt(b.install_km) : null,
            b.expected_life_months != null
              ? parseInt(b.expected_life_months)
              : null,
            b.expected_life_km != null ? parseInt(b.expected_life_km) : null,
            b.tolerance_months != null ? parseInt(b.tolerance_months) : null,
            b.tolerance_km != null ? parseInt(b.tolerance_km) : null,
            b.warranty_until_shamsi || null,
            b.removed_date_shamsi || null,
            b.removed_km != null ? parseInt(b.removed_km) : null,
            b.removal_reason || null,
            b.is_active === 0 ? 0 : 1,
            b.notes || null,
            b.sort_order != null ? b.sort_order : inserted,
            nowShamsi,
            nowShamsi
          )
          .run();
        inserted++;
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "goods_batteries_saved",
          "goods",
          goodsId,
          { count: inserted }
        )
      );
      return jsonOk({ success: true, count: inserted });
    } catch (error) {
      console.error("goods batteries POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: لیست وظایف یک شخص در یک کالا
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/persons\/\d+\/tasks$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const gpId = parseInt(url.pathname.split("/")[4]);

      const gp = await env.DB.prepare(
        "SELECT person_id FROM goods_persons WHERE id = ?"
      )
        .bind(gpId)
        .first();

      if (!gp) {
        return jsonError("شخص یافت نشد", 404);
      }

      const allTasks = await env.DB.prepare(
        `SELECT id, task_type, task_title, percentage
         FROM employee_tasks
         WHERE person_id = ? AND (is_active IS NULL OR is_active = 1)
         ORDER BY task_title`
      )
        .bind(gp.person_id)
        .all();

      const selected = await env.DB.prepare(
        `SELECT task_id FROM goods_person_tasks
         WHERE goods_person_id = ? AND is_active = 1`
      )
        .bind(gpId)
        .all();
      const selectedIds = new Set(
        (selected.results || []).map((r) => r.task_id)
      );

      const tasks = (allTasks.results || []).map((t) => ({
        ...t,
        is_selected: selectedIds.has(t.id),
      }));

      return jsonOk({
        person_id: gp.person_id,
        tasks: tasks,
      });
    } catch (error) {
      console.error("goods person tasks GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: ذخیره وظایف انتخاب‌شده
  // ============================================
  if (
    url.pathname.match(/^\/api\/goods\/persons\/\d+\/tasks$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const gpId = parseInt(url.pathname.split("/")[4]);
      const { task_ids } = await request.json();

      if (!Array.isArray(task_ids)) {
        return jsonError("task_ids باید آرایه باشد", 400);
      }

      const gp = await env.DB.prepare(
        "SELECT id FROM goods_persons WHERE id = ?"
      )
        .bind(gpId)
        .first();
      if (!gp) {
        return jsonError("شخص یافت نشد", 404);
      }

      await env.DB.prepare(
        "DELETE FROM goods_person_tasks WHERE goods_person_id = ?"
      )
        .bind(gpId)
        .run();

      const nowShamsi = toShamsi(new Date());
      let inserted = 0;
      for (const taskId of task_ids) {
        try {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO goods_person_tasks
                (goods_person_id, task_id, is_active, created_at_shamsi)
             VALUES (?, ?, 1, ?)`
          )
            .bind(gpId, taskId, nowShamsi)
            .run();
          inserted++;
        } catch (e) {
          console.error("insert task error:", e);
        }
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "goods_person_tasks_saved",
          "goods_persons",
          gpId,
          { task_count: inserted }
        )
      );

      return jsonOk({ success: true, inserted });
    } catch (error) {
      console.error("goods person tasks POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}