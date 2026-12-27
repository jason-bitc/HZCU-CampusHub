# 交付分支登录后界面及业务回归

2026 年 12 月 28 日，PR #92，代码 865190014898fa7c650e4f169ec4de177b70e373。取证时 GitHub main 为 1ff5cdef4adfea5d58737ab473a4b2b02756e101。两者差异共 94 项，其中 90 项在程序清单，另有 4 项 Markdown 说明。网页取自 8a50262，小程序取自 0ccef1f，服务端为 073143f 及 V19。无生产写入。

## 界面核查

本机测试服务、独立 MySQL 和合成数据。网页使用 Edge，微信使用开发者工具。测试库中 2 篇公开样本、1 篇草稿，不代表正式站文章数。手册第 18–22 页与详细设计第 66–70 页按任务说明。以下原图可独立放大。

| 环境 | 按操作顺序查看 |
|---|---|
| 网页作者 | [我的作品](workspace.png) → [编辑与预览](editor.png) → [发布信息](publish.png) → [桌面末尾](end1440.png) · [窄屏末尾](end390.png) |
| 社区管理员 | [案件队列](cases.png) → [待受理](decision.png) → [已认领](handle.png) |
| 微信小程序创作 | [我的经验](mp-workspace.png) → [编辑](mp-editor.png) → [发布信息](mp-publish.png) → [表单末尾](mp-end.png) |
| 微信小程序阅读 | [发现](mp-discover.png) → [阅读](mp-article-detail.png) · [我的](mp-me.png) → [钱包](mp-wallet.png) |

## MySQL 业务集成复测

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

## 复测顺序

1. 分别在空库和已加载 V2 样本的库中检查 V19 的专业名称与分类编号。V2 已占用 11、12、21，避免只修改数量断言而漏掉专业。
2. 核查师生邮箱正反例、迁移历史与重启后数据，保留对错误域名、重复提交和回滚的检查。
3. 用最终合并版本重新执行未通过项及整组回归。BB-02 仍需安卓键盘与正式部署复验，用户任务与签认另行记录。
