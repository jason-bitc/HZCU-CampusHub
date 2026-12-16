# 城院帮网页端（读者、作者与独立管理前端）

在现有仓库新增独立 `web/`，采用 Vue 3 + TypeScript + Vite；没有重新生成或转换原生小程序。读者作者结构依据 W01–W08，社区与运维依据 A01–A08 / O01–O10 原型。本机开发直接连接现有 Java / Spring Boot / MySQL 后端，不提供自动模拟数据回退。

## 运行

需要 Node.js 22.18+、npm、已运行的业务后端和对应授权账号。在 `web` 目录运行 `npm ci`，然后按需在独立终端启动。

| 页面 | 命令 | 本机入口 | 默认代理 |
| --- | --- | --- | --- |
| 普通用户 | `npm run dev` | `http://127.0.0.1:5173/` | 业务 8080，普通 API |
| 社区管理 | `npm run dev:admin` | `http://127.0.0.1:5174/#/admin/login` | 业务 8080，社区管理 API |
| 独立运维扩展 | `npm run dev:ops` | `http://127.0.0.1:5175/#/ops/login` | 独立运维 8091 |

三端在构建时选择各自路由与产物，并在对应端口单独登录。完整功能要求业务后端应用至 V18 数据库迁移。运维按 `server/OPS_API.md` 初始化，配置 `allowedOrigin` 为 `http://127.0.0.1:5175`。运维只能管理自身登记并启动的业务目标。

非默认本机端口写入 Git 忽略的 `.env.local`，分别使用 `CAMPUSHUB_API_TARGET` 和 `CAMPUSHUB_OPS_TARGET`。修改后重启对应 Vite。密码、令牌和邮件配置留在本机私密文件。

```powershell
npm test
npm run build
```

正式构建输出到 `dist-delivery/user` 与 `dist-delivery/admin`。本机可用 `npm run preview` 和 `npm run preview:admin` 查看。正式访问保留真实登录和业务页面，原型预览参数由路由清理。独立运维扩展使用 `npm run build:ops-extension` 单独生成 `dist-extension/ops`。

GitHub Pages 静态展示（项目主页、`/app/` 示例数据演示、`/admin/` 登录入口）由 `.github/workflows/pages.yml` 自动构建发布，说明见 [GitHub Pages 静态展示部署](docs/GITHUB_PAGES.md)。

## 已开放的真实功能

| 路径 | 行为 |
| --- | --- |
| `/#/` | 搜索标题/摘要，岗位/专业/公司/主题组合筛选，认证读者同专业快捷项（未填专业时引导完善），认可/最新排序，分页；条件写入 URL，空结果清除、失败重试 |
| `/#/articles/:id` | 完整 Markdown、图片、来源资料和章节目录；返回发现时恢复原筛选；认证后查看作者、评论/回复、点赞、收藏及投币 |
| `/#/authors/:id` | 认证后读取作者资料、公开文章、当前荣誉及实时联系授权 |
| `/#/account` | 校园邮箱登录、注册、验证码、重置密码；验证码由本人点击发送；注册后仍需登录 |
| `/#/workspace` | 按服务端状态分页查看本人文章与草稿，按接口权限编辑、新建、下架、恢复或删除 |
| `/#/editor/:id` | 完整 Markdown 双栏编辑与安全预览、写作提示、分类和来源资料、真实图片上传和私有预览、草稿保存、409 双版本比较与手动合并、确认发布 |
| `/#/favorites` | 发现列表/正文直接收藏，5/10/20条分页、返回恢复、末页回退和取消；不可用项严格最小占位 |
| `/#/me` | 本人资料和联系设置、硬币余额、有效贡献与服务端荣誉、退出当前会话 |
| `/#/me/wallet` | 登录与阅读奖励、按服务端时间展示阅读进度、本人钱包账目 |
| `/#/me/notifications` | 本人通知、未读总数、已读和按权限打开对应内容 |
| `/#/me/cases` | 普通反馈及文章或评论举报、证据图片和本人处理进度 |
| `/#/me/certification` | 本人认证、撤销结果、原邮箱重新认证和认证申诉 |
| `/#/me/appeals` | 本人行为限制、发起申诉、查询复核结果 |

## 社区管理与独立运维

社区管理包含案件、文章和评论巡查、隐藏恢复、分类维护及同义归并、行为限制、认证撤销、申诉复核和治理审计。在文章举报中可按权限查看关联投币、填写原因标记失效并核对案件审计。荣誉规则由服务端配置计算。

运维包含独立登录、状态、日志、登记版本、备份清单、操作确认与持久任务。恢复页展示真实预检、覆盖范围及任务核对数据。部署、重启、备份和恢复均以后台终态为准。每日备份启用情况由运维服务返回，离机副本由维护人员按后台手册交接。

控制台右上角可进入 `?preview=1` 只读原型示例。默认页面展示实际接口结果，示例页有独立标记且不请求 API。发现页卡片支持悬停反馈、整卡进入阅读及独立收藏，滚动后右下角显示回顶按钮。

