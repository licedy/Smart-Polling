import JSZip from 'jszip';

export interface ExtensionFileEntry {
  path: string;
  category: 'root' | 'core' | 'ui';
  description: string;
}

export const EXTENSION_FILES: ExtensionFileEntry[] = [
  { path: 'manifest.json', category: 'root', description: 'SillyTavern / TauriTavern 扩展清单与自动更新元数据' },
  { path: 'index.js', category: 'root', description: '扩展主入口：生命周期、旧脚本冲突防护、斜杠命令与事件绑定' },
  { path: 'style.css', category: 'root', description: '独立样式表（三套主题、悬浮球、浮动面板与扩展抽屉）' },
  { path: 'settings.html', category: 'root', description: '酒馆原生扩展抽屉 (#extensions_settings2) 模板' },
  { path: 'README.md', category: 'root', description: 'GitHub 仓库文档、安装指引与无感数据迁移说明' },
  { path: 'CHANGELOG.md', category: 'root', description: '从 v2.7.0 脚本迁移至 v2.8.0 原生扩展的变更日志' },
  { path: 'jsconfig.json', category: 'root', description: 'VS Code ES Modules 智能提示配置' },
  { path: '.gitignore', category: 'root', description: 'GitHub 仓库忽略规则' },
  { path: 'src/constants.js', category: 'core', description: '版本常量、历史存储键 (V160~V280)、默认状态与内置裁判方案' },
  { path: 'src/utils.js', category: 'core', description: '深拷贝、HTML 转义、颜色解析、短域名与模板渲染工具' },
  { path: 'src/context.js', category: 'core', description: 'SillyTavern / TauriTavern 上下文与事件/斜杠命令适配层' },
  { path: 'src/state.js', category: 'core', description: '状态仓库、多源无感继承迁移器与双写持久化引擎' },
  { path: 'src/secrets.js', category: 'core', description: '多密钥读取、智能匹配与 Secrets 同步旋转引擎' },
  { path: 'src/tavern-api.js', category: 'core', description: 'API 快照读取、反代方案预设扫描与无缝切换应用' },
  { path: 'src/presets.js', category: 'core', description: '对话补全预设管理与《预设条目状态管理》深度联动' },
  { path: 'src/ai-router.js', category: 'core', description: '五维感知外置 AI 裁判引擎、文本体征分析与实时注入预览' },
  { path: 'src/polling.js', category: 'core', description: '轮询调度器、关键词直达规则与方案执行器' },
  { path: 'src/ui/theme.js', category: 'ui', description: '日间 / 夜间 / 跟随 SmartTheme 动态混色主题引擎' },
  { path: 'src/ui/floating-ball.js', category: 'ui', description: '贴边半隐藏悬浮球拖拽与单/双击交互' },
  { path: 'src/ui/tabs.js', category: 'ui', description: '5 个核心标签页指纹差分渲染器' },
  { path: 'src/ui/panel.js', category: 'ui', description: '浮动控制面板、头部拖拽、事件委托与长按队列排序' },
  { path: 'src/ui/drawer.js', category: 'ui', description: '酒馆原生扩展抽屉与魔法棒菜单挂载器' },
];

export async function fetchExtensionFileContent(relativePath: string): Promise<string> {
  const res = await fetch(`/st-smart-polling/${relativePath}`);
  if (!res.ok) {
    throw new Error(`无法读取文件 ${relativePath} (HTTP ${res.status})`);
  }
  return await res.text();
}

export interface ExportManifestOptions {
  author: string;
  repoUrl: string;
  folderName: string;
}

export async function exportExtensionAsZip(options: ExportManifestOptions): Promise<Blob> {
  const zip = new JSZip();
  const rootFolder = options.folderName.trim()
    ? zip.folder(options.folderName.trim())
    : zip;
  if (!rootFolder) {
    throw new Error('ZIP 目录创建失败');
  }

  for (const file of EXTENSION_FILES) {
    let content = await fetchExtensionFileContent(file.path);
    if (file.path === 'manifest.json') {
      try {
        const parsed = JSON.parse(content);
        if (options.author.trim()) parsed.author = options.author.trim();
        if (options.repoUrl.trim()) parsed.homePage = options.repoUrl.trim();
        content = `${JSON.stringify(parsed, null, 2)}\n`;
      } catch (_) {}
    }
    rootFolder.file(file.path, content);
  }

  return await zip.generateAsync({ type: 'blob' });
}
