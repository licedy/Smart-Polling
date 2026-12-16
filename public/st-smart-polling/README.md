# 智能轮询 (Smart Polling) — SillyTavern / TauriTavern 第三方扩展

将原酒馆助手脚本《智能轮询 v2.7.0》重构为标准 **SillyTavern / TauriTavern 原生第三方扩展插件**，采用零构建原生 ES Modules 模块化架构，支持直接通过 GitHub 仓库地址安装、一键更新与**无感继承全部历史数据**。

## 核心功能

- **多队列轮询调度**：支持创建、另存、改名与切换多套轮询队列；支持「只轮询预设」模式；支持绿/红图钉设起点、长按拖拽排序与专属排序模式。
- **轮询方案与条目状态联动**：每个方案独立绑定 API、对话补全预设与《预设条目状态管理》(entryStates) 版本（自动同步世界书绑定与提示词开关状态）。
- **分组 API 库与多密钥/反代精准同步**：一键收录酒馆当前接口源（Custom / AI Studio / Vertex AI / OpenAI / Claude / DeepSeek / OpenRouter）、反代方案预设（`#openai_proxy_preset` + 反代 URL/密码）与对应 Secrets 多密钥，切换时自动同步旋转密钥。
- **五维感知外置 AI 裁判**：支持白名单正文标签提取（无视各预设状态栏）、黑名单干扰剔除、智能首尾采样、客观文风体征监测（对白占比 + N-gram 复读检测）、角色卡摘要与历史裁判轨迹，并内置实时注入预览。
- **原生扩展深度集成**：
  - 边缘半隐藏吸附悬浮球（单击开关面板、双击启停轮询、支持自定义图标与拖拽贴边）
  - 酒馆扩展抽屉 (`#extensions_settings2`) 快捷控制面板
  - 魔法棒菜单 (`#extensionsMenu`) 快捷入口
  - 原生斜杠命令：`/smartpoll`、`/smartpoll-toggle`、`/smartpoll-next`、`/smartpoll-judge`
  - 生成接口 HTTP 4xx/5xx 自动故障切换下一节点

## 在 TauriTavern / SillyTavern 中安装

1. 将本仓库推送到你的 GitHub（例如 `https://github.com/<你的用户名>/st-smart-polling`）。
2. 打开 **TauriTavern / SillyTavern** → 顶部 **扩展 (Extensions)** → **安装扩展 (Install Extension)**。
3. 粘贴仓库 GitHub URL 并点击安装，刷新页面即可使用。

> 也可直接将仓库文件夹放入 `public/scripts/extensions/third-party/st-smart-polling/` 目录后刷新页面。

## 无感继承旧版《智能轮询》全部数据

**无需手动导出导入！** 本扩展完整保留了旧版脚本的全部存储键名与数据结构：

1. 自动扫描并按最新时间戳比对以下全部数据源：
   - SillyTavern 原生设置 `extension_settings.st_preset_api_router`（`settings.json`，TauriTavern 数据转移自动携带）
   - `localStorage` 主键 `ST_PRESET_API_ROUTER_STATE_V280` 及全部旧版键 `V270` ~ `V160`
   - 酒馆助手 (JS-Slash-Runner) 全局变量 `st_preset_api_router`
2. 自动选取最新一份配置完成标准化并双写同步回 `settings.json` 与 `localStorage`。
3. **升级建议**：安装本第三方扩展并确认数据已完整继承后，请在酒馆助手 (JS-Slash-Runner) 中**关闭或删除旧版《智能轮询 v2.7.0》脚本**，避免重复执行。（即使暂时忘记关闭，本扩展也会自动清理旧脚本 DOM 并防止重复挂载。）

## 仓库目录结构

```text
st-smart-polling/
├── manifest.json          # SillyTavern / TauriTavern 扩展清单
├── index.js               # 扩展入口（生命周期、事件、斜杠命令、冲突防护）
├── style.css              # 完整样式表（日间 / 夜间 / 跟随主题 + 扩展抽屉）
├── settings.html          # 酒馆原生扩展抽屉 HTML 模板
├── jsconfig.json          # VS Code 模块与 JSDoc 类型提示配置
├── CHANGELOG.md           # 版本变更日志
└── src/
    ├── constants.js       # 版本号、存储键、默认状态、内置裁判方案
    ├── utils.js           # 纯函数工具（深拷贝、转义、颜色解析、模板渲染）
    ├── context.js         # SillyTavern / TauriTavern 上下文与事件适配层
    ├── state.js           # 状态存储、多源无感迁移与双写持久化引擎
    ├── secrets.js         # 酒馆多密钥读取、智能匹配与旋转引擎
    ├── tavern-api.js      # API 快照读取、反代预设同步与配置应用
    ├── presets.js         # 对话补全预设与《预设条目状态管理》联动
    ├── ai-router.js       # 五维感知外置 AI 裁判与实时注入预览
    ├── polling.js         # 轮询调度、关键词规则与步进执行器
    └── ui/
        ├── theme.js       # 三主题与 SmartTheme 动态跟随
        ├── floating-ball.js # 边缘吸附悬浮球交互
        ├── tabs.js        # 5 个功能标签页指纹差分渲染器
        ├── panel.js       # 悬浮面板拖拽、事件委托与长按排序
        └── drawer.js      # 原生扩展抽屉与魔法棒入口
```

## 后续开发维护指南

- 本扩展采用**零构建原生浏览器 ESM**，修改 `src/` 下任意文件后直接刷新酒馆页面即可生效，无需 Webpack / Vite 打包。
- 推送到 GitHub `main` 分支后，TauriTavern / SillyTavern 用户在扩展列表中点击**更新**即可自动 `git pull` 同步最新版本。
- 每次发版时同步更新 `manifest.json` 中的 `version` 与 `src/constants.js` 中的 `VERSION`。
