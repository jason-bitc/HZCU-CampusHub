# 城院帮后端与独立运维

2026-11-06。Java21 / Spring Boot4.1.1 / Spring JDBC / Flyway / MySQL8。接口已覆盖校园邮箱账号、文章阅读与创作、图片、作者联系、评论、点赞收藏、奖励投币、举报反馈及社区管理。独立运维使用同一JAR的另一个入口进程，默认8091；业务默认8080。

## 对接入口

| 模块 | 文档 |
|---|---|
| 公共文章与分类 | [API.md](API.md) |
| 校园账号 | [AUTH_API.md](AUTH_API.md) |
| 草稿与图文发布 | [AUTHORING_API.md](AUTHORING_API.md) |
| 作者与联系 | [AUTHOR_CONTACT_API.md](AUTHOR_CONTACT_API.md) |
| 评论与图片 | [COMMENTS_API.md](COMMENTS_API.md) |
| 点赞与收藏 | [INTERACTIONS_API.md](INTERACTIONS_API.md) |
| 奖励、币与账本 | [COINS_API.md](COINS_API.md) |
| 本人通知和已读状态 | [NOTIFICATIONS_API.md](NOTIFICATIONS_API.md) |
| 双端规则说明与可选写作提示 | [USER_GUIDANCE_API.md](USER_GUIDANCE_API.md) |
| 私人举报反馈及基础案件 | [COMMUNITY_API.md](COMMUNITY_API.md) |
| 社区管理员网页与治理 | [ADMIN_API.md](ADMIN_API.md) |
| 独立运维网页与实际执行 | [OPS_API.md](OPS_API.md) |
| 调试日志 | [LOGGING.md](LOGGING.md) |
| 手工接口调试 | [Postman集合](postman/CampusHub.postman_collection.json) |

数据库迁移包含 V10 内容治理、V11 行为限制与申诉、V12 贡献失效、V13 站内通知、V14 校园邮箱重新认证、V15 管理员撤销校园认证、V16 校园认证申诉、V17 同义分类归并及 V18 案件关联审计。现有部署按 [运维维护流程](OPS_API.md) 升级数据库和执行器。

## 正式环境

1. 准备 Java 21、MySQL 8 和专用正式数据库 `campushub_delivery`。授权人可在本机使用 `./scripts/Initialize-Database.ps1 -Delivery` 创建空库。业务账号仅授予所需数据库范围的权限。数据库、邮件授权及摘要密钥在私密配置中保存。
2. 执行 `mvn -Pdelivery package` 和 `./scripts/Start-Server.ps1 -Profile delivery -Mode Release`。交付 JAR 是 `target/campushub-server-delivery.jar`。首次启动执行正式迁移。示例数据库与正式环境隔离，交易及文章数据均通过正常业务进入。
3. 启动后访问 `/actuator/health`，用私密配置指向同一正式库初始化社区管理员。使用社区管理创建并启用正式岗位和专业分类，核对普通与管理网页代理、小程序访问、邮件实收和媒体路径。部署材料见 [项目文档入口](../docs/project/README.md)。

## 开发环境

进入server目录，安装Java21、Maven和MySQL8。应用仅允许campushub_dev或campushub_test，不自动重建、清空或重设数据库。

1. 参考[.env.example](.env.example)在本机建立被Git忽略的.env.local.json，设置授权的数据库账号。集成测试另需CAMPUSHUB_TEST_DB_USERNAME、CAMPUSHUB_TEST_DB_PASSWORD。
2. 数据库尚不存在时，由授权维护人员执行scripts/Initialize-Database.ps1；已有数据库不重建。
3. 执行scripts/Initialize-AuthKey.ps1生成持久摘要密钥。SMTP客户端授权码存本机.env.smtp.txt，不进入Git或聊天。
4. 构建并启动业务服务：

```powershell
mvn -B -ntp '-Dmaven.repo.local=.m2-cache' package
./scripts/Start-Server.ps1 -Profile demo -Mode Release
# 需要详细代码位置诊断时换成 -Mode Debug
```

健康检查为 http://127.0.0.1:8080/actuator/health。HTTP 200 且 `data.status=UP` 表示业务和数据库已就绪。邮件实收另行核对。显式 `demo` 配置只用于已规划的开发和隔离测试环境。

校园用户、社区管理员、运维账号分别授权。社区账号由[scripts/Initialize-CommunityAdmin.ps1](scripts/Initialize-CommunityAdmin.ps1)隐藏输入初始化。独立运维的配置、账号、版本登记与启动遵循[OPS_API.md](OPS_API.md)；不要同时手工启动和由运维控制同一业务目标。

## 前端联调

web的Vite代理将/api/v1/ops转发8091，将其余/api转发8080；分别用CAMPUSHUB_OPS_TARGET、CAMPUSHUB_API_TARGET调整。原生小程序使用业务服务地址，不调用运维接口。管理员令牌只能在对应域使用。

在 WSL2 部署时，运维配置中的 Java、MySQL 和 mysqldump 填入实际可执行文件路径。用 eadlink -f 核对路径后再登记应用包。运维执行器会拒绝链接路径。

请先取得本集成分支或合并后的main；仅拉取此前不含server的旧main不能获得后端。另一台电脑须自行配置授权数据库和演示账号，不复制组长私密配置、真实令牌、日志或数据库导出到GitHub。

## 验证

```powershell
./scripts/Test-MySql.ps1
```

需要mysql.exe、mysqldump.exe在PATH中。该脚本执行单元及真实campushub_test集成测试。运维用例会启动临时业务进程并实际备份和恢复，因此须独占测试库并使用测试数据。故障注入用例需要测试账号可创建触发器。使用独立 MySQL 实例时可在启动该实例时指定 `--skip-log-bin`，原有 MySQL 服务继续按其配置运行。

单元报告在target/surefire-reports，MySQL和实际运维报告在target/failsafe-reports。mvn package仅代表单元测试及打包，不能称MySQL或实际运维测试通过。运行日志、SQL备份、配置和target均不提交Git。

### 本机负载验收

构建应用包后，在 `server` 目录运行：

```powershell
python scripts/Run-BackendLoad.py --smoke
python scripts/Run-BackendLoad.py
```

使用 Windows 的 Python 3.11+、Java 21 和 PATH 中的 MySQL 8 工具。脚本启动专用回环地址上的 MySQL 与业务进程，初始化 200 用户、2000 文章与 5000 评论的合成数据。正式采样约 53 分钟，依次执行 30 并发正常负载、10/30/50/100 并发分阶升载和稳态、降载恢复以及 30 分钟稳定性测试。十个请求为一组，依次执行四次列表、四次详情、一次草稿保存和一次评论。每个虚拟用户在请求间等待 200 毫秒。

`target/backend-load-*` 保存起始数据库快照、JTL 字段格式的 CSV 请求样本、汇总结果与资源采样。汇总包含快照和应用包摘要、迁移版本、各阶段 P95、吞吐、错误分类，以及测试前后的钱包账本和文章公开版本检查。Windows 资源采样使用 PATH 中的 `pwsh`，覆盖业务、数据库和发压进程，以及磁盘空间和 MySQL 连接数。`--smoke` 用于核对测试准备与请求协议。正式验收结果对应实际环境和负载配置。

本轮结果见 [2026-11-16 后端收尾验收](verification/2026-11-16-backend-acceptance.md)。
