# GitHub Pages 静态展示部署

本仓库通过 GitHub Actions 将 `web/` 前端构建并发布到 GitHub Pages：

- 项目主页：<https://jason-bitc.github.io/HZCU-CampusHub/>
- 普通用户网页（静态演示）：<https://jason-bitc.github.io/HZCU-CampusHub/app/>
- 社区管理网页（登录入口）：<https://jason-bitc.github.io/HZCU-CampusHub/admin/>

## 站点内容

| 路径 | 内容 | 说明 |
| --- | --- | --- |
| `/` | 项目主页 `web/github-pages/index.html` | 项目介绍、界面预览与各入口链接 |
| `/app/` | 普通用户网页 | 由 `web` 以 `CAMPUSHUB_PUBLIC_BASE=/HZCU-CampusHub/app/` 构建 |
| `/admin/` | 社区管理网页 | 由 `web` 以 `--mode admin`、`CAMPUSHUB_PUBLIC_BASE=/HZCU-CampusHub/admin/` 构建 |

GitHub Pages 只提供静态文件托管，不运行 Java / Spring Boot / MySQL 后端。因此：

- `/app/` 在 GitHub Pages 上以 `CAMPUSHUB_STATIC_DEMO=1` 构建为**静态演示**：`/catalog`、`/articles` 公开列表与文章详情由内置示例数据响应，数据来自 `miniprogram/services/demo-data.js`（`sourceType: DEMO`），页面顶部始终显示“GitHub Pages 静态展示版”提示条。登录、评论、收藏、创作、社区管理等需要业务后端的操作会提示连接后端。
- `/admin/` 仅部署登录入口界面；管理会话、案件与治理等动态功能需在本地启动业务后端后使用。
- 正式构建（`npm run build`）不启用上述静态演示，也不受 Pages 子路径配置影响。

## 自动部署流程

工作流 `.github/workflows/pages.yml` 在 `main` 分支以下变化时自动运行，也可在 Actions 页面手动触发（workflow_dispatch）：

- `web/**`
- 主页面引用的 4 张验收界面截图（见工作流 `paths`）
- `.github/workflows/pages.yml`

流程：`npm ci` → `npm run typecheck` → 构建 user（`dist-pages/app`）与 admin（`dist-pages/admin`）→ 组装 `_site`（主页、两份前端、`assets`、`.nojekyll`）→ 上传并部署到 `github-pages` 环境。

仓库 Settings → Pages 的 Source 需为 **GitHub Actions**（本仓库已按此配置）。

## 本地复现与验证

在 `web` 目录（PowerShell）：

```powershell
npm ci
$env:CAMPUSHUB_PUBLIC_BASE = '/HZCU-CampusHub/app/'
$env:CAMPUSHUB_STATIC_DEMO = '1'
npx vite build --outDir dist-pages/app
$env:CAMPUSHUB_PUBLIC_BASE = '/HZCU-CampusHub/admin/'
npx vite build --mode admin --outDir dist-pages/admin
```

本地检查 Pages 版页面（需要已安装 Edge 或 Chrome）：

```powershell
# 另开终端，将 _site 目录按 /HZCU-CampusHub/ 路径前缀提供静态服务后：
$env:PAGES_CHECK_BASE_URL = 'http://127.0.0.1:8791/HZCU-CampusHub'
node tests/pages-static-check.mjs
```

脚本检查主页、普通用户网页（示例文章列表、搜索、详情、提示条）、未登录收藏页与管理登录页的资源加载和控制台错误。

## 相关变量

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `CAMPUSHUB_PUBLIC_BASE` | Vite `base`，子路径部署用，需以 `/` 开头结尾 | `/` |
| `CAMPUSHUB_STATIC_DEMO` | 为 `1` 时启用静态展示适配（主页提示条、示例数据、后端不可用提示） | 不启用 |