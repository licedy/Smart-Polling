# 更新日志 (Changelog)

## v2.8.1 (2026-12-16)
- 修复中文酒馆环境下反代预设「无」被误识别为有效反代方案名，导致下拉框出现重复「无」选项及卡片显示 `🔀 无` 的问题。
- 优化 API 库视觉区分与快速筛选：
  - 在卡片与当前 API 栏最开头统一标出高对比度色标（`反代` 紫色 / `直连` 绿色 / `自定义` 橙色），配合卡片左侧细色条一目了然。
  - 新增「连接方式快速筛选条」（全部类型 / 反代 / 直连 / 自定义），可与自定义分组叠加筛选。
  - `自定义` 接口保存与切换不再沾染酒馆残留的反代预设，编辑栏隐藏反代下拉框，卡片仅显示 `🌐 域名`。
  - 未绑定 Key 的条目（如本地/局域网反代）不再显示多余的 `🔑 未绑定Key` 占位符，官方直连无反代时不再显示多余占位文字。
- 保留全部 Key 抓取与官方源反代切换逻辑，已保存的历史配置自动兼容、无需重新录入。

## v2.8.0 (2026-12-16)

### 架构重构与仓库初始化
- 从单文件酒馆助手 (JS-Slash-Runner) IIFE 脚本重构为标准 SillyTavern / TauriTavern 第三方扩展（根目录 `manifest.json` + 零构建原生 ES Modules）。
- 模块化拆分为 `src/constants.js`、`context.js`、`state.js`、`secrets.js`、`tavern-api.js`、`presets.js`、`ai-router.js`、`polling.js` 及 `src/ui/*`，清理临时构建外壳。
- 建立根目录 `DEV_RULES.md` 开发总规则与零依赖 `/preview/` 静态发布说明页。

### 无感数据继承
- 完整保留 `st_preset_api_router` (`settings.json`) 与 `ST_PRESET_API_ROUTER_STATE_V280` / `V270 ~ V160` (`localStorage`) 存储键。
- 新增多数据源时间戳比对与自动迁移（含酒馆助手全局变量兜底），安装即无感继承全部 API 库、轮询方案、多套队列、AI 裁判与关键词规则。

### 原生扩展增强与修复
- 新增酒馆扩展抽屉 (`#extensions_settings2`) 控制面板与迁移状态展示。
- 新增原生斜杠命令：`/smartpoll`、`/smartpoll-toggle`、`/smartpoll-next`、`/smartpoll-judge`。
- 实装「报错自动切下一节点」(`failoverEnabled`) 拦截逻辑，捕获对话补全接口 HTTP 4xx/5xx 错误并自动切至下一节点。
- 修复旧脚本卸载时未释放全局 `mousemove` / `touchmove` 监听器的潜在内存泄漏。
- 修复 API 卡片中 `--st-pr-primary` 未定义导致的样式回退，以及导出备份文件名硬编码为 `v2.6.0` 的小瑕疵。

## v2.7.0 (Legacy Script)
- AI 裁判文本过滤新增「仅读取指定正文标签（白名单）」模式。
- 轮询队列改用绿/红图钉状态图标 + 长按拖动排序 / 专属排序模式。
- 悬浮球支持单击开关面板、双击启停轮询。
