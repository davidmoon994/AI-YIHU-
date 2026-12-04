# Server 快速启动

对应 09-DEPLOY.md / 11-README.md，本目录是 Phase001~Phase002 的落地代码。

## 1. 安装依赖

```bash
cd server
npm install
```

## 2. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env，填入 MySQL、JWT、微信支付等真实配置
```

## 3. 初始化数据库

```bash
mysql -u root -p < sql/init.sql
mysql -u root -p < sql/seed.sql
```

种子数据会创建：

- 默认社区（id=1）
- 超级管理员账号：`admin` / `Admin@123`（**首次登录后请立即修改密码**）
- 默认价格、派单超时等系统配置
- 两条示例学习课程

## 4. 启动服务

```bash
npm run dev    # 开发模式，文件变更自动重启
npm start      # 生产模式
```

启动成功后：

- HTTP 接口：`http://localhost:3000/api/v1/...`
- WebSocket：`ws://localhost:3000/ws?token=JWT_TOKEN`
- 健康检查：`http://localhost:3000/healthz`

## 5. 已实现的模块（对应 13-DEVELOPMENT_PLAN.md Phase001~Phase002）

| 模块 | 文件 | 状态 |
| --- | --- | --- |
| 基础框架 | app.js / db.js / middleware / utils | ✅ |
| 用户与微信登录 | services/userService.js, routes/auth.js, routes/user.js | ✅ |
| 地址/就诊人 | services/addressService.js, services/patientService.js | ✅ |
| 订单系统 | services/orderService.js, routes/order.js | ✅ |
| 微信支付V3 | services/payService.js, utils/wxCrypto.js, routes/pay.js | ✅（需真实商户证书才能联调） |
| 派单系统 | services/dispatchService.js, routes/dispatch.js | ✅ |
| 工单端 | services/escortService.js, routes/escort.js | ✅ |
| WebSocket | routes/wsServer.js, services/wsService.js | ✅ |
| AI辅助接口 | services/aiService.js, routes/ai.js | ✅（OpenAI-compatible API；需配置 AI_API_KEY、AI_MODEL） |
| 消息中心 | services/messageService.js, routes/message.js | ✅ |
| 后台管理 | services/adminService.js, routes/admin.js | ✅ |
| 数据库 | sql/init.sql, sql/seed.sql | ✅ |

## 6. 与融合小程序和 admin 的连接

当前仓库的融合小程序位于根目录 `miniapp-融合版（用户+工单）/`，admin 页面位于 `admin（后台）/`。融合小程序复用本服务端的身份与业务接口：

- 普通用户调用 `POST /api/v1/auth/login`，使用微信 `code` 登录并获得 `ROLE.USER` 令牌。
- 工单人员调用 `POST /api/v1/escort/login`，使用 admin 创建的手机号和密码登录并获得 `ROLE.ESCORT` 令牌。
- admin 的“工单管理”使用 `POST /api/v1/admin/escorts/create` 创建待启用账号，并通过启用/禁用、订单派发等 API 管理工单人员；未启用或停用的账号不能登录或继续使用工单人员令牌。
- admin 支持 `SUPER_ADMIN`、`COMMUNITY_ADMIN` 和 `READ_ONLY` 角色；只读管理员必须绑定社区，`READ_ONLY` 令牌只允许读取该社区数据，社区管理员仍受原有社区范围与只读写入限制。
- 用户端订单、支付、AI、资料与消息接口仍由本 Server 提供；工单人员的接单、任务、资料和收入接口使用角色鉴权。

### AI API 配置

生产容器从 `deploy/.env.production` 读取环境变量。使用 OpenAI-compatible 服务时，设置：

```env
AI_API_BASE_URL=https://你的服务商/v1
AI_API_KEY=服务商提供的密钥
AI_MODEL=服务商支持的模型名
```

密钥只放在 VPS 的环境文件中，不要提交到 Git 或发送到聊天。修改后重建 app 容器使配置生效。AI 仅提供就医信息辅助，不作疾病诊断或用药建议。

### 微信支付证书

将商户私钥和微信支付平台证书放在 VPS 的 `server（后端）/cert/` 目录，文件名分别为 `apiclient_key.pem` 和 `wechatpay_platform.pem`；该目录由 Compose 只读挂载到 app 容器。设置 `WX_PRIVATE_KEY_PATH=./cert/apiclient_key.pem`、`WX_PLATFORM_CERT_PATH=./cert/wechatpay_platform.pem`，并补齐 `WX_APPID`、`WX_API_V3_KEY`、`WX_SERIAL_NO`、`WX_NOTIFY_URL` 与商户号。证书不会进入 Docker 镜像或 Git。

### 服务人员闭环数据库迁移

部署新版后需要确保下面两张迁移 SQL 已执行；脚本可重复运行：

```bash
mysql -u "$MYSQL_USER" -p "$MYSQL_DATABASE" < server（后端）/sql/migration-service-provider-profile.sql
mysql -u "$MYSQL_USER" -p "$MYSQL_DATABASE" < server（后端）/sql/migration-service-confirmations.sql
```

它们创建服务人员资料/技能审核和订单服务确认表。`deploy/deploy.sh` 后续部署会自动应用这两项迁移。

融合小程序的导入、角色切换和账号开通步骤见 `miniapp-融合版（用户+工单）/README.md`。

### 工单人员启停逻辑升级

工单人员 `status` 字段是 `VARCHAR`，无需数据库结构迁移。部署此版本 Server 后，新建账号会处于 `disabled`，必须由 admin 启用；停用会立即阻断该工单人员的后续 API 请求。旧版本曾被“禁用”的账号此前也只保存为 `offline`，无法与普通离线账号区分；升级后请在 admin 中重新禁用这些旧账号。

其他待接入项：

- 微信支付需要真实的 `apiclient_key.pem`（商户私钥）和微信支付平台证书才能完整联调
- 分账（第十三条，预留功能，接口未实现，仅数据库/配置层面留了开关）
- 定时任务（超时重派已用内存 `setTimeout` 实现单机可用版本；多实例部署需要迁移到 Redis 分布式锁，文档 05-DISPATCH.md 里也提到了这一点）

## 7. 安全提示

- `.env` 不要提交到 Git
- 生产环境务必修改 `admin` 默认密码与 `JWT_SECRET`
- 微信支付相关证书文件请放在 `cert/` 目录（已在 `.gitignore` 建议中排除），不要打包进代码仓库
