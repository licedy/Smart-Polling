# 智能轮询 (Smart Polling)

> 本项目为个人原创自用的 SillyTavern / TauriTavern 原生第三方扩展插件（由原《智能轮询 v2.7.0》酒馆助手脚本重构），采用零构建 ES Modules 架构，支持无感继承旧版全部配置。

## 核心功能

- **多队列轮询调度**：支持管理多套轮询队列、「只轮询预设」模式、绿/红图钉设起点、长按拖拽排序与专属排序模式，以及生成报错（HTTP 4xx/5xx）自动切下一节点。
- **轮询方案与条目状态联动**：支持绑定已保存 API、对话补全预设与《预设条目状态管理》(entryStates) 版本（同步世界书绑定与提示词开关）。
- **分组 API 库与多密钥/反代同步**：一键收录当前接口源（Custom / AI Studio / Vertex AI / OpenAI / Claude / DeepSeek / OpenRouter）、反代方案预设（`#openai_proxy_preset` 与反代 URL/密码）及对应 Secrets 多密钥，切换时自动同步旋转密钥。
- **五维感知外置 AI 裁判**：支持 4 套内置裁判方案与自定义方案、白名单正文标签提取/黑名单干扰剔除、智能首尾采样、客观文风体征监测（对白占比与复读率）、角色卡摘要、历史裁判轨迹、实时注入预览及最近 10 条决策日志。
- **原生入口与交互**：边缘半隐藏吸附悬浮球（单击开关面板、双击启停轮询）、日间/夜间/跟随主题三套配色、扩展抽屉快捷控制、魔法棒菜单入口、情境关键词直达规则，以及原生斜杠命令（`/smartpoll`、`/smartpoll-toggle`、`/smartpoll-next`、`/smartpoll-judge`）。

## TauriTavern / SillyTavern 安装说明

1. 打开 **TauriTavern / SillyTavern** → 顶部 **扩展 (Extensions)** → **安装扩展 (Install Extension)**。
2. 粘贴本 GitHub 仓库地址安装，完成后刷新页面即可生效。
3. 也可手动将仓库目录放入 `public/scripts/extensions/third-party/st-smart-polling/` 后刷新页面。

## 旧版脚本无感数据继承

- 扩展完整保留了旧版脚本的存储键：`extension_settings.st_preset_api_router`（`settings.json`）、`localStorage` 主键 `ST_PRESET_API_ROUTER_STATE_V280` 与历史键 `V270 ~ V160`，以及酒馆助手全局变量兜底。
- 首次启动会自动按最新时间戳继承原有的 API 库、轮询方案、多队列、AI 裁判与关键词规则，并双写同步回 `settings.json`（兼容 TauriTavern 数据转移）。
- 确认扩展面板中原有数据已完整显示后，在酒馆助手 (JS-Slash-Runner) 中关闭或删除旧版《智能轮询》脚本即可。
