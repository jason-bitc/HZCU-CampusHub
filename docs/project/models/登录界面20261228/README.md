# 交付分支登录后界面及业务回归

2026 年 12 月 28 日，PR #92，代码 865190014898fa7c650e4f169ec4de177b70e373。取证时 GitHub main 为 1ff5cdef4adfea5d58737ab473a4b2b02756e101。取图批次差异共 94 项，其中 90 项在程序清单，另有 4 项 Markdown 说明。网页取自 8a50262，小程序取自 0ccef1f，服务端为 073143f 及 V19。无生产写入。

## 界面核查

本机测试服务、独立 MySQL 和合成数据。网页使用 Edge，微信使用开发者工具。测试库中 2 篇公开样本、1 篇草稿，不代表正式站文章数。手册第 18–22 页与详细设计第 66–70 页按任务说明。以下原图可独立放大。

| 环境 | 按操作顺序查看 |
|---|---|
| 网页作者 | [我的作品](workspace.png) → [编辑与预览](editor.png) → [发布信息](publish.png) → [桌面末尾](end1440.png) · [窄屏末尾](end390.png) |
| 社区管理员 | [案件队列](cases.png) → [待受理](decision.png) → [已认领](handle.png) |
| 微信小程序创作 | [我的经验](mp-workspace.png) → [编辑](mp-editor.png) → [发布信息](mp-publish.png) → [表单末尾](mp-end.png) |
| 微信小程序阅读 | [发现](mp-discover.png) → [阅读](mp-article-detail.png) · [我的](mp-me.png) → [钱包](mp-wallet.png) |

## 12 月 28 日最终回归

PR #92 代码 596efd39cf47a5bb52d1626ec4d428f46b2f033c。相对 8651900 只改动后端迁移及测试，网页与小程序截图继续适用。下文保留原失败证据。

初跑时运维子进程未继承测试配置。显式指定 `SPRING_PROFILES_ACTIVE=demo` 并使用受控邮件配置后，运维集成测试重跑通过，随后在全新独立 MySQL 实例执行 Maven `-Pmysql-it verify`，保留所有测试类。Surefire 后端单元 89/89，Failsafe 业务集成 132/132，运维扩展 1/1，均无跳过、失败或执行错误。另行复跑网页 31/31、小程序 11/11、18/18、51/51，网页双入口构建通过。

| 测试类 | 通过 | Failsafe 原始 XML 的 SHA-256 |
|---|---:|---|
| ArticleMySqlIT | 11 | 4e5a096556818d2ae30b35cfec41fe9ae0d3ca6f6fedb8db1d81de9ff2da09f6 |
| LoggingModesMySqlIT | 7 | 805667e66436f5ef778ea51643cecf168161da95432eb85218de1e1dad60fa2f |
| AuthMySqlIT | 10 | 2fafca6094d9fdd46f172ee1f379ed8793ea83fd446f371a2ae787cb95cd94d2 |
| AuthorContactMySqlIT | 12 | d33e5125b9a59cd716a58fc3f904ff80de2ccfe1b3d9b42f18db41c535678b0b |
| AuthoringMySqlIT | 15 | 52e028a0a4a521616312af7de10d2ddea3fbc35de97e4a660de97810ec0c41e4 |
| CoinsMySqlIT | 20 | d5038225424c9c60c785b86ceea1ee7a4d320beba69507e4540e037770d70568 |
| CommentsMySqlIT | 15 | 0cd7f8ebec9915a24bb4963f841b91c6d835cae67f342e8aed31b658ad819ee9 |
| CommunityMySqlIT | 19 | 57d2e439bcd52507fd324044a8ceddbf5d7bad0ecf70d7d02c3f290293dfdf70 |
| GovernanceMySqlIT | 10 | 3c73dacb451e7d0eff0ffd93f375d5b903501758279b7e06ca0460eea2b46c2f |
| InteractionsMySqlIT | 13 | 4c6990e4e30579672428b4cf566ef418539dda9ed3da2ea72c87612deb908776 |
| OpsExecutionMySqlIT | 1 | f13b494fa4890f37e69c45cd4dca294e42ea5f589058f6c85bc30fb538525837 |

### 失败方法逐项回归

| 类 | 原方法 | 596efd3 |
|---|---|---|
| ArticleMySqlIT | healthCatalogAndEnvelope | 通过 |
| ArticleMySqlIT | migrationValidationRepeatAndRestartPreserveData | 通过 |
| AuthMySqlIT | invalidDomainPasswordPayloadAndNoPrivilegeEscalation | 通过 |
| AuthMySqlIT | sessionAbsoluteExpiryPersistenceAndOldArticleMigrationsPreserved | 通过 |
| AuthorContactMySqlIT | restartRetainsProfilesContactAuditsAndExpiredSessionsRemainRejected | 通过 |
| AuthoringMySqlIT | rebootKeepsIndependentDraftsProfilesAndPublicVersions | 通过 |
| CoinsMySqlIT | restartRetainsWalletSessionsLedgerReceiptsAndPrivateDataStaysOutOfLogs | 通过 |
| CommentsMySqlIT | restartRetainsRepliesImagesTerminalsAuditAndNoSensitiveExports | 通过 |
| CommunityMySqlIT | expiryDomainsAndOriginalDataAreProtectedAndSecretsNeverEnterFiles | 通过 |
| InteractionsMySqlIT | restartRetainsStateActivationAndAuditAndExpiredSessionsCannotOperate | 通过 |

