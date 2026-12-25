// ============================================
// Base Data: Reorder + Reorder with codes
// ============================================

import { toShamsi } from "../../date.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataReorder(request, env, ctx, url) {
  // PUT: مرتب‌سازی ساده
  if (url.pathname === "/api/base-data/reorder" && request.method === "PUT") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { items } = body;

      if (!Array.isArray(items) || items.length === 0) {
        return jsonError("لیست ردیف‌ها الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());
      const stmts = [];

      for (const item of items) {
        if (!item.id || item.sort_order === undefined) continue;

        stmts.push(
          env.DB.prepare(
            `UPDATE base_data SET sort_order = ?, updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ? WHERE id = ?`
          ).bind(item.sort_order, nowShamsi, item.id)
        );
      }

      if (stmts.length === 0) {
        return jsonError("هیچ ردیف معتبری یافت نشد", 400);
      }

      const BATCH_SIZE = 50;
      for (let i = 0; i < stmts.length; i += BATCH_SIZE) {
        const chunk = stmts.slice(i, i + BATCH_SIZE);
        await env.DB.batch(chunk);
      }

      return jsonOk({ success: true, count: stmts.length });
    } catch (error) {
      console.error("Reorder error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: مرتب‌سازی + بازتولید خودکار کدها (goods)
  if (
    url.pathname === "/api/base-data/reorder-with-codes" &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { items, section, parent_id } = body;

      if (!Array.isArray(items) || items.length === 0) {
        return jsonError("داده نامعتبر", 400);
      }

      // ۱. ذخیره sort_order
      const sortStmts = items.map((item) =>
        env.DB.prepare(
          `UPDATE base_data SET sort_order = ? WHERE id = ?`
        ).bind(item.sort_order, item.id)
      );
      await env.DB.batch(sortStmts);

      // ۲. بازتولید کدها (فقط goods)
      let codesUpdated = 0;

      if (section === "goods") {
        let parentCode = "";
        let parentLevel = 0;

        if (parent_id) {
          const parent = await env.DB.prepare(
            `SELECT code, level FROM base_data WHERE id = ?`
          )
            .bind(parent_id)
            .first();

          if (!parent) {
            return jsonError("والد یافت نشد", 404);
          }

          parentCode = parent.code;
          parentLevel = parent.level;
        }

        const childDigitCount =
          parentLevel === 0 ? 1 : parentLevel === 1 ? 2 : 3;

        const sortedItems = [...items].sort(
          (a, b) => (a.sort_order || 0) - (b.sort_order || 0)
        );

        // مرحله ۱: کدهای موقت
        const tempStmts = sortedItems.map((item) =>
          env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
            `tmp_reorder_${item.id}_${Date.now()}`,
            item.id
          )
        );
        if (tempStmts.length > 0) {
          await env.DB.batch(tempStmts);
        }

        // مرحله ۲: کدهای نهایی
        const codeStmts = [];
        for (let i = 0; i < sortedItems.length; i++) {
          const item = sortedItems[i];
          const newNum = i + 1;
          const newCode =
            parentCode + newNum.toString().padStart(childDigitCount, "0");

          codeStmts.push(
            env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
              newCode,
              item.id
            )
          );
          codesUpdated++;
        }
        if (codeStmts.length > 0) {
          await env.DB.batch(codeStmts);
        }

        // آپدیت economic_links
        if (sortedItems.length > 0) {
          const ids = sortedItems.map((i) => i.id);
          const placeholders = ids.map(() => "?").join(",");

          await env.DB.prepare(
            `UPDATE economic_links 
             SET target_code = (
               SELECT code FROM base_data WHERE id = economic_links.target_id
             )
             WHERE link_type = 'goods' 
               AND target_id IN (${placeholders})`
          )
            .bind(...ids)
            .run();
        }

        // بازتولید زیرمجموعه‌ها
        const regenerateDescendants = async (
          parentId,
          parentCode,
          parentLevel
        ) => {
          const children = await env.DB.prepare(
            `SELECT id, code FROM base_data 
             WHERE parent_id = ? AND section = 'goods' AND is_active = 1
             ORDER BY sort_order ASC, id ASC`
          )
            .bind(parentId)
            .all();

          if (!children.results || children.results.length === 0) return 0;

          const childDigitCount =
            parentLevel === 1 ? 2 : parentLevel === 2 ? 3 : 3;

          const tempStmts = children.results.map((child) =>
            env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
              `tmp_reorder_${child.id}_${Date.now()}`,
              child.id
            )
          );
          if (tempStmts.length > 0) {
            await env.DB.batch(tempStmts);
          }

          const stmts = [];
          let count = 0;

          for (let i = 0; i < children.results.length; i++) {
            const child = children.results[i];
            const newNum = i + 1;
            const newCode =
              parentCode + newNum.toString().padStart(childDigitCount, "0");

            stmts.push(
              env.DB.prepare(
                `UPDATE base_data SET code = ? WHERE id = ?`
              ).bind(newCode, child.id)
            );
            count++;

            const subCount = await regenerateDescendants(
              child.id,
              newCode,
              parentLevel + 1
            );
            count += subCount;
          }

          if (stmts.length > 0) {
            await env.DB.batch(stmts);
          }

          return count;
        };

        for (let i = 0; i < sortedItems.length; i++) {
          const item = sortedItems[i];
          const newNum = i + 1;
          const newCode =
            parentCode + newNum.toString().padStart(childDigitCount, "0");

          const itemLevel = parentLevel + 1;
          const subCount = await regenerateDescendants(
            item.id,
            newCode,
            itemLevel
          );
          codesUpdated += subCount;
        }

        // آپدیت economic_links برای همه goods
        await env.DB.prepare(
          `UPDATE economic_links 
           SET target_code = (
             SELECT code FROM base_data WHERE id = economic_links.target_id
           )
           WHERE link_type = 'goods'`
        ).run();
      }

      return jsonOk({
        success: true,
        codes_updated: codesUpdated,
        message: `ترتیب ذخیره شد${
          codesUpdated > 0
            ? ` و ${codesUpdated} کد بازتولید شد`
            : ""
        }`,
      });
    } catch (error) {
      console.error("reorder-with-codes error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}