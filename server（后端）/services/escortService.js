"use strict";

const bcrypt = require("bcrypt");
const db = require("../db");
const jwtUtil = require("../utils/jwt");
const { BizError } = require("../middleware/error");
const { ORDER_STATUS, ROLE, BIZ_CODE } = require("../utils/constants");
const orderService = require("./orderService");
const settlementService = require("./settlementService");

const SALT_ROUNDS = 10;

async function login(phone, password) {
  const rows = await db.query("SELECT * FROM escorts WHERE phone = ? LIMIT 1", [phone]);
  if (rows.length === 0) {
    throw new BizError(BIZ_CODE.ESCORT_NOT_FOUND, "工单人员不存在");
  }
  const escort = rows[0];

  if (escort.status === 'disabled') {
    throw new BizError(403, "工单人员账号未启用或已停用，请联系管理员");
  }

  const passwordOk = await bcrypt.compare(password, escort.password_hash || "");
  if (!passwordOk) {
    throw new BizError(401, "手机号或密码错误");
  }

  const token = jwtUtil.sign({ userId: escort.id, role: ROLE.ESCORT, communityId: escort.community_id });
  return { token, escort: sanitize(escort) };
}

async function getDashboard(escortId) {
  const rows = await db.query("SELECT * FROM escorts WHERE id = ? LIMIT 1", [escortId]);
  if (rows.length === 0) {
    throw new BizError(BIZ_CODE.ESCORT_NOT_FOUND, "工单人员不存在");
  }
  const escort = rows[0];

  const [todayCount] = await db.query(
    `SELECT COUNT(*) as cnt FROM orders WHERE escort_id = ? AND DATE(created_at) = CURDATE()`,
    [escortId]
  );

  return {
    profile: sanitize(escort),
    todayOrders: todayCount.cnt
  };
}

async function getProfile(escortId) {
  const rows = await db.query("SELECT * FROM escorts WHERE id = ? AND is_deleted = 0 LIMIT 1", [escortId]);
  if (rows.length === 0) throw new BizError(BIZ_CODE.ESCORT_NOT_FOUND, "工单人员不存在");
  const profileRows = await db.query("SELECT bio, experience_years, service_area FROM escort_service_profiles WHERE escort_id = ? LIMIT 1", [escortId]);
  const skills = await db.query("SELECT service_type, approval_status, review_remark FROM escort_service_skills WHERE escort_id = ? ORDER BY service_type", [escortId]);
  return {
    profile: { ...sanitize(rows[0]), ...(profileRows[0] || {}), skills },
    skills
  };
}

async function updateProfile(escortId, payload) {
  const bio = String(payload.bio || "").trim();
  const serviceArea = String(payload.serviceArea || "").trim();
  const experienceYears = Number(payload.experienceYears || 0);
  if (bio.length > 600 || serviceArea.length > 100 || !Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 50) {
    throw new BizError(400, "服务介绍、服务区域或经验年限格式不正确");
  }
  await db.query(
    `INSERT INTO escort_service_profiles (escort_id, bio, experience_years, service_area, created_at, updated_at)
     VALUES (?, ?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE bio = VALUES(bio), experience_years = VALUES(experience_years), service_area = VALUES(service_area), updated_at = NOW()`,
    [escortId, bio || null, experienceYears, serviceArea || null]
  );
  return getProfile(escortId);
}

async function updateSkills(escortId, skills) {
  const allowed = ["medical_escort", "elderly_care", "child_care", "pet_care"];
  if (!Array.isArray(skills) || skills.length === 0 || skills.some((value) => !allowed.includes(value))) {
    throw new BizError(400, "至少选择一项有效的服务能力");
  }
  const selected = [...new Set(skills)];
  await db.transaction(async (conn) => {
    const placeholders = selected.map(() => "?").join(",");
    await conn.query(`DELETE FROM escort_service_skills WHERE escort_id = ? AND service_type NOT IN (${placeholders})`, [escortId, ...selected]);
    for (const serviceType of selected) {
      await conn.query(
        `INSERT INTO escort_service_skills (escort_id, service_type, approval_status, created_at, updated_at)
         VALUES (?, ?, 'pending', NOW(), NOW())
         ON DUPLICATE KEY UPDATE
           review_remark = IF(approval_status = 'approved', review_remark, NULL),
           approval_status = IF(approval_status = 'approved', 'approved', 'pending'),
           updated_at = NOW()`,
        [escortId, serviceType]
      );
    }
  });
  return getProfile(escortId);
}

