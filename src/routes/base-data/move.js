// ============================================
// Base Data: Move (انتقال کالا به شاخه دیگر)
// ============================================

import { logAction } from "../../middleware/logger.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataMove(request, env, ctx, url) {
  if (url.pathname === "/api/base-data/move" && request.method === "PUT") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { node_id, new_parent_id } = body;

      if (!node_id) {
        return jsonError("شناسه کالا الزامی است", 400);
      }

      const node = await env.DB.prepare(
        `SELECT * FROM base_data WHERE id = ? AND section = 'goods'`
      )
        .bind(node_id)
        .first();

      if (!node) {
        return jsonError("کالا یافت نشد", 404);
      }

      if (new_parent_id === node_id) {
        return jsonError("نمی‌توانید کالا را زیر خودش قرار دهید", 400);
      }

      // چک: آیا new_parent_id از زیرمجموعه‌های node هست؟
      const isDescendant = await env.DB.prepare(
        `WITH RECURSIVE subtree(id) AS (
          SELECT id FROM base_data WHERE id = ?
          UNION ALL
          SELECT b.id FROM base_data b
          INNER JOIN subtree s ON b.parent_id = s.id
        )
        SELECT id FROM subtree WHERE id = ?`
      )
        .bind(node_id, new_parent_id || -1)
        .first();

      if (isDescendant) {
        return jsonError(
          "نمی‌توانید کالا را زیر یکی از زیرمجموعه‌های خودش قرار دهید",
          400
        );
      }

      let newParentCode = "";
      let newParentLevel = 0;

      if (new_parent_id) {
        const newParent = await env.DB.prepare(
          `SELECT code, level FROM base_data WHERE id = ? AND section = 'goods'`
        )
          .bind(new_parent_id)
          .first();

        if (!newParent) {
          return jsonError("والد جدید یافت نشد", 404);
        }

        newParentCode = newParent.code;
        newParentLevel = newParent.level;
      }

      const childDigitCount =
        newParentLevel === 0 ? 1 : newParentLevel === 1 ? 2 : 3;

      const lastChild = await env.DB.prepare(
        `SELECT code FROM base_data 
         WHERE parent_id = ? AND section = 'goods' AND is_active = 1
         ORDER BY sort_order DESC, id DESC LIMIT 1`
      )
        .bind(new_parent_id || -1)
        .first();

      let nextNum = 1;
      if (lastChild) {
        const suffix = lastChild.code.substring(newParentCode.length);
        nextNum = parseInt(suffix, 10) + 1;
      }

      const newCode =
        newParentCode + nextNum.toString().padStart(childDigitCount, "0");

      const maxSort = await env.DB.prepare(
        `SELECT COALESCE(MAX(sort_order), 0) as max_sort 
         FROM base_data WHERE parent_id = ? AND section = 'goods'`
      )
        .bind(new_parent_id || -1)
        .first();

      const newSortOrder = (maxSort?.max_sort || 0) + 1;

      // مرحله ۱: کد موقت
      await env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`)
        .bind(`tmp_move_${node_id}_${Date.now()}`, node_id)
        .run();

      // مرحله ۲: آپدیت
      const newLevel = newParentLevel + 1;
      await env.DB.prepare(
        `UPDATE base_data 
         SET parent_id = ?, code = ?, level = ?, sort_order = ?
         WHERE id = ?`
      )
        .bind(
          new_parent_id || null,
          newCode,
          newLevel,
          newSortOrder,
          node_id
        )
        .run();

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
            `tmp_move_${child.id}_${Date.now()}`,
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
            env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
              newCode,
              child.id
            )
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

      const descendantsCount = await regenerateDescendants(
        node_id,
        newCode,
        newLevel
      );

      // آپدیت economic_links
      await env.DB.prepare(
        `UPDATE economic_links 
         SET target_code = (
           SELECT code FROM base_data WHERE id = economic_links.target_id
         )
         WHERE link_type = 'goods'`
      ).run();

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "goods_move",
          "base_data",
          node_id,
          {
            old_parent_id: node.parent_id,
            new_parent_id: new_parent_id || null,
            old_code: node.code,
            new_code: newCode,
            descendants_updated: descendantsCount,
          }
        )
      );

      return jsonOk({
        success: true,
        new_code: newCode,
        new_parent_id: new_parent_id || null,
        descendants_updated: descendantsCount,
        message: `کالا منتقل شد (کد جدید: ${newCode})${
          descendantsCount > 0
            ? ` و ${descendantsCount} زیرمجموعه بازتولید شد`
            : ""
        }`,
      });
    } catch (error) {
      console.error("base-data move error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}