另增 facultyMailboxCanRegisterAndSignIn。测试使用受控验证码，真实校邮时限另验。

### V20 升级检查

按名称补齐缺项，在现有编号最大值之后分配新编号。空目录经 V19 后 11 → 13，含 V2 数据的目录 10 → 13，已有全部专业 13 → 13，含额外专业及禁用项的目录 11 → 14。四组均保留原行与管理设置，再次运行新增 0 行。上述结果来自隔离库，生产环境未执行升级。

## 历史记录 · 8651900 的业务集成复测

第一次执行包含运维扩展和受限的触发器用例，独立统计。下表仅计第二轮，按正式业务边界排除运维扩展。在全新隔离实例执行 Maven Failsafe，使用项目测试数据，避免复用取图服务数据库。查看原始报告时按类名匹配 TEST-*.xml。仅归档摘要与断言位置，不上传私密配置或原始日志。

131 项中 121 项通过，10 项失败，0 项错误。

| 测试类 | 总数 | 通过 | 断言失败 | 执行错误 | 跳过 | 原始报告 SHA-256 |
|---|---:|---:|---:|---:|---:|---|
| ArticleMySqlIT | 11 | 9 | 2 | 0 | 0 | de5f0b2eb9e1e221b68dc888e013a572f9cdaa798661efbe6a062c3f5ef634db |
| LoggingModesMySqlIT | 7 | 7 | 0 | 0 | 0 | dde6152127d48d64f585d163afaefd6d53eddf298e0f80dc088d6ba6a6d4e694 |
| AuthMySqlIT | 9 | 7 | 2 | 0 | 0 | cd2e585acb951b7571fd45769ebcd7767e1e86170b09ed19577832693dc1ee88 |
| AuthorContactMySqlIT | 12 | 11 | 1 | 0 | 0 | 0a429fe6d5b0a2be9bba7fcf6308ef6602b8212263d2f97bf735a378c2cf301e |
| AuthoringMySqlIT | 15 | 14 | 1 | 0 | 0 | 6c407954437a60903a2bda928830b55cb9f323f3a588d549012a3ecc89b23764 |
| CoinsMySqlIT | 20 | 19 | 1 | 0 | 0 | f69b3f632c206d1d84027f495c3c2dadff0a50d135cf4f759df71f835abaab06 |
| CommentsMySqlIT | 15 | 14 | 1 | 0 | 0 | d55ab25f95d5ffac77cea5f36b1ba5d590dac3e447929b849a58a21772813621 |
| CommunityMySqlIT | 19 | 18 | 1 | 0 | 0 | fa362114eb9cca4678625abfd1840b67b53f678fd035bb5e55e9b63f9dde0162 |
| GovernanceMySqlIT | 10 | 10 | 0 | 0 | 0 | e26d563b9884044074ebfd2b086c2c619f8ca31c73ba29b423ad32379d8749f0 |
| InteractionsMySqlIT | 13 | 12 | 1 | 0 | 0 | b51815dcb4054227cbea3b96dbd0b1cd1352f23b2f661211354330a94346ebc0 |

## 未通过项目定位

| 测试类 | 方法 | Java 行 | 复核方向 |
|---|---|---:|---|
| ArticleMySqlIT | healthCatalogAndEnvelope | 91 | 旧预期为 2 个专业，V2 与 V19 组合后为 10 个 |
| ArticleMySqlIT | migrationValidationRepeatAndRestartPreserveData | 183 | 迁移断言仍按 V18，数据库已到 V19 |
| AuthMySqlIT | invalidDomainPasswordPayloadAndNoPrivilegeEscalation | 92 | 教师邮箱已受支持，旧断言仍预期拒绝 |
| AuthMySqlIT | sessionAbsoluteExpiryPersistenceAndOldArticleMigrationsPreserved | 258 | 迁移断言仍按 V18，数据库已到 V19 |
| AuthorContactMySqlIT | restartRetainsProfilesContactAuditsAndExpiredSessionsRemainRejected | 282 | 迁移断言仍按 V18，数据库已到 V19 |
| AuthoringMySqlIT | rebootKeepsIndependentDraftsProfilesAndPublicVersions | 367 | 迁移断言仍按 V18，数据库已到 V19 |
| CoinsMySqlIT | restartRetainsWalletSessionsLedgerReceiptsAndPrivateDataStaysOutOfLogs | 218 | 迁移断言仍按 V18，数据库已到 V19 |
| CommentsMySqlIT | restartRetainsRepliesImagesTerminalsAuditAndNoSensitiveExports | 273 | 迁移断言仍按 V18，数据库已到 V19 |
| CommunityMySqlIT | expiryDomainsAndOriginalDataAreProtectedAndSecretsNeverEnterFiles | 166 | 迁移断言仍按 V18，数据库已到 V19 |
| InteractionsMySqlIT | restartRetainsStateActivationAndAuditAndExpiredSessionsCannotOperate | 191 | 迁移断言仍按 V18，数据库已到 V19 |

## 原复测安排（结果见上）

1. 分别在空库和已加载 V2 样本的库中检查 V19 的专业名称与分类编号。V2 已占用 11、12、21，避免只修改数量断言而漏掉专业。
2. 核查师生邮箱正反例、迁移历史与重启后数据，保留对错误域名、重复提交和回滚的检查。
3. 用最终合并版本重新执行未通过项及整组回归。BB-02 仍需安卓键盘与正式部署复验，用户任务与签认另行记录。
