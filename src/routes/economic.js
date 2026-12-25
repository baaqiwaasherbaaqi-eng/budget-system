// ============================================
// Routes: Economic (طبقه‌بندی + ارتباطات + نرخ‌ها)
// ============================================

import { toShamsi } from "../date.js";
import { logAction } from "../middleware/logger.js";
import {
  getLinkTargetInfo,
  getPersonDescendantsLevel4,
} from "../services/effective-links.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleEconomic(request, env, ctx, url) {
  // ============================================
  // Economic Classifications
  // ============================================

  // GET: لیست طبقه‌بندی‌ها
  if (
    url.pathname === "/api/economic-classifications" &&
    request.method === "GET"
  ) {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");
    const type = url.searchParams.get("type");

    let query =
      "SELECT * FROM base_data WHERE section = 'economic' AND is_active = 1";
    const params = [];

    if (fiscalYearId) {
      query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
      params.push(fiscalYearId);
    }

    if (type) {
      query += " AND type = ?";
      params.push(type);
    }

    query += " ORDER BY code";

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // POST: ساخت طبقه‌بندی جدید
  if (
    url.pathname === "/api/economic-classifications" &&
    request.method === "POST"
  ) {
    const {
      fiscal_year_id,
      type,
      category,
      main_code,
      chapter_code,
      sub_code,
      title,
      parent_id,
    } = await request.json();

    if (
      !fiscal_year_id ||
      !type ||
      !category ||
      !main_code ||
      !chapter_code ||
      !sub_code ||
      !title
    ) {
      return jsonError("همه فیلدها الزامی است", 400);
    }

    try {
      const result = await env.DB.prepare(
        `INSERT INTO economic_classifications 
        (fiscal_year_id, type, category, main_code, chapter_code, sub_code, title, parent_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          fiscal_year_id,
          type,
          category,
          main_code,
          chapter_code,
          sub_code,
          title,
          parent_id || null
        )
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      return jsonError("خطا در ثبت", 400);
    }
  }

  // DELETE: حذف طبقه‌بندی
  if (
    url.pathname.startsWith("/api/economic-classifications/") &&
    request.method === "DELETE"
  ) {
    const id = url.pathname.split("/").pop();

    await env.DB.prepare(
      "DELETE FROM economic_classifications WHERE id = ?"
    )
      .bind(id)
      .run();

    return jsonOk({ success: true });
  }

  // ============================================
  // Economic Links
  // ============================================

  // GET: لیست ارتباطات
  if (url.pathname === "/api/economic-links" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const economicId = url.searchParams.get("economic_id");
      const linkType = url.searchParams.get("link_type");

      let query = "SELECT * FROM economic_links WHERE is_active = 1";
      const params = [];

      if (economicId) {
        query += " AND economic_id = ?";
        params.push(parseInt(economicId));
      }
      if (linkType) {
        query += " AND link_type = ?";
        params.push(linkType);
      }

      query += " ORDER BY link_type, sort_order, id";

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      console.error("economic-links GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن ارتباط (bulk)
  if (url.pathname === "/api/economic-links" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { economic_id, link_type } = body;

      if (!economic_id || !link_type) {
        return jsonError("economic_id و link_type الزامی است", 400);
      }

      const validTypes = ["goods", "organization", "decree_type", "person"];
      if (!validTypes.includes(link_type)) {
        return jsonError("نوع ارتباط نامعتبر", 400);
      }

      let items = [];
      if (Array.isArray(body.items) && body.items.length > 0) {
        items = body.items;
      } else if (
        Array.isArray(body.target_ids) &&
        body.target_ids.length > 0
      ) {
        items = body.target_ids.map((id) => ({
          target_id: id,
          inherit: 0,
          is_excluded: 0,
        }));
      } else {
        return jsonError("اطلاعات ناقص است", 400);
      }

      const nowShamsi = toShamsi(new Date());
      let inserted = 0,
        updated = 0;

      for (const item of items) {
        try {
          const targetId = parseInt(item.target_id);
          if (!targetId) continue;

          const inherit = link_type === "person" && item.inherit ? 1 : 0;
          const isExcluded =
            link_type === "person" && item.is_excluded ? 1 : 0;

          const info = await getLinkTargetInfo(env, link_type, targetId);

          const existing = await env.DB.prepare(
            "SELECT id FROM economic_links WHERE economic_id = ? AND link_type = ? AND target_id = ?"
          )
            .bind(economic_id, link_type, targetId)
            .first();

          if (existing) {
            await env.DB.prepare(
              `UPDATE economic_links
               SET inherit = ?, is_excluded = ?, is_active = 1,
                   target_code = ?, target_title = ?
               WHERE id = ?`
            )
              .bind(
                inherit,
                isExcluded,
                info?.code || null,
                info?.title || null,
                existing.id
              )
              .run();
            updated++;
          } else {
            await env.DB.prepare(
              `INSERT INTO economic_links
               (economic_id, link_type, target_id, target_code, target_title,
                inherit, is_excluded, created_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
              .bind(
                economic_id,
                link_type,
                targetId,
                info?.code || null,
                info?.title || null,
                inherit,
                isExcluded,
                nowShamsi
              )
              .run();
            inserted++;
          }
        } catch (e) {
          console.error("Insert link error:", e);
        }
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "economic_links_added",
          "economic_links",
          economic_id,
          { link_type, inserted, updated }
        )
      );

      return jsonOk({ success: true, inserted, updated });
    } catch (error) {
      console.error("economic-links POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف یک ارتباط
  if (
    url.pathname.match(/^\/api\/economic-links\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const linkId = parseInt(url.pathname.split("/").pop());
      await env.DB.prepare("DELETE FROM economic_links WHERE id = ?")
        .bind(linkId)
        .run();
      return jsonOk({ success: true });
    } catch (error) {
      console.error("economic-links DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: خلاصه ارتباطات
  if (
    url.pathname === "/api/economic-links/summary" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const rows = await env.DB.prepare(
        `SELECT economic_id, link_type, COUNT(*) as count
         FROM economic_links
         WHERE is_active = 1 AND is_excluded = 0
         GROUP BY economic_id, link_type`
      ).all();

      const summary = {};
      for (const row of rows.results) {
        if (!summary[row.economic_id]) summary[row.economic_id] = {};
        summary[row.economic_id][row.link_type] = row.count;
      }

      return jsonOk(summary);
    } catch (error) {
      console.error("economic-links summary error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: لیست موثر شخص‌ها
  if (
    url.pathname.match(/^\/api\/economic-links\/effective\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const economicId = parseInt(url.pathname.split("/").pop());

      const directRows = await env.DB.prepare(
        `SELECT * FROM economic_links
         WHERE economic_id = ? AND link_type = 'person' AND is_active = 1`
      )
        .bind(economicId)
        .all();

      const finalSet = new Map();

      for (const row of directRows.results) {
        if (row.is_excluded === 1) {
          finalSet.delete(row.target_id);
          finalSet.set(row.target_id, { ...row, _excluded: true });
          continue;
        }

        if (row.inherit === 1) {
          const descendants = await getPersonDescendantsLevel4(
            env,
            row.target_id
          );
          for (const did of descendants) {
            if (!finalSet.has(did) || finalSet.get(did)._excluded) {
              finalSet.set(did, { ...row, target_id: did, _inherited: true });
            }
          }
        } else {
          if (!finalSet.has(row.target_id)) {
            finalSet.set(row.target_id, { ...row, _direct: true });
          }
        }
      }

      const effective = [];
      for (const [pid, item] of finalSet) {
        if (!item._excluded) {
          const p = await env.DB.prepare(
            "SELECT id, code, full_name, level FROM persons WHERE id = ?"
          )
            .bind(pid)
            .first();
          if (p) {
            effective.push({
              person_id: p.id,
              person_code: p.code,
              person_name: p.full_name,
              person_level: p.level,
              source_link_id: item.id,
              inherited: !!item._inherited,
              direct: !!item._direct,
            });
          }
        }
      }

      return jsonOk(effective);
    } catch (error) {
      console.error("economic-links effective error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // Economic Rates (نرخ‌های کلان)
  // ============================================

  // GET: لیست نرخ‌ها
  if (url.pathname === "/api/economic-rates" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const fiscalYearId = url.searchParams.get("fiscal_year_id");

      let query = "SELECT * FROM economic_rates WHERE is_active = 1";
      const params = [];

      if (fiscalYearId && fiscalYearId !== "null" && fiscalYearId !== "") {
        query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
        params.push(parseInt(fiscalYearId));
      } else {
        query += " AND fiscal_year_id IS NULL";
      }

      query += " ORDER BY sort_order, id";

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      console.error("economic-rates GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: ذخیره نرخ‌ها (bulk)
  if (url.pathname === "/api/economic-rates" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { fiscal_year_id, rates } = body;

      if (!Array.isArray(rates) || rates.length === 0) {
        return jsonError("لیست نرخ‌ها خالی است", 400);
      }

      const nowShamsi = toShamsi(new Date());
      const fyId =
        fiscal_year_id !== null &&
        fiscal_year_id !== undefined &&
        fiscal_year_id !== ""
          ? parseInt(fiscal_year_id)
          : null;

      // BUG FIX: محافظت — اگه fyId === null، همه نرخ‌های سراسری پاک می‌شن
      // این باید فقط با تأیید صریح انجام بشه
      if (fyId === null) {
        // فقط نرخ‌هایی که rate_key اون‌ها توی درخواست هست رو پاک کن
        const keysToDelete = rates
          .map((r) => r.rate_key)
          .filter((k) => k);
        if (keysToDelete.length > 0) {
          for (const key of keysToDelete) {
            await env.DB.prepare(
              "DELETE FROM economic_rates WHERE fiscal_year_id IS NULL AND rate_key = ?"
            )
              .bind(key)
              .run();
          }
        }
      } else {
        await env.DB.prepare(
          "DELETE FROM economic_rates WHERE fiscal_year_id = ?"
        )
          .bind(fyId)
          .run();
      }

      let inserted = 0;
      for (const r of rates) {
        if (!r.rate_key) continue;
        if (
          r.rate_value === undefined ||
          r.rate_value === null ||
          r.rate_value === ""
        )
          continue;

        await env.DB.prepare(
          `INSERT INTO economic_rates
           (fiscal_year_id, rate_key, rate_value, rate_type, unit, title, description, sort_order, is_active, created_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
          .bind(
            fyId,
            r.rate_key,
            parseFloat(r.rate_value) || 0,
            r.rate_type || "percent",
            r.unit || "٪",
            r.title || r.rate_key,
            r.description || null,
            r.sort_order || 0,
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
          "economic_rates_updated",
          "economic_rates",
          null,
          { fiscal_year_id: fyId, count: inserted }
        )
      );

      return jsonOk({ success: true, count: inserted });
    } catch (error) {
      console.error("economic-rates POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}