async function getWaitingOrders(escortId) {
  return db.query(
    `SELECT o.*, d.id AS dispatch_record_id FROM orders o
     INNER JOIN dispatch_records d ON d.order_id = o.id
     WHERE d.escort_id = ? AND d.response_status = 'pending' AND d.dispatch_status = 'pushing'
       AND o.order_status = ? AND o.payment_status = 'SUCCESS'
     ORDER BY o.created_at DESC`,
    [escortId, ORDER_STATUS.DISPATCHING]
  );
}

async function getCurrentOrders(escortId) {
  return db.query(
    `SELECT * FROM orders WHERE escort_id = ? AND order_status IN (?, ?, ?, ?)
     ORDER BY appointment_time ASC`,
    [escortId, ORDER_STATUS.ASSIGNED, ORDER_STATUS.ACCEPTED, ORDER_STATUS.ARRIVED, ORDER_STATUS.SERVING]
  );
}

async function getOrderDetail(escortId, orderId) {
  const rows = await db.query("SELECT * FROM orders WHERE id = ? AND escort_id = ? LIMIT 1", [orderId, escortId]);
  if (rows.length === 0) throw new BizError(404, "订单不存在或未分配给当前工单人员");
  const confirmations = await db.query(
    "SELECT confirm_stage, checklist_json, remark, created_at FROM order_service_confirmations WHERE order_id = ? AND escort_id = ? ORDER BY id ASC",
    [orderId, escortId]
  );
  return {
    ...rows[0],
    serviceConfirmations: confirmations.map((row) => ({
      ...row,
      checklist: (() => { try { return JSON.parse(row.checklist_json); } catch (e) { return []; } })()
    }))
  };
}

async function confirmServiceStage(escortId, orderId, stage, checklist, remark) {
  const allowedStages = ["pre_service", "handover_complete"];
  if (!allowedStages.includes(stage) || !Array.isArray(checklist) || checklist.length === 0 || checklist.length > 20) {
    throw new BizError(400, "服务确认内容无效");
  }
  const cleanChecklist = checklist.map((item) => String(item).trim().slice(0, 200)).filter(Boolean);
  if (cleanChecklist.length === 0) throw new BizError(400, "确认清单不能为空");
  const rows = await db.query("SELECT service_type, order_status FROM orders WHERE id = ? AND escort_id = ? LIMIT 1", [orderId, escortId]);
  if (rows.length === 0) throw new BizError(404, "订单不存在或未分配给当前工单人员");
  const expectedStatus = stage === "pre_service" ? ORDER_STATUS.ARRIVED : ORDER_STATUS.SERVING;
  if (rows[0].order_status !== expectedStatus) throw new BizError(409, "当前订单状态不允许提交此项确认");
  await db.query(
    `INSERT INTO order_service_confirmations
       (order_id, escort_id, service_type, confirm_stage, checklist_json, remark, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE checklist_json = VALUES(checklist_json), remark = VALUES(remark), updated_at = NOW()`,
    [orderId, escortId, rows[0].service_type, stage, JSON.stringify(cleanChecklist), String(remark || "").trim().slice(0, 500) || null]
  );
  return { orderId, stage, checklist: cleanChecklist };
}

async function arriveOrder(escortId, orderId) {
  return db.transaction(async (conn) => {
    const [check] = await conn.query("SELECT escort_id FROM orders WHERE id = ? LIMIT 1 FOR UPDATE", [orderId]);
    if (!check.length || Number(check[0].escort_id) !== Number(escortId)) {
      throw new BizError(403, "无权限操作该订单");
    }
    await orderService.transitionStatus(conn, orderId, [ORDER_STATUS.ASSIGNED], ORDER_STATUS.ARRIVED, "工单人员到达");
  });
}

