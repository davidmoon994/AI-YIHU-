"use strict";

const jwtUtil = require("../utils/jwt");
const db = require("../db");
const { fail } = require("../utils/response");
const { ROLE } = require("../utils/constants");

/**
 * 校验JWT，将身份信息挂载到 req.user
 * 未登录直接返回 401
 */
async function authenticate(req, res, next) {
  const header = req.headers["authorization"] || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return fail(res, 401, "未登录");
  }

  let payload;
  try {
    payload = jwtUtil.verify(token);
  } catch (err) {
    return fail(res, 401, "登录状态已过期，请重新登录");
  }

  req.user = {
    userId: payload.userId,
    role: payload.role,
    communityId: payload.communityId
  };

  // admin 停用工单人员后，立即使其所有 API 访问失效（不只 /escort 路由）。
  if (payload.role === ROLE.ESCORT) {
    try {
      const rows = await db.query("SELECT status FROM escorts WHERE id = ? LIMIT 1", [payload.userId]);
      if (!rows.length || rows[0].status === "disabled") {
        return fail(res, 401, "工单人员账号已停用，请联系管理员");
      }
    } catch (err) {
      return next(err);
    }
  }

  return next();
}

/**
 * 角色白名单校验，需在 authenticate 之后使用
 * @param  {...string} allowedRoles
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return fail(res, 401, "未登录");
    }
    if (!allowedRoles.includes(req.user.role)) {
      return fail(res, 403, "无权限访问该资源");
    }
    return next();
  };
}

/**
 * 只读管理员保护：READ_ONLY 角色仅允许读取请求。
 */
function requireReadOnlyGuard(req, res, next) {
  if (!req.user) {
    return fail(res, 401, "未登录");
  }
  if (req.user.role === ROLE.READ_ONLY && req.method !== "GET") {
    return fail(res, 403, "只读管理员无权执行此操作");
  }
  return next();
}

/**
 * 数据隔离辅助：非超级管理员强制使用自己所属的 communityId，
 * 防止客户端传入其他社区ID越权查询（08-SECURITY.md 第七条）
 */
function enforceCommunityScope(req, res, next) {
  if (!req.user) {
    return fail(res, 401, "未登录");
  }
  if (req.user.role !== ROLE.SUPER_ADMIN) {
    req.query.communityId = req.user.communityId;
    req.body.communityId = req.user.communityId;
  }
  return next();
}

module.exports = {
  authenticate,
  requireRole,
  requireReadOnlyGuard,
  enforceCommunityScope
};
