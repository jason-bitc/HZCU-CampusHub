# 城院帮正式站页面核对记录 G04

2026 年 12 月 27 日，使用 Microsoft Edge 159.0.4402.78 访问 [公开站点](https://campuscareerhub.top/)。访客未登录，未发送邮件，也未修改账号、文章或案件。

首轮取得 13 张原始截图。6 个读者页面分别检查 1440 × 960、390 × 844 两种视口，另检查桌面管理登录页。主文档均返回 200，未发现横向溢出或未捕获脚本异常。发现页显示 41 篇，抽查第 24 号文章标题与正文。分类与列表接口返回 200，访客会话查询返回 401。

另以 1280 × 900 核对时，发现页出现请求超时，文章、指南和账号页连接中断。随后重新访问首页、发现、文章、指南、账号五页，均恢复显示。未确定中断原因。12 月 23 日的逐篇请求、压测与恢复仍按原测试批次查阅。

手机宽度截图只说明移动网页。原型图、微信开发工具与历史隔离环境回执按日期保留。微信真机全量、登录后创作与管理操作、真实收信时限及用户认可需另行复验。

| 页面 | 桌面浏览器 | 手机浏览器 | 对应材料 |
| --- | --- | --- | --- |
| 产品首页 | [查看](home1440.png) | [查看](home390.png) | 详细设计图 18，汇报第 4 页 |
| 发现与筛选 | [查看](discover1440.png) | [查看](discover390.png) | 详细设计图 19，手册图 1，汇报第 5 页 |
| 第 24 号文章 | [查看](article1440.png) | [查看](article390.png) | 详细设计图 20、23，手册图 2，汇报第 6、16 页 |
| 使用指南 | [查看](guide1440.png) | [查看](guide390.png) | 详细设计图 21 |
| 校园账号 | [查看](account1440.png) | [查看](account390.png) | 详细设计图 22 |
| 注册校园账号 | [查看](register1440.png) | [查看](register390.png) | 从登录页选择注册，汇报第 7 页 |
| 管理登录 | [查看](admin1440.png) | 未测 | 手册图 3，汇报第 8 页 |

## 逐图核验

| 截图 | 采集时间（北京时间） | 页面 | 视口 | 主文档 | 横向溢出 | 脚本异常 |
| --- | --- | --- | --- | --- | --- | --- |
| [home1440.png](home1440.png) | 19:37:29 | [站点](https://campuscareerhub.top/#/) | 1440×960 | 200 | 0 px | 0 |
| [discover1440.png](discover1440.png) | 19:37:33 | [站点](https://campuscareerhub.top/#/discover) | 1440×960 | 200 | 0 px | 0 |
| [article1440.png](article1440.png) | 19:37:36 | [站点](https://campuscareerhub.top/#/articles/24) | 1440×960 | 200 | 0 px | 0 |
| [guide1440.png](guide1440.png) | 19:37:41 | [站点](https://campuscareerhub.top/#/guide) | 1440×960 | 200 | 0 px | 0 |
| [account1440.png](account1440.png) | 19:37:44 | [站点](https://campuscareerhub.top/#/account) | 1440×960 | 200 | 0 px | 0 |
| [register1440.png](register1440.png) | 19:37:48 | [站点](https://campuscareerhub.top/#/account) | 1440×960 | 200 | 0 px | 0 |
| [admin1440.png](admin1440.png) | 19:37:52 | [站点](https://campuscareerhub.top/admin/#/admin/login) | 1440×960 | 200 | 0 px | 0 |
| [home390.png](home390.png) | 19:37:57 | [站点](https://campuscareerhub.top/#/) | 390×844 | 200 | 0 px | 0 |
| [discover390.png](discover390.png) | 19:38:00 | [站点](https://campuscareerhub.top/#/discover) | 390×844 | 200 | 0 px | 0 |
| [article390.png](article390.png) | 19:38:03 | [站点](https://campuscareerhub.top/#/articles/24) | 390×844 | 200 | 0 px | 0 |
| [guide390.png](guide390.png) | 19:38:07 | [站点](https://campuscareerhub.top/#/guide) | 390×844 | 200 | 0 px | 0 |
| [account390.png](account390.png) | 19:38:11 | [站点](https://campuscareerhub.top/#/account) | 390×844 | 200 | 0 px | 0 |
| [register390.png](register390.png) | 19:38:15 | [站点](https://campuscareerhub.top/#/account) | 390×844 | 200 | 0 px | 0 |