async function startService(escortId, orderId) {
  return db.transaction(async (conn) => {
    const [check] = await conn.query("SELECT escort_id FROM orders WHERE id = ?", [orderId]);
    if (!check.length || Number(check[0].escort_id) !== Number(escortId)) {
      throw new BizError(403, "无权限操作该订单");
    }
    const [confirmations] = await conn.query(
      "SELECT id FROM order_service_confirmations WHERE order_id = ? AND escort_id = ? AND confirm_stage = 'pre_service' LIMIT 1",
      [orderId, escortId]
    );
    if (confirmations.length === 0) throw new BizError(409, "请先完成服务前核对确认");
    await orderService.transitionStatus(conn, orderId, [ORDER_STATUS.ARRIVED], ORDER_STATUS.SERVING, "开始服务");
  });
}

async function finishService(escortId, orderId, images) {
  return db.transaction(async (conn) => {
    const [check] = await conn.query("SELECT * FROM orders WHERE id = ?", [orderId]);
    if (!check.length || Number(check[0].escort_id) !== Number(escortId)) {
      throw new BizError(403, "无权限操作该订单");
    }
    if (["child_care", "pet_care"].includes(check[0].service_type)) {
      const [confirmations] = await conn.query(
        "SELECT id FROM order_service_confirmations WHERE order_id = ? AND escort_id = ? AND confirm_stage = 'handover_complete' LIMIT 1",
        [orderId, escortId]
      );
      if (confirmations.length === 0) throw new BizError(409, "儿童或宠物服务必须完成交接确认后才能结束订单");
    }
    await orderService.transitionStatus(conn, orderId, [ORDER_STATUS.SERVING], ORDER_STATUS.COMPLETED, "服务完成");
    await conn.query("UPDATE orders SET completed_at = NOW() WHERE id = ?", [orderId]);
    // 服务完成后立即生成平台内部结算记录；仅记账，不执行真实打款。
    await settlementService.createSettlementForOrder(orderId, conn);
    await conn.query(
      "UPDATE escorts SET work_status = 'idle', total_orders = total_orders + 1, completed_orders = completed_orders + 1 WHERE id = ?",
      [escortId]
    );
    if (images) {
      await conn.query(
        `INSERT INTO order_logs (order_id, from_status, to_status, remark, created_at)
         VALUES (?, ?, ?, ?, NOW())`,
        [orderId, ORDER_STATUS.SERVING, ORDER_STATUS.COMPLETED, `上传服务照片: ${images}`]
      );
    }
  });
}

async function updateLocation(escortId, latitude, longitude) {
  await db.query("UPDATE escorts SET latitude = ?, longitude = ?, updated_at = NOW() WHERE id = ?", [latitude, longitude, escortId]);
  return { escortId, latitude, longitude };
}

async function updateOnlineStatus(escortId, status) {
  const allowed = ["online", "offline", "busy"];
  if (!allowed.includes(status)) {
    throw new BizError(400, "状态非法");
  }
  await db.query("UPDATE escorts SET status = ?, updated_at = NOW() WHERE id = ?", [status, escortId]);
  return { escortId, status };
}

async function getIncome(escortId, options) {
  return settlementService.getEscortIncome(escortId, options);
}

function sanitize(escort) {
  const safe = { ...escort };
  delete safe.password_hash;
  if (safe.phone) {
    safe.phone = safe.phone.replace(/(\d{3})\d{4}(\d{4})/, "$1****$2");
  }
  if (safe.id_card) {
    safe.id_card = safe.id_card.replace(/^(.{4}).*(.{4})$/, "$1**********$2");
  }
  return safe;
}

module.exports = {
  login,
  getProfile,
  updateProfile,
  updateSkills,
  getDashboard,
  getWaitingOrders,
  getCurrentOrders,
  getOrderDetail,
  confirmServiceStage,
  arriveOrder,
  startService,
  finishService,
  updateLocation,
  updateOnlineStatus,
  getIncome,
  hashPassword: (plain) => bcrypt.hash(plain, SALT_ROUNDS)
};
