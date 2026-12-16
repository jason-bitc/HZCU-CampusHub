# 组员本地配置

从仓库根目录按下表找到项目和模板。Java 21、Maven、MySQL 8、Node.js 22.18+ 和微信开发者工具需要在本机安装。已有仓库先保存本地工作，再切到 `main` 并执行 `git pull --ff-only origin main`。

| 工程 | 仓库已提供 | 本机设置 |
| --- | --- | --- |
| 业务后端 `server/` | [环境变量示例](../server/.env.example) · [启动步骤](../server/README.md) | 按示例在 `server/.env.local.json` 填授权 MySQL 连接。需要实际收发校园验证码时，填 SMTP 地址与发件账号，将客户端授权码放入 `server/.env.smtp.txt`。按启动说明初始化本机摘要密钥。 |
| 普通网页和社区管理 `web/` | [代理配置示例](../web/.env.example) · [运行及构建说明](../web/README.md) | 在 `web/` 执行 `npm ci`。默认后端为 8080，只有改端口或代理地址时才需要 `web/.env.local`。`npm run dev` 启动普通网页（5173），`npm run dev:admin` 启动社区管理（5174）。 |
| 微信小程序 `miniprogram/` | [工程配置](../miniprogram/project.config.json) · [本机配置示例](../miniprogram/config/local.example.js) · [导入说明](../miniprogram/README.md) | 微信开发者工具导入 `miniprogram/`。从示例创建 `miniprogram/config/local.js`，按环境设置 `apiBaseUrl`，需要复制网页创作入口时填写 `webBaseUrl`。仓库 AppID 是占位值，真机预览和上传使用有权限的微信账号和对应 AppID。 |

先启动 MySQL 和业务后端，检查 `http://127.0.0.1:8080/actuator/health`。随后启动所需前端。管理员账号按后端说明初始化；体验版和发布版小程序使用已配置的 HTTPS 请求域名。正式部署步骤见[仓库说明](../README.md#最终交付)。

本机配置、授权码、口令、私钥、运行日志和数据库文件由各成员在授权环境单独配置。仓库跟踪模板、迁移脚本和部署说明。

## 实现评审的运行交接

正式构建按[系统说明 V1.1 第 3–5 章](project/reports/城院帮系统说明G04.pdf)核对构建产物、业务库、两个网页站点、小程序配置、健康检查及日志。按[现场查阅指南](project/实现阶段评审现场查阅指南G04.md)依次验证阅读、发布与结案。隔离验证与实际设备、校园邮件实收分别登记。
