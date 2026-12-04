"use strict";

const axios = require("axios");
const db = require("../db");
const logger = require("../utils/logger");
const { BizError } = require("../middleware/error");

const SYSTEM_PROMPT = [
  "你是社区家庭服务平台的健康信息助手，只提供就医流程、科室选择和检查准备等一般信息。",
  "你不能诊断疾病、解释为确诊、开药、调整药量或替代医生判断。",
  "如用户报告胸痛、呼吸困难、意识不清、突发单侧无力或言语不清、大量出血等急症信号，先明确建议立即拨打120或前往急诊，不要等待线上回复。",
  "回答应使用中文，说明不确定性；涉及症状时建议由正规医疗机构和医生评估。"
].join("\n");

async function isAiEnabled() {
  const rows = await db.query("SELECT config_value FROM system_configs WHERE config_key = 'ai_enabled' LIMIT 1");
  return rows.length === 0 || rows[0].config_value !== "0";
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-10).flatMap((item) => {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") return [];
    const content = item.content.trim().slice(0, 4000);
    return content ? [{ role: item.role, content }] : [];
  });
}

async function callModel(userMessage, history = []) {
  const apiKey = process.env.AI_API_KEY || process.env.OPENAI_API_KEY;
  const model = process.env.AI_MODEL;
  if (!apiKey || !model) {
    throw new BizError(503, "AI接口尚未配置，请在服务端设置 AI_API_KEY 和 AI_MODEL");
  }

  const baseUrl = (process.env.AI_API_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...normalizeHistory(history),
    { role: "user", content: String(userMessage).trim().slice(0, 4000) }
  ];

  try {
    const { data } = await axios.post(endpoint, {
      model,
      messages,
      max_tokens: 900,
      temperature: 0.3
    }, {
      timeout: 30000,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }
    });
    const content = data?.choices?.[0]?.message?.content;
    const reply = Array.isArray(content) ? content.map((part) => part.text || "").join("\n") : content;
    if (typeof reply !== "string" || !reply.trim()) throw new Error("模型返回内容为空");
    return reply.trim();
  } catch (err) {
    const status = err.response?.status;
    logger.error(`[AI CALL ERROR] status=${status || "network"} message=${err.message}`);
    throw new BizError(502, "AI服务暂不可用，请检查服务端API配置后重试");
  }
}

async function ensureEnabled() {
  if (!(await isAiEnabled())) throw new BizError(403, "AI功能已被管理员关闭");
}

async function chat(userId, message, history) {
  await ensureEnabled();
  return { reply: await callModel(message, history) };
}

async function planning(userId, description) {
  await ensureEnabled();
  const prompt = `用户描述的就医诉求：${description}\n请给出就医流程规划建议，包含挂号、检查、缴费、取药等环节顺序。`;
  return { plan: await callModel(prompt) };
}

async function departmentRecommend(userId, description) {
  await ensureEnabled();
  const prompt = `用户描述：${description}\n请推荐可能相关的医院科室并说明理由，不要给出诊断结论或用药建议。`;
  const recommendation = await callModel(prompt);
  return { recommendation, reply: recommendation };
}

async function checkProcess(userId, checkType) {
  await ensureEnabled();
  const prompt = `请说明“${checkType}”这项检查的一般流程、常见准备事项和大致所需时间；提醒用户以开单医院的具体要求为准。`;
  const process = await callModel(prompt);
  return { process, reply: process };
}

module.exports = { chat, planning, departmentRecommend, checkProcess };
