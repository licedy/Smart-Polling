# 智能轮询 (Smart Polling) 开发总规则

> 本仓库为 SillyTavern / TauriTavern 原生第三方扩展插件，面向长期 GitHub 维护与跨窗口协作。所有后续修改必须严格遵守以下规则。

## 1. 架构、兼容性、构建与极简预览台规范

- **原生扩展与跨端兼容**：本项目是 SillyTavern / TauriTavern 原生第三方扩展插件，入口遵循酒馆原生 `manifest.json` + ES Modules 加载规范（根目录 `index.js` + `style.css` + `settings.html`）。所有代码必须兼容 TauriTavern 桌面端与移动端 WebView 环境，优先通过 `SillyTavern.getContext()` 获取上下文，不依赖仅限原版 SillyTavern Node 后端的私有接口。
- **模块化与零构建技术路线**：按功能职责拆分至 `src/` 与 `src/ui/` 下独立文件维护（严禁把代码堆砌进单个巨型文件）。本项目采用**纯原生浏览器 ES Modules（免编译）**路线，严禁引入 React / Vue / TypeScript 编译框架或 Vite / Webpack 打包流程，保证 GitHub 仓库拉取即可直接在酒馆运行与 `git pull` 自动更新。
- **极简预览台（防报错外壳）**：仅允许在独立的 `/preview/` 目录下维护零外部框架依赖的极简静态发布说明页（`preview/index.html` + `preview/server.mjs` + `preview/verify.mjs`），仅展示插件名、当前版本号、简介与最近更新记录，并启动原生 Node HTTP 服务消除 AI Studio Build 右侧预览报错。
  - **红线**：严禁将任何插件业务代码移入 `/preview/`；严禁引入 React / Vue / Tailwind / 额外第三方依赖包；严禁破坏根目录的酒馆扩展加载结构。

## 2. 最小化修改与功能保护原则

- 每次只做需求明确指定的最小化局部改动，禁止顺手重构无关模块或擅自修改未提及的 UI 布局。
- 严禁使用 `// ...其余代码省略` 等占位符截断或省略已有代码。
- **核心功能保护清单（未经允许严禁删减或破坏）**：
  1. **多源无感数据继承与双写持久化**（`src/state.js`）：兼容读取 `extension_settings.st_preset_api_router`（`settings.json`）、`localStorage` 主键 `ST_PRESET_API_ROUTER_STATE_V280` 与全部历史键 `V270 ~ V160`、以及酒馆助手全局变量兜底，按最新 `updatedAtMs` 择优继承并双写回 `settings.json` 与 `localStorage`，支持 JSON 导入/导出/重置。
  2. **多套轮询队列调度**（`src/polling.js`、`src/ui/tabs.js`、`src/ui/panel.js`）：队列新建/另存/改名/删除/切换、「只轮询预设」开关、节点启用/轮数设置、绿/红图钉设起点并立即应用、长按拖拽排序与「⇅ 排序」模式、切节点轻提示、报错自动切下一节点（`failoverEnabled`）。
  3. **轮询方案与条目状态联动**（`src/presets.js`）：方案新建/另存/立即测试/删除、绑定已保存 API、关联对话补全预设（支持「读当前」）、读取与应用《预设条目状态管理》(entryStates) 版本及世界书绑定同步。
  4. **分组 API 库、反代与多密钥旋转**（`src/tavern-api.js`、`src/secrets.js`）：自定义分组管理、实时快照收录酒馆当前 API（支持 Custom / AI Studio / Vertex AI / OpenAI / Claude / DeepSeek / OpenRouter）、反代预设 `#openai_proxy_preset` 与反代 URL/密码同步、Secrets 多密钥读取/智能匹配/旋转。
  5. **五维感知外置 AI 裁判**（`src/ai-router.js`）：4 套内置裁判方案与自定义方案管理、外置 URL/Key/模型拉取、4 种触发时机、间隔/保底锁定/上限强制换、白名单正文标签提取与黑名单干扰剔除、智能首尾采样、客观文风体征监测（对白占比 + N-gram 复读检测）、角色卡摘要、历史裁判轨迹、实时注入预览与最近 10 条决策日志。
  6. **悬浮球、三主题与关键词规则**（`src/ui/floating-ball.js`、`src/ui/theme.js`）：边缘半隐藏吸附悬浮球（尺寸/不透明度/自定义图片上传/贴边拖拽/单击开关面板/双击启停轮询）、日间/夜间/跟随 SmartTheme 三主题、面板拖拽、情境关键词正则直达。
  7. **原生酒馆入口与冲突防护**（`index.js`、`src/ui/drawer.js`、`settings.html`）：扩展抽屉 `#extensions_settings2`、魔法棒菜单 `#extensionsMenu`、原生斜杠命令（`/smartpoll`、`/smartpoll-toggle`、`/smartpoll-next`、`/smartpoll-judge`）、自动清理旧版酒馆助手脚本残留。

## 3. 分级执行工作流（小改动直接做，大改动先确认）

- **直接执行（无需等待确认）**：需求清晰、风险低、改动范围明确的小任务，阅读相关代码后直接修改并交付（例如：修复明确的小 Bug、调整局部 UI 样式/文案/布局、单一模块小幅逻辑优化、更新文档或配置项）。
- **先出中文方案，等“确认”后再动手**：命中以下任意一种情况时，必须先停下来列出简洁的中文方案（涉及文件、改动点、可选方向），收到用户回复“确认”后再改文件：
  1. 涉及删除文件、删减/替换已有功能，或清洗/重置仓库原有文档；
  2. 涉及架构调整、目录重构、构建方式变更，或数据/配置存储结构变动（可能影响旧设置兼容性）；
  3. 新增较复杂的功能模块，或需要大面积联动修改多个核心文件；
  4. 需求存在明显歧义，或有多种不同实现思路/交互方案需要用户拍板；
  5. 用户在消息中明确要求“先给方案”或“先讨论”。

## 4. 来源与版权声明规范

- 本插件为**原创自用**（由个人自用酒馆助手脚本《智能轮询 v2.7.0》重构为原生第三方扩展）。
- 如后续参考或引入任何第三方开源代码，须在 `README.md` 与本规则中注明来源链接，且在 `README.md`、代码注释及 Git 提交信息中**严禁使用 `@用户名` 格式**，避免在 GitHub 上触发提及通知打扰他人。

## 5. 版本号、更新日志与交接规范

- **同步递增版本号**：每次完成代码修改或修复后，必须同步更新以下 3 处版本号，并将更新日期、版本号与改动条目追加到 `CHANGELOG.md` 顶部：
  1. `manifest.json` → `"version"`
  2. `src/constants.js` → `export const VERSION = '...'`
  3. `preview/index.html` → 静态发布页展示的版本号与最近更新摘要
- **交接清单**：每次执行完毕后，在回复末尾固定输出【本次变更清单】，包含：
  - 版本号
  - 变动文件路径
  - 改动摘要
  - 是否已通过语法与清单校验（纯原生免编译无需打包，执行 `node preview/verify.mjs`）
  - 建议的 Git Commit 说明
