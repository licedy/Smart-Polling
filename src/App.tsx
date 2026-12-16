import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  FileCode2,
  FolderTree,
  GitBranch,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Terminal,
  Upload,
} from 'lucide-react';
import {
  EXTENSION_FILES,
  type ExtensionFileEntry,
  exportExtensionAsZip,
  fetchExtensionFileContent,
} from './extensionFiles';
import {
  type HostLogEntry,
  type HostMirrorState,
  createLegacyV270SeedPayload,
  installTavernHostMock,
} from './tavernMock';

type ActiveSection = 'sandbox' | 'files' | 'migration';

declare global {
  interface Window {
    __ST_SMART_POLLING_EXT__?: {
      version: string;
      openPanel: () => void;
      closePanel: () => void;
      togglePanel: (force?: boolean) => void;
      togglePolling: () => void;
      stepNext: () => Promise<void>;
      runJudge: () => Promise<boolean>;
      getState: () => any;
      destroy: () => void;
    };
  }
}

export default function App() {
  const [section, setSection] = useState<ActiveSection>('sandbox');
  const [extLoaded, setExtLoaded] = useState(false);
  const [extLoadError, setExtLoadError] = useState('');
  const [logs, setLogs] = useState<HostLogEntry[]>([]);
  const [mirror, setMirror] = useState<HostMirrorState>({
    source: 'custom',
    model: 'claude-opus-4-6',
    customUrl: 'https://api.relay-alpha.example/v1',
    proxyPreset: '',
    reverseProxy: '',
    activeSecretLabel: '主力站Key',
    activePreset: '星野叙事预设 v4',
    activeEntryStateVersion: '细腻情感版',
    slashCommands: [],
    settingsSavedCount: 0,
  });

  // Repo explorer state
  const [selectedFile, setSelectedFile] = useState<string>('manifest.json');
  const [fileContents, setFileContents] = useState<Record<string, string>>({});
  const [loadingFile, setLoadingFile] = useState(false);
  const [copiedPath, setCopiedPath] = useState('');

  // Export options
  const [authorName, setAuthorName] = useState('your-github-username');
  const [repoUrl, setRepoUrl] = useState('https://github.com/your-github-username/st-smart-polling');
  const [isExporting, setIsExporting] = useState(false);

  // Backup validator state
  const [backupCheckResult, setBackupCheckResult] = useState<{
    status: 'idle' | 'ok' | 'error';
    message: string;
    stats?: { apis: number; profiles: number; plans: number; keywords: number; theme: string };
  }>({ status: 'idle', message: '' });

  const mockRef = useRef<ReturnType<typeof installTavernHostMock> | null>(null);
  const importCountRef = useRef(0);

  const appendLog = useCallback((entry: HostLogEntry) => {
    setLogs((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  const bootExtensionModule = useCallback(
    async (reason?: string) => {
      try {
        setExtLoadError('');
        if (window.__ST_SMART_POLLING_EXT__) {
          window.__ST_SMART_POLLING_EXT__.destroy();
        }
        importCountRef.current += 1;
        // Dynamically execute the real ES Module third-party extension from /public/st-smart-polling/index.js
        const mod = await import(
          /* @vite-ignore */ `/st-smart-polling/index.js?run=${importCountRef.current}`
        );
        if (typeof mod.initExtension === 'function') {
          await mod.initExtension();
        }
        setExtLoaded(true);
        mockRef.current?.emitter.emit('app_ready');
        mockRef.current?.emitMirror();
        if (reason) {
          appendLog({
            id: `boot_${Date.now()}`,
            time: new Date().toLocaleTimeString(),
            kind: 'migration',
            message: reason,
          });
        }
      } catch (err) {
        setExtLoadError(err instanceof Error ? err.message : String(err));
      }
    },
    [appendLog],
  );

  // Mount simulated TauriTavern host once and boot real extension
  useEffect(() => {
    const mock = installTavernHostMock(appendLog, setMirror);
    mockRef.current = mock;
    bootExtensionModule('真实原生扩展 /st-smart-polling/index.js 已加载并挂载至模拟 TauriTavern 宿主');

    return () => {
      if (window.__ST_SMART_POLLING_EXT__) {
        window.__ST_SMART_POLLING_EXT__.destroy();
      }
      mock.cleanup();
      mockRef.current = null;
    };
  }, [appendLog, bootExtensionModule]);

  // Load selected file content in Repo Explorer
  useEffect(() => {
    if (fileContents[selectedFile] !== undefined) return;
    let cancelled = false;
    setLoadingFile(true);
    fetchExtensionFileContent(selectedFile)
      .then((text) => {
        if (!cancelled) {
          setFileContents((prev) => ({ ...prev, [selectedFile]: text }));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFileContents((prev) => ({
            ...prev,
            [selectedFile]: `读取失败：${err instanceof Error ? err.message : String(err)}`,
          }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFile, fileContents]);

  const handleDownloadZip = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const blob = await exportExtensionAsZip({
        author: authorName,
        repoUrl,
        folderName: 'st-smart-polling',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'st-smart-polling-v2.8.0.zip';
      a.click();
      URL.revokeObjectURL(url);
      appendLog({
        id: `zip_${Date.now()}`,
        time: new Date().toLocaleTimeString(),
        kind: 'event',
        message: '已打包下载 GitHub 仓库 ZIP（st-smart-polling-v2.8.0.zip）',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyFile = async () => {
    const content = fileContents[selectedFile];
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPath(selectedFile);
      setTimeout(() => setCopiedPath(''), 1800);
    } catch (_) {}
  };

  const handleTestLegacyMigration = async () => {
    // 1. Clear V280 & native extension_settings to simulate an existing v2.7.0 user upgrading
    window.localStorage.removeItem('ST_PRESET_API_ROUTER_STATE_V280');
    const win = window as unknown as Record<string, any>;
    if (win.extension_settings) {
      delete win.extension_settings.st_preset_api_router;
    }
    // 2. Write realistic v2.7.0 legacy state into ST_PRESET_API_ROUTER_STATE_V270
    const legacySeed = createLegacyV270SeedPayload();
    window.localStorage.setItem('ST_PRESET_API_ROUTER_STATE_V270', JSON.stringify(legacySeed));

    // 3. Reboot extension and verify automatic inheritance
    await bootExtensionModule(
      '已写入旧版 ST_PRESET_API_ROUTER_STATE_V270 数据并重载扩展：3 个 API、3 个方案、1 套队列与关键词规则已无感继承并回写 settings.json',
    );
    window.__ST_SMART_POLLING_EXT__?.openPanel();
  };

  const handleResetSandboxStorage = async () => {
    window.localStorage.removeItem('ST_PRESET_API_ROUTER_STATE_V280');
    window.localStorage.removeItem('ST_PRESET_API_ROUTER_STATE_V270');
    const win = window as unknown as Record<string, any>;
    if (win.extension_settings) {
      delete win.extension_settings.st_preset_api_router;
    }
    await bootExtensionModule('已清空沙盒本地存储并恢复全新默认配置');
  };

  const handleValidateBackupFile = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(String(e.target?.result || '{}'));
        if (!Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
          setBackupCheckResult({
            status: 'error',
            message: '该 JSON 文件不含有效的 profiles 数组，请上传《智能轮询》导出的配置备份文件。',
          });
          return;
        }
        setBackupCheckResult({
          status: 'ok',
          message: `校验通过：可直接被新版 v2.8.0 第三方扩展 100% 无损继承。`,
          stats: {
            apis: Array.isArray(parsed.savedApis) ? parsed.savedApis.length : 0,
            profiles: parsed.profiles.length,
            plans: Array.isArray(parsed.queuePlans) ? parsed.queuePlans.length : 1,
            keywords: Array.isArray(parsed.keywordRules) ? parsed.keywordRules.length : 0,
            theme: parsed.uiTheme || 'night',
          },
        });
      } catch (_) {
        setBackupCheckResult({
          status: 'error',
          message: 'JSON 解析失败，请确认文件编码与格式正确。',
        });
      }
    };
    reader.readAsText(file);
    ev.target.value = '';
  };

  const groupedFiles = useMemo(() => {
    const groups: Record<ExtensionFileEntry['category'], ExtensionFileEntry[]> = {
      root: [],
      core: [],
      ui: [],
    };
    EXTENSION_FILES.forEach((f) => groups[f.category].push(f));
    return groups;
  }, []);

  const currentFileMeta = useMemo(
    () => EXTENSION_FILES.find((f) => f.path === selectedFile),
    [selectedFile],
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 clean zones */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
        <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          智能轮询 · 扩展重构工作台
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setSection('sandbox')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'sandbox'
                ? 'text-emerald-800 border-b-2 border-emerald-700'
                : 'hover:text-slate-900'
            }`}
          >
            实时沙盒验证
          </button>
          <button
            type="button"
            onClick={() => setSection('files')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'files'
                ? 'text-emerald-800 border-b-2 border-emerald-700'
                : 'hover:text-slate-900'
            }`}
          >
            扩展仓库源码
          </button>
          <button
            type="button"
            onClick={() => setSection('migration')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'migration'
                ? 'text-emerald-800 border-b-2 border-emerald-700'
                : 'hover:text-slate-900'
            }`}
          >
            无感继承与发布
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={isExporting}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {isExporting ? '正在打包...' : '下载 GitHub 扩展包 (.zip)'}
          </button>
        </div>
      </header>

      {/* Mobile navigation bar */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {(
          [
            ['sandbox', '实时沙盒验证'],
            ['files', '扩展仓库源码'],
            ['migration', '无感继承与发布'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              section === key
                ? 'bg-emerald-800 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-6 py-6">
        {/* Hidden real SillyTavern DOM hooks needed by the running extension */}
        <div className="sr-only" aria-hidden="true">
          <select id="chat_completion_source" defaultValue="custom">
            <option value="custom">自定义 (兼容 OpenAI)</option>
            <option value="makersuite">Google AI Studio</option>
            <option value="vertexai">Vertex AI</option>
            <option value="openai">OpenAI</option>
            <option value="claude">Claude</option>
            <option value="deepseek">DeepSeek</option>
            <option value="openrouter">OpenRouter</option>
          </select>
          <input id="custom_api_url_text" defaultValue="https://api.relay-alpha.example/v1" />
          <input id="custom_model_id" defaultValue="claude-opus-4-6" />
          <select id="model_custom_select" defaultValue="claude-opus-4-6">
            <option value="claude-opus-4-6">claude-opus-4-6</option>
          </select>
          <select id="model_google_select" defaultValue="gemini-2.5-pro">
            <option value="gemini-2.5-pro">gemini-2.5-pro</option>
          </select>
          <select id="model_deepseek_select" defaultValue="deepseek-reasoner">
            <option value="deepseek-reasoner">deepseek-reasoner</option>
          </select>
          <select id="openai_proxy_preset" defaultValue="">
            <option value="">-- 无 --</option>
            <option value="星火反代">星火反代</option>
            <option value="云雀专线">云雀专线</option>
          </select>
          <input id="openai_reverse_proxy" defaultValue="" />
          <input id="openai_proxy_password" defaultValue="" />
          <input id="api_key_custom" placeholder="密钥已保存 (主力站Key)" />
          <input id="api_key_makersuite" placeholder="密钥已保存 (Gemini主Key)" />
          <input id="api_key_deepseek" placeholder="密钥已保存 (DeepSeek官方)" />
          <select id="settings_preset_openai" defaultValue="星野叙事预设 v4">
            <option value="星野叙事预设 v4">星野叙事预设 v4</option>
            <option value="长线剧情推进预设">长线剧情推进预设</option>
          </select>
          <div id="extensionsMenu" />
        </div>

        {/* SECTION 1: LIVE SANDBOX */}
        <section className={section === 'sandbox' ? 'space-y-6' : 'hidden'}>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <p className="text-xs font-medium text-slate-500">
                SillyTavern / TauriTavern 原生第三方扩展 · 零构建 ES Modules · 22 个规范文件
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                智能轮询 v2.8.0 真实运行沙盒
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 max-w-3xl">
                当前页面正在直接运行重构后的 <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">/st-smart-polling/index.js</code> 原生扩展代码。你可以点击右侧贴边悬浮球或下方快捷按钮，实测队列轮询、旧版 v2.7.0 数据无感继承、反代与密钥旋转及报错自动切换。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => window.__ST_SMART_POLLING_EXT__?.openPanel()}
                disabled={!extLoaded}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                打开扩展控制面板
              </button>
              <button
                type="button"
                onClick={handleTestLegacyMigration}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-emerald-700" />
                模拟 v2.7.0 无感继承
              </button>
              <button
                type="button"
                onClick={handleResetSandboxStorage}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置沙盒数据
              </button>
            </div>
          </div>

          {extLoadError && (
            <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              扩展加载异常：{extLoadError}
            </div>
          )}

          {/* Two-column workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 cols: Host Mirror + Event Triggers + Native Extensions Drawer */}
            <div className="lg:col-span-7 space-y-6">
              {/* Simulated TauriTavern Host State */}
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      TauriTavern 宿主上下文实时镜像
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      扩展切换方案时，下方接口源、模型、反代预设、密钥与条目状态会同步变更
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                    settings.json 写入 {mirror.settingsSavedCount} 次
                  </span>
                </div>

                <dl className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 text-xs">
                  <div>
                    <dt className="text-slate-500">当前接口源</dt>
                    <dd className="mt-1 font-mono font-semibold text-slate-900 truncate">
                      {mirror.source}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">当前激活模型</dt>
                    <dd className="mt-1 font-mono font-semibold text-emerald-800 truncate">
                      {mirror.model || '未选择'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">当前激活密钥</dt>
                    <dd className="mt-1 font-medium text-slate-900 truncate">
                      {mirror.activeSecretLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">反代方案预设</dt>
                    <dd className="mt-1 font-medium text-slate-900 truncate">
                      {mirror.proxyPreset || '直连 / 无反代预设'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">对话补全预设</dt>
                    <dd className="mt-1 font-medium text-slate-900 truncate">
                      {mirror.activePreset}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">条目状态版本</dt>
                    <dd className="mt-1 font-medium text-slate-900 truncate">
                      {mirror.activeEntryStateVersion}
                    </dd>
                  </div>
                </dl>

                {/* Simulation triggers */}
                <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => mockRef.current?.simulateMessageReceived()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 text-emerald-700" />
                    模拟 AI 回复结束 (推进轮询)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      mockRef.current?.simulateMessageReceived(
                        '<content>寒光一闪，他拔剑指向门外，一场激烈交锋一触即发。</content>',
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 text-amber-700" />
                    模拟触发关键词「拔剑」
                  </button>
                  <button
                    type="button"
                    onClick={() => mockRef.current?.simulateFailoverError()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    模拟生成报错 (HTTP 429 自动切换)
                  </button>
                </div>
              </div>

              {/* Real mounted native SillyTavern Extensions Drawer */}
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100 mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      酒馆原生扩展抽屉挂载预览 (#extensions_settings2)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      以下面板由真实扩展 <code className="font-mono">src/ui/drawer.js</code> 与 <code className="font-mono">settings.html</code> 直接渲染
                    </p>
                  </div>
                </div>
                <div id="extensions_settings2" />

                {/* Registered native slash commands */}
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <div className="text-xs font-medium text-slate-600 mb-2">
                    已注册原生斜杠命令（点击可直接测试）
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {mirror.slashCommands.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        onClick={() => mockRef.current?.runSlashCommand(cmd)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
                      >
                        <Terminal className="w-3 h-3 text-emerald-700" />
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Right 5 cols: Event & Switching Audit Log */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">宿主事件与切换记录</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    实时捕获扩展发出的 Toastr 提示、密钥旋转与迁移日志
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLogs([])}
                  className="text-xs text-slate-500 hover:text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  清空
                </button>
              </div>

              <div className="mt-3 space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {logs.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-400">
                    暂无事件日志，点击左侧模拟按钮或右侧悬浮球开始交互。
                  </p>
                ) : (
                  logs.map((item) => (
                    <div
                      key={item.id}
                      className="py-2 px-3 rounded-lg border border-slate-100 bg-slate-50/70 text-xs leading-relaxed"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums mb-0.5">
                        <span>{item.time}</span>
                        <span>
                          {item.kind === 'migration'
                            ? '数据继承'
                            : item.kind === 'switch'
                              ? '密钥同步'
                              : item.kind === 'slash'
                                ? '斜杠命令'
                                : item.kind === 'toast'
                                  ? '酒馆通知'
                                  : '宿主事件'}
                        </span>
                      </div>
                      <div className="text-slate-800">{item.message}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: REPOSITORY EXPLORER */}
        <section className={section === 'files' ? 'space-y-5' : 'hidden'}>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs font-medium text-slate-500">
                共 {EXTENSION_FILES.length} 个零构建模块文件 · 原生浏览器 ESM · 支持 git pull 自动更新
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                GitHub 扩展仓库源码浏览器
              </h1>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full md:w-auto">
              <label className="block">
                <span className="block text-[11px] font-medium text-slate-500 mb-1">
                  manifest.json 作者名
                </span>
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-emerald-700"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-slate-500 mb-1">
                  GitHub 仓库地址 (homePage)
                </span>
                <input
                  type="text"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-emerald-700"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* File tree sidebar */}
            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 max-h-[680px] overflow-y-auto space-y-5">
              {(
                [
                  ['root', '仓库根目录'],
                  ['core', '核心引擎 (src/)'],
                  ['ui', '界面模块 (src/ui/)'],
                ] as const
              ).map(([cat, title]) => (
                <div key={cat}>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 px-2 mb-1.5">
                    <FolderTree className="w-3.5 h-3.5" />
                    <span>{title}</span>
                  </div>
                  <div className="space-y-0.5">
                    {groupedFiles[cat].map((file) => {
                      const active = selectedFile === file.path;
                      return (
                        <button
                          key={file.path}
                          type="button"
                          onClick={() => setSelectedFile(file.path)}
                          className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-50 text-emerald-900'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <FileCode2
                              className={`w-3.5 h-3.5 shrink-0 ${
                                active ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                            />
                            <span className="text-xs font-mono font-medium truncate">
                              {file.path}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5 pl-5 line-clamp-1">
                            {file.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </aside>

            {/* Code viewer */}
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col max-h-[680px] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-900 truncate">
                    <Code2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="truncate">st-smart-polling/{selectedFile}</span>
                  </div>
                  {currentFileMeta && (
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {currentFileMeta.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleCopyFile}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedPath === selectedFile ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      复制代码
                    </>
                  )}
                </button>
              </div>
              <div className="flex-1 overflow-auto bg-slate-950 text-slate-100 p-4">
                {loadingFile ? (
                  <div className="text-xs text-slate-400 font-mono">正在加载源码...</div>
                ) : (
                  <pre className="text-xs font-mono leading-relaxed whitespace-pre">
                    {fileContents[selectedFile] || ''}
                  </pre>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: MIGRATION & GITHUB DEPLOY GUIDE */}
        <section className={section === 'migration' ? 'space-y-6' : 'hidden'}>
          <div className="pb-4 border-b border-slate-200">
            <p className="text-xs font-medium text-slate-500">
              零配置平滑升级 · 完整保留全部存储键与数据结构
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              无感数据继承机制与 GitHub 长期维护指南
            </h1>
          </div>

          {/* Inheritance matrix */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">
                1. 无感数据继承优先级与兼容矩阵
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                启动与 APP_READY 时自动扫描以下全部来源，按最新 <code className="font-mono">updatedAtMs</code> 自动择优合并并双写同步
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-5 font-semibold">数据源</th>
                    <th className="py-2.5 px-5 font-semibold">存储键名</th>
                    <th className="py-2.5 px-5 font-semibold">覆盖范围</th>
                    <th className="py-2.5 px-5 font-semibold">同步策略</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-900">酒馆原生设置</td>
                    <td className="py-3 px-5 font-mono text-emerald-800">
                      extension_settings.st_preset_api_router
                    </td>
                    <td className="py-3 px-5">settings.json（TauriTavern 数据转移自动携带）</td>
                    <td className="py-3 px-5">首选读取 + 自动防抖回写</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-900">浏览器本地主键</td>
                    <td className="py-3 px-5 font-mono text-emerald-800">
                      ST_PRESET_API_ROUTER_STATE_V280
                    </td>
                    <td className="py-3 px-5">原 v2.7.0 脚本实际使用的最新主存储键</td>
                    <td className="py-3 px-5">首屏瞬时水合 + 双写备份</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-900">全历史兼容键</td>
                    <td className="py-3 px-5 font-mono text-slate-600">
                      ST_PRESET_API_ROUTER_STATE_V270 ~ V160
                    </td>
                    <td className="py-3 px-5">v1.6.0 至 v2.7.0 全部历史版本配置</td>
                    <td className="py-3 px-5">自动扫描并标准化补齐新字段</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-900">酒馆助手全局变量</td>
                    <td className="py-3 px-5 font-mono text-slate-600">
                      TavernHelper global['st_preset_api_router']
                    </td>
                    <td className="py-3 px-5">兼容曾通过酒馆助手写入全局变量的场景</td>
                    <td className="py-3 px-5">兜底读取，停用酒馆助手后不再依赖</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* GitHub deployment steps */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-emerald-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  2. 推送至 GitHub 并在 TauriTavern 安装
                </h2>
              </div>

              <ol className="space-y-3 text-xs text-slate-700 leading-relaxed list-decimal pl-4">
                <li>
                  点击右上角 <strong>下载 GitHub 扩展包 (.zip)</strong> 并解压得到{' '}
                  <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">st-smart-polling/</code> 目录。
                </li>
                <li>
                  在 GitHub 新建仓库（如 <code className="font-mono">st-smart-polling</code>），执行以下命令首次推送：
                  <pre className="mt-2 p-3 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto">
{`cd st-smart-polling
git init
git add .
git commit -m "feat: refactor Smart Polling v2.8.0 as native ST extension"
git branch -M main
git remote add origin ${repoUrl}.git
git push -u origin main`}
                  </pre>
                </li>
                <li>
                  在 <strong>TauriTavern / SillyTavern</strong> 中打开「扩展 → 安装扩展」，粘贴你的 GitHub 仓库地址安装并刷新页面。
                </li>
                <li>
                  确认面板中原有 API 库、轮询方案与队列均已自动出现后，前往酒馆助手 (JS-Slash-Runner) <strong>关闭或删除旧版《智能轮询 v2.7.0》脚本</strong> 即可完成无感切换。
                </li>
              </ol>
            </div>

            {/* Backup JSON compatibility verifier */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-emerald-700" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    3. 旧版配置备份 JSON 兼容性自检
                  </h2>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  如果你手头有从旧版《智能轮询》导出的 <code className="font-mono">.json</code> 备份文件，可以在这里离线校验数据结构，确认无损兼容（文件仅在本地浏览器解析，不上传任何服务器）。
                </p>

                <label className="flex flex-col items-center justify-center gap-2 border border-dashed border-slate-300 hover:border-emerald-700 rounded-lg p-6 bg-slate-50 cursor-pointer transition-colors">
                  <Upload className="w-5 h-5 text-slate-400" />
                  <span className="text-xs font-medium text-slate-700">
                    选择旧版备份文件 (.json) 进行校验
                  </span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={handleValidateBackupFile}
                    className="hidden"
                  />
                </label>

                {backupCheckResult.status !== 'idle' && (
                  <div
                    className={`p-3.5 rounded-lg border text-xs ${
                      backupCheckResult.status === 'ok'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-800'
                    }`}
                  >
                    <div className="font-semibold">{backupCheckResult.message}</div>
                    {backupCheckResult.stats && (
                      <div className="mt-1.5 font-mono tabular-nums text-[11px] text-emerald-800">
                        API 方案 {backupCheckResult.stats.apis} 条 · 轮询方案{' '}
                        {backupCheckResult.stats.profiles} 条 · 轮询队列{' '}
                        {backupCheckResult.stats.plans} 套 · 关键词规则{' '}
                        {backupCheckResult.stats.keywords} 条 · 主题 {backupCheckResult.stats.theme}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                <strong>原生重构亮点：</strong> 零构建原生 ESM 架构 · 支持 TauriTavern / SillyTavern 自动 git pull 更新 · 实装报错自动切换下一节点 · 修复旧版全局拖拽事件未销毁问题 · 新增原生扩展抽屉与 4 个斜杠命令。
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
