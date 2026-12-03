# AI 社区就医陪诊服务

> 基于 AI 的社区陪诊系统，为社区居民提供专业陪诊、代挂号、接送、AI 问诊等服务。  
> 包含融合后的用户/工单端微信小程序、运营后台和 Express 服务端。

---

## 项目结构

```
├── server（后端）/           Express + MySQL 后端服务
│   ├── routes/              11 个 API 路由模块
│   ├── services/            11 个业务逻辑服务
│   ├── middleware/          JWT 鉴权 / 错误处理 / 参数校验
│   ├── sql/                 数据库初始化 + 种子数据
│   └── app.js              入口文件
│
├── miniapp-融合版（用户+工单）/ 单个微信小程序工程（导入与上传入口）
│   ├── pages/                用户与工单端全部页面
│   ├── components/           工单端工作页导航
│   └── app.js                双角色会话与 API 请求
│
└── admin（后台）/            Vue + Element UI 运营后台
    └── index.html           单文件 SPA（CDN 加载）
```

---

## 技术栈

| 模块 | 技术 | 说明 |
|------|------|------|
| 后端 | Express 5 + MySQL2 | REST API + WebSocket |
| 认证 | JWT | 三种角色（用户/工单人员/管理员）|
| 支付 | 微信支付 V3 | 下单 → 支付 → 退款全链路 |
| AI | Anthropic Claude | 症状分析 / 科室推荐 / 就医规划 |
| 用户端 | 微信小程序原生 | 4 Tab 页面 |
| 工单端 | 微信小程序原生 | 角色切换与工单处理 |
| 后台 | Vue 2 + Element UI | CDN 加载，无需构建 |

---

## 快速开始

### 1. 环境要求

- **Node.js** >= 18
- **MySQL** >= 5.7（推荐 8.0）
- **微信开发者工具**（用于小程序调试）

### 2. 初始化数据库

```bash
# 登录 MySQL
mysql -u root -p

# 创建数据库
CREATE DATABASE community_medical CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
exit;

# 导入表结构
mysql -u root -p community_medical < "server（后端）/sql/init.sql"

# 导入种子数据
mysql -u root -p community_medical < "server（后端）/sql/seed.sql"
```

### 3. 启动后端服务

```bash
cd "server（后端）"

# 安装依赖
npm install

# 配置环境变量（首次运行需编辑 .env）
cp .env.example .env
# 编辑 .env，修改 MYSQL_PASSWORD 为你的 MySQL 密码

# 启动（开发模式，自动重启）
npm run dev
```

看到以下输出即启动成功：
```
Escort System Server running on port 3000
```

### 4. 访问后台管理

后端启动后，浏览器打开：

```
http://localhost:3000/admin
```

- 默认管理员账号：`admin` / `admin123`
- 功能：运营总览、订单管理、工单管理、社区配置

### 5. 运行融合版小程序

1. 打开**微信开发者工具** → 导入项目
2. 目录选择：`miniapp-融合版（用户+工单）/`
3. 用户可在“我的”页打开工单工作台；工单人员使用 admin 中开通的手机号/密码登录。
4. 融合版 API 地址配置在 `app.js`，默认使用生产地址 `https://yihu.nnrike.ink/api/v1`。
5. 按微信公众平台的服务器域名配置要求，将该 HTTPS 域名加入小程序 request/uploadFile 合法域名。
6. 与 admin/Server 的账号流程见 `miniapp-融合版（用户+工单）/README.md`。

---

## 核心业务流程

```
用户下单 → 微信支付 → 系统派单（自动/人工）
    → 工单人员接单 → 到达 → 开始服务 → 完成
    → 订单结算 → 收入到账
```

### 订单状态流转

| 状态 | 说明 |
|------|------|
| pending | 待支付 |
| paid | 已支付 |
| dispatching | 派单中 |
| assigned | 已指派 |
| serving | 服务中 |
| completed | 已完成 |
| cancelled | 已取消 |

---

## API 概览

所有接口前缀：`/api/v1/`

| 模块 | 路径 | 说明 |
|------|------|------|
| auth | `/auth/login` | 微信登录 |
| user | `/user/profile` | 用户资料 |
| order | `/order/create` `/order/list` | 下单 / 订单列表 |
| pay | `/pay/create` `/pay/refund` | 支付 / 退款 |
| ai | `/ai/chat` `/ai/department` | AI 对话 / 科室推荐 |
| escort | `/escort/dashboard` `/escort/accept` | 工单人员首页 / 接单 |
| dispatch | `/dispatch/auto` `/dispatch/manual` | 自动/人工派单 |
| admin | `/admin/login` `/admin/dashboard` | 管理员登录 / 总览 |

---

## 配置说明

### 环境变量（.env）

| 变量 | 说明 | 示例 |
|------|------|------|
| PORT | 服务端口 | 3000 |
| MYSQL_HOST | 数据库地址 | 127.0.0.1 |
| MYSQL_PASSWORD | 数据库密码 | your_password |
| JWT_SECRET | JWT 签名密钥 | random_string |
| WX_APPID | 小程序 AppID | wxce306b36ada907da |
| WX_SECRET | 小程序密钥 | your_wx_secret |

### 小程序端配置

融合小程序在 `miniapp-融合版（用户+工单）/app.js` 中配置后端 API 地址：
```javascript
const API_BASE = 'https://your-domain.com/api/v1'
```

---

## 目录约定

- `server/sql/` — 数据库 DDL 与种子数据
- `server/uploads/` — 文件上传目录（.gitkeep 保留）
- `server/logs/` — 运行日志目录
- `admin/` — 后台管理（单 HTML，无需构建）

---

## 常见问题

**Q: 小程序模拟器报域名校验错误？**  
在微信开发者工具 → 详情 → 本地设置 → 勾选「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」。

**Q: 后端启动报 MySQL 连接失败？**  
检查 `.env` 中 `MYSQL_HOST`、`MYSQL_USER`、`MYSQL_PASSWORD` 是否正确，确保 MySQL 服务已启动。

**Q: 后台登录后无法加载数据？**  
确认 `seed.sql` 已导入，且管理员账号存在于 `admins` 表中。

---

## License

Private / Unlicensed