完整路由、端口与运维启动差异见 [控制台接入说明](docs/CONSOLE-INTEGRATION.md)。上一轮原型、收藏与阅读证据仍位于原路径。

网页登录由后端签发各角色独立的 HttpOnly、SameSite=Strict Cookie。相同网页入口的新标签页和刷新会向后端核对并恢复会话，沿用原有效期。退出会撤销服务端会话，并同步同一入口的其他标签页。

网页 API 通过同源代理访问，使用浏览器来源检查与会话绑定检查。切换账号后，旧标签页的请求不能以新账号执行。普通、社区管理与独立运维分别登录。部署时启用 HTTPS，本机回环地址可用 HTTP 联调。小程序继续使用 Bearer 会话，与网页共享账号和业务数据。认证撤销后，用户仍可使用有效会话查看本人认证、通知及申诉。

编辑恢复副本与幂等请求键同样保存在当前标签页，并按本人 ID 区分；退出会清除。请在关标签页或退出前下载重要草稿副本。没有承诺本机副本一定成功写入，云端保存以真实响应为准。发生 409 时不会自动覆盖新版本。上传结果不确定时重新选择原图，以原键和文件摘要重试；发布不确定时保留原键及原修订，刷新后也可恢复核对。

## 验证与限制

详见 [分层验证与差距表](docs/VERIFICATION-20261106.md)、[真实浏览器记录](docs/REAL-BROWSER-20261106.json) 和 [实际截图](docs/screenshots/20261106-web-foundation/index.html)。WBS 5.4.2 最新发现、筛选、阅读及失败恢复证据见 [读者分层验证](../docs/READER-VERIFICATION-20261108.md)。

当前验收、环境、演示导入和设备复测条件见 [2026-11-16 前端接手验收](docs/TAKEOVER-ACCEPTANCE-20261116.md)。

## 可复用的真实浏览器检查

跨标签页会话回归使用 `node tests/browser-session-e2e.mjs`。将 `CAMPUSHUB_CONSOLE_FIXTURE` 指向隔离 MySQL 测试目录，并设置 `CAMPUSHUB_WEB_URL`、`CAMPUSHUB_ADMIN_URL`、`CAMPUSHUB_OPS_URL` 为同一测试环境的三个本机地址。

```powershell
# 私密 JSON 可以是 {"email":"...","password":"..."} 或该对象的单元素数组。
$env:CAMPUSHUB_WEB_CREDENTIAL_FILE='本机忽略的私密文件绝对路径'
node tests/real-browser.mjs
```

该命令需要本机已有 Google Chrome 和已注册校园测试账号，**会真实创建、编辑、上传图片、发布并最终下架一篇标记 DEMO 的测试文章**，会临时点赞收藏再取消；不发送邮件、不领取奖励、不投币、不修改原有个人资料。创建与测试轨迹保留在后端。设置 `CAMPUSHUB_WEB_FIXTURE_ID` 仅可复用本脚本标记的草稿/下架文章。私密文件不入 Git，脚本输出仅保留方法、路径、状态和 traceId。

测试中两处有意丢弃真实后端已接受的上传/发布响应，再走界面重试；不是用模拟成功响应替代后端。此项与真实网络故障、邮件收件、真机浏览器和部署验收分别记录。

## 浏览器检查

```powershell
# 启动三个前端端口后，检查只读原型及管理模拟合同
node tests/management-browser.mjs
# 真实收藏检查：使用已注册校园测试账号，恢复各文章原收藏状态并退出
$env:CAMPUSHUB_WEB_CREDENTIAL_FILE='本机忽略的私密文件绝对路径'
node tests/favorites-browser.mjs
```

收藏脚本仅操作现有DEMO文章的本人收藏，不创建管理员、不发邮件、不投币、不修改文章或本人资料。管理模拟脚本与隔离 MySQL 真实联调单独记录。浏览器使用本机已安装Google Chrome；逻辑测试、真实接口、原型示例与真机分别记录。

重跑旧阅读/创作脚本时可设置 `CAMPUSHUB_WEB_SCREENSHOT_DIR` 与 `CAMPUSHUB_WEB_REPORT` 输出到新的路径，保留旧证据。本轮回归图保存在忽略的tmp，JSON独立保存在 `REAL-BROWSER-MANAGEMENT-REGRESSION-20261106.json`。

真实控制台检查用 `CAMPUSHUB_CONSOLE_FIXTURE` 指向本机忽略的隔离测试目录，再运行 `node tests/console-real-browser.mjs`。脚本需要 `ops.private.json` 指向 `campushub_test`、8082/8092，及 `fixture.private.json` 中的临时社区、校园和运维测试身份。三个 Vite 端口必须代理到上述测试进程。该检查会创建演示文章、分类、案件及限制，并真实提交部署、重启、备份和恢复。运行时独占测试库。实际联调结果见 [分层验证记录](docs/CONSOLE-VERIFICATION-20261107.md)。
