# 城院帮 HZCU CampusHub

城院帮是浙大城市学院软件工程课程 G04 组开发的校园实习与求职经验社区。你可以按岗位、专业和公司筛选经验，阅读面试复盘，也可以分享自己的求职经历。

## 项目入口

**[打开城院帮网页版](https://campuscareerhub.top/)** · [浏览求职经验](https://campuscareerhub.top/#/discover) · [使用指南](https://campuscareerhub.top/#/guide)

公开文章无需登录即可阅读。收藏、评论和创作请使用校园账号登录。

### 微信小程序体验版

用微信扫一扫打开「城院帮」。**体验码在 2027 年 1 月 5 日前有效。**

<a href="docs/project/assets/wechat-trial-20270105.png"><img src="docs/project/assets/wechat-trial-20270105.png" alt="城院帮微信小程序体验版二维码，2027 年 1 月 5 日前有效" width="328"></a>

[查看二维码原图](docs/project/assets/wechat-trial-20270105.png)。在手机上可将原图保存到相册，再用微信「扫一扫」从相册识别。

如果微信提示没有体验权限，请联系项目组添加体验权限。也可以直接[使用网页版](https://campuscareerhub.top/)。

## 团队协作与文档

- [最终交付入口](docs/project/最终交付入口G04.md) · [本地配置](docs/LOCAL_SETUP.md) · [界面原型](docs/project/prototypes/当前界面原型G04.md)
- [GitHub Pages 静态展示](web/docs/GITHUB_PAGES.md)：<https://jason-bitc.github.io/HZCU-CampusHub/>（项目主页、普通用户网页静态演示、社区管理登录入口）
- [正式项目文档](docs/project/README.md)：项目计划、可行性、SRS、模型、原型、会议记录、PPT与原生MPP。
- [GitHub与SourceTree详细协作步骤](docs/GITHUB_COLLABORATION.md)。
- [前端技术变更](docs/FRONTEND_TECH_STACK.md)：原生微信小程序；独立Vue 3、TypeScript、Vite网页；Java/Spring Boot与MySQL后端。
- [后端运行与接口入口](server/README.md)、[管理端交接清单](docs/ADMIN_OPS_BACKEND_HANDOFF.md)。

两人直接维护`docs/project`，通过任务分支、提交、推送和Pull Request协作。`deliverables`只保留本机历史导出，不再作为共享文档编辑源；提交历史保存每次变化，不给当前文件不断追加“最终版”等名称。

## 当前材料与代码状态

正式材料及其版本以docs/project中的当前文件为准。资料含计划目标与尚待验证项目，不表示应用已整体验收。

`main` 包含 `web/` 网页与社区管理端、`miniprogram/` 微信小程序、`server/` Java 后端及 Flyway 迁移。三个工程都在同一仓库中。

首次接入时克隆主分支：

```powershell
git clone --branch main https://github.com/jason-bitc/HZCU-CampusHub.git
cd HZCU-CampusHub
```

已有本地副本时，确认当前工作已保存，再执行 `git switch main` 和 `git pull --ff-only origin main`。运行本机环境时需要 Java 21、Maven、MySQL 8、Node.js 22.18+ 和微信开发者工具。后端连接信息与小程序 AppID 按各端说明配置在本机。

## 日常文档更新

1. 从已更新的main创建自己的任务分支，先确定本次文件负责人。
2. 修改`docs/project`中的当前文件，同步Word、PDF、Markdown与相关图表。
3. 在仓库根目录运行下列命令，或按详细指南通过SourceTree提交和推送。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Sync-ProjectDocs.ps1 -Commit -Push -Message "docs(wc): update SRS publishing requirements"
```

4. 在GitHub创建PR，由另一成员复核后，组长协调合并。
5. 双方拉取合并后的main。仅保存或仅本地Commit都不会同步给另一人。

脚本限定文档相关路径，不执行全仓库暂存、强推、自动合并或应用测试。GitHub Actions检查文件完整性和配套文件存在性；文档内容、排版和实际验收事实仍由两人复核。

## 最终交付

城院帮面向浙大城市学院用户，提供原生微信小程序、普通用户网页和社区管理网页。需求、计划和测试记录见 [正式项目文档](docs/project/README.md)。

1. 在 `server` 执行 `mvn -Pdelivery package`，取得 `target/campushub-server-delivery.jar`。在独立的 `campushub_delivery` 库运行 `./scripts/Start-Server.ps1 -Profile delivery -Mode Release`。业务配置准备方式见 [后端说明](server/README.md)。
2. 在 `web` 执行 `npm ci` 和 `npm run build`。分别发布 `dist-delivery/user` 与 `dist-delivery/admin`，为两个站点配置独立的 HTTPS 地址和对应的同源业务代理。普通入口仅转发用户业务 API，社区管理入口仅转发社区管理 API。
3. 按 [小程序说明](miniprogram/README.md)使用正式 AppID 和业务请求地址。体验及发布环境关闭本地样例与调试入口。

独立运维网页及执行器为扩展，使用单独构建与运行说明。正式环境部署业务服务，按基础部署规程检查健康、日志、数据库和媒体。
