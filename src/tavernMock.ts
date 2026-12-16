/**
 * 浏览器内 TauriTavern / SillyTavern 宿主环境模拟器
 * 用于直接运行并验证真实的 /st-smart-polling/index.js 原生扩展代码
 */

export interface HostLogEntry {
  id: string;
  time: string;
  kind: 'event' | 'switch' | 'toast' | 'migration' | 'slash';
  message: string;
}

export interface HostMirrorState {
  source: string;
  model: string;
  customUrl: string;
  proxyPreset: string;
  reverseProxy: string;
  activeSecretLabel: string;
  activePreset: string;
  activeEntryStateVersion: string;
  slashCommands: string[];
  settingsSavedCount: number;
}

type ListenerFn = (...args: unknown[]) => void;

class SimpleEventEmitter {
  private map = new Map<string, Set<ListenerFn>>();

  on(event: string, fn: ListenerFn) {
    if (!this.map.has(event)) this.map.set(event, new Set());
    this.map.get(event)!.add(fn);
  }

  removeListener(event: string, fn: ListenerFn) {
    this.map.get(event)?.delete(fn);
  }

  emit(event: string, ...args: unknown[]) {
    const set = this.map.get(event);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn(...args);
      } catch (e) {
        console.error('[TavernMock] Event error:', e);
      }
    });
  }
}

export function createLegacyV270SeedPayload() {
  const now = Date.now() - 60_000;
  return {
    updatedAtMs: now,
    uiTheme: 'night',
    pollingEnabled: false,
    presetOnlyMode: false,
    notifyOnSwitch: true,
    failoverEnabled: true,
    currentQueueIndex: 0,
    currentStepInNode: 0,
    totalSwitchesCount: 18,
    activeQueuePlanId: 'qplan_legacy_rp',
    floatingBall: {
      enabled: true,
      size: 42,
      opacity: 0.94,
      customImage: '',
      dockSide: 'right',
      topPercent: 42,
    },
    apiGroups: ['GEMINI', 'Claude', '国模'],
    savedApis: [
      {
        id: 'api_legacy_claude',
        name: '主力站 / claude-opus-4-6',
        group: 'Claude',
        source: 'custom',
        sourceLabel: '自定义 (兼容 OpenAI)',
        model: 'claude-opus-4-6',
        customUrl: 'https://api.relay-alpha.example/v1',
        proxyPreset: '',
        reverseProxy: '',
        proxyPassword: '',
        hasProxyConfig: true,
        vertexAuthMode: 'express',
        vertexRegion: 'us-central1',
        vertexProjectId: '',
        secretId: 'sec_custom_1',
        secretLabel: '主力站Key',
        updatedAt: '旧版 v2.7.0',
      },
      {
        id: 'api_legacy_gemini',
        name: 'AI Studio·星火反代 / gemini-2.5-pro',
        group: 'GEMINI',
        source: 'makersuite',
        sourceLabel: 'Google AI Studio',
        model: 'gemini-2.5-pro',
        customUrl: 'https://proxy.gemini-hub.example/v1beta',
        proxyPreset: '星火反代',
        reverseProxy: 'https://proxy.gemini-hub.example/v1beta',
        proxyPassword: '',
        hasProxyConfig: true,
        vertexAuthMode: 'express',
        vertexRegion: 'us-central1',
        vertexProjectId: '',
        secretId: 'sec_google_1',
        secretLabel: 'Gemini主Key',
        updatedAt: '旧版 v2.7.0',
      },
      {
        id: 'api_legacy_ds',
        name: 'DeepSeek / deepseek-reasoner',
        group: '国模',
        source: 'deepseek',
        sourceLabel: 'DeepSeek',
        model: 'deepseek-reasoner',
        customUrl: '',
        proxyPreset: '',
        reverseProxy: '',
        proxyPassword: '',
        hasProxyConfig: true,
        vertexAuthMode: 'express',
        vertexRegion: 'us-central1',
        vertexProjectId: '',
        secretId: 'sec_ds_1',
        secretLabel: 'DeepSeek官方',
        updatedAt: '旧版 v2.7.0',
      },
    ],
    profiles: [
      {
        id: 'prof_legacy_1',
        name: '细腻拉扯主力 (Opus)',
        savedApiId: 'api_legacy_claude',
        presetName: '星野叙事预设 v4',
        entryStateVersionId: 'ver_emotion',
        entryStateVersionName: '细腻情感版',
        description: '文笔细腻，擅长微表情、潜台词与情感升温',
      },
      {
        id: 'prof_legacy_2',
        name: '剧情破局推进 (Gemini)',
        savedApiId: 'api_legacy_gemini',
        presetName: '长线剧情推进预设',
        entryStateVersionId: 'ver_plot',
        entryStateVersionName: '强冲突破局版',
        description: '逻辑严密，擅长打破心理水文、推进新事件',
      },
      {
        id: 'prof_legacy_3',
        name: '犀利对白冲突 (DeepSeek)',
        savedApiId: 'api_legacy_ds',
        presetName: '星野叙事预设 v4',
        entryStateVersionId: 'ver_dialogue',
        entryStateVersionName: '高密对白版',
        description: '中文张力强，适合激烈争执与快节奏对白交锋',
      },
    ],
    queuePlans: [
      {
        id: 'qplan_legacy_rp',
        name: '日常长线 2+1 轮询队列',
        items: [
          { id: 'q_l1', profileId: 'prof_legacy_1', repeatCount: 2, enabled: true },
          { id: 'q_l2', profileId: 'prof_legacy_2', repeatCount: 1, enabled: true },
          { id: 'q_l3', profileId: 'prof_legacy_3', repeatCount: 1, enabled: true },
        ],
      },
    ],
    queue: [
      { id: 'q_l1', profileId: 'prof_legacy_1', repeatCount: 2, enabled: true },
      { id: 'q_l2', profileId: 'prof_legacy_2', repeatCount: 1, enabled: true },
      { id: 'q_l3', profileId: 'prof_legacy_3', repeatCount: 1, enabled: true },
    ],
    keywordRules: [
      {
        id: 'kw_legacy_1',
        pattern: '拔剑|交锋|争执|冲突',
        targetProfileId: 'prof_legacy_3',
        enabled: true,
      },
    ],
  };
}

export function installTavernHostMock(
  onLog: (entry: HostLogEntry) => void,
  onMirrorUpdate: (mirror: HostMirrorState) => void,
) {
  const win = window as unknown as Record<string, any>;
  const emitter = new SimpleEventEmitter();
  let settingsSavedCount = 0;
  const slashCommands = new Map<string, any>();

  const pushLog = (kind: HostLogEntry['kind'], message: string) => {
    onLog({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      time: new Date().toLocaleTimeString(),
      kind,
      message,
    });
  };

  const presetsData: Record<string, any> = {
    '星野叙事预设 v4': {
      prompts: [
        { identifier: 'p_main', name: '核心叙事指令' },
        { identifier: 'p_emotion', name: '微表情与潜台词增强' },
        { identifier: 'p_dialogue', name: '高密度对白节奏' },
        { identifier: 'p_anti_repeat', name: '反复读句式约束' },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'p_main', enabled: true },
            { identifier: 'p_emotion', enabled: true },
            { identifier: 'p_dialogue', enabled: false },
            { identifier: 'p_anti_repeat', enabled: true },
          ],
        },
      ],
      extensions: {
        entryStates: {
          currentVersion: 'ver_emotion',
          versions: [
            {
              id: 'ver_emotion',
              name: '细腻情感版',
              states: { p_main: true, p_emotion: true, p_dialogue: false, p_anti_repeat: true },
            },
            {
              id: 'ver_dialogue',
              name: '高密对白版',
              states: { p_main: true, p_emotion: false, p_dialogue: true, p_anti_repeat: true },
            },
          ],
        },
      },
    },
    长线剧情推进预设: {
      prompts: [
        { identifier: 'p_world', name: '世界观连贯性' },
        { identifier: 'p_conflict', name: '新事件与冲突推进' },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'p_world', enabled: true },
            { identifier: 'p_conflict', enabled: true },
          ],
        },
      ],
      extensions: {
        entryStates: {
          currentVersion: 'ver_plot',
          versions: [
            {
              id: 'ver_plot',
              name: '强冲突破局版',
              states: { p_world: true, p_conflict: true },
            },
          ],
        },
      },
    },
  };

  const oaiSettings: Record<string, any> = {
    chat_completion_source: 'custom',
    custom_url: 'https://api.relay-alpha.example/v1',
    custom_model_id: 'claude-opus-4-6',
    custom_model: 'claude-opus-4-6',
    google_model: 'gemini-2.5-pro',
    deepseek_model: 'deepseek-reasoner',
    proxy_preset: '',
    reverse_proxy: '',
    proxy_password: '',
    proxies: [
      { name: '星火反代', url: 'https://proxy.gemini-hub.example/v1beta', password: '' },
      { name: '云雀专线', url: 'https://proxy.lark-node.example/v1', password: '' },
    ],
  };

  const secretState: Record<string, Array<{ id: string; label: string; active: boolean }>> = {
    api_key_custom: [
      { id: 'sec_custom_1', label: '主力站Key', active: true },
      { id: 'sec_custom_2', label: '备用中转Key', active: false },
    ],
    api_key_makersuite: [
      { id: 'sec_google_1', label: 'Gemini主Key', active: true },
    ],
    api_key_deepseek: [
      { id: 'sec_ds_1', label: 'DeepSeek官方', active: true },
    ],
  };

  const extensionSettings: Record<string, any> = {};

  const chatMessages = [
    {
      name: 'User',
      is_user: true,
      mes: '你刚才为什么没有把那封信交给她？窗外的雨已经越下越大了。',
    },
    {
      name: '林雾',
      is_user: false,
      mes:
        '<think>分析当前雨夜压抑氛围，先描写微表情再给对白。</think>\n' +
        '<status>时间：雨夜 | 情绪：克制 | 好感：68</status>\n' +
        '<content>窗玻璃上的雨痕顺着昏黄路灯的光斜斜滑落。林雾指节抵着桌沿，沉默了足足三秒，才把那张折痕很深的信纸推回灯光边缘。\n\n“如果她今晚看了这封信，明天一早就会离开港口。”她抬眼看向你，声音放得很轻，“你确定现在是把真相摊开的时候吗？”</content>',
    },
  ];

  const getActiveSecretLabel = () => {
    const src = oaiSettings.chat_completion_source || 'custom';
    const keyName = `api_key_${src}`;
    const list = secretState[keyName] || [];
    const active = list.find((s) => s.active) || list[0];
    return active ? active.label : '未绑定';
  };

  const emitMirror = () => {
    const presetSel = document.getElementById('settings_preset_openai') as HTMLSelectElement | null;
    const activePreset = presetSel ? presetSel.value : '星野叙事预设 v4';
    const pObj = presetsData[activePreset];
    const esVerId = pObj?.extensions?.entryStates?.currentVersion || '';
    const esVer = pObj?.extensions?.entryStates?.versions?.find((v: any) => v.id === esVerId);

    const src = oaiSettings.chat_completion_source || 'custom';
    const model =
      src === 'custom'
        ? oaiSettings.custom_model_id
        : src === 'makersuite'
          ? oaiSettings.google_model
          : src === 'deepseek'
            ? oaiSettings.deepseek_model
            : oaiSettings.openai_model || '';

    onMirrorUpdate({
      source: src,
      model,
      customUrl: oaiSettings.custom_url || '',
      proxyPreset: oaiSettings.proxy_preset || '',
      reverseProxy: oaiSettings.reverse_proxy || '',
      activeSecretLabel: getActiveSecretLabel(),
      activePreset,
      activeEntryStateVersion: esVer ? esVer.name : '默认状态',
      slashCommands: Array.from(slashCommands.keys()).map((k) => `/${k}`),
      settingsSavedCount,
    });
  };

  const presetManager = {
    getSelectedPresetName: () => {
      const sel = document.getElementById('settings_preset_openai') as HTMLSelectElement | null;
      return sel ? sel.value : '星野叙事预设 v4';
    },
    getCompletionPresetByName: (name: string) => presetsData[name] || null,
    getPresetSettings: (name: string) => presetsData[name] || null,
    getPresetList: () => ({
      presets: Object.values(presetsData),
      preset_names: Object.keys(presetsData).reduce<Record<string, number>>((acc, k, idx) => {
        acc[k] = idx;
        return acc;
      }, {}),
      settings: presetsData[presetManager.getSelectedPresetName()],
    }),
    savePreset: async (name: string, data: any) => {
      presetsData[name] = data;
      emitMirror();
    },
  };

  const ctx = {
    extensionSettings,
    chatCompletionSettings: oaiSettings,
    oai_settings: oaiSettings,
    secret_state: secretState,
    chat: chatMessages,
    name1: '旅人',
    name2: '林雾',
    characterId: 0,
    characters: [
      {
        name: '林雾',
        personality: '冷静克制、言辞留白、外表疏离但重视承诺',
        scenario: '雨夜旧港口档案馆，两人围绕一封未寄出的密信展开试探',
        description: '林雾曾在旧港务局担任档案修复师，习惯用细微动作掩饰情绪波动。',
      },
    ],
    eventSource: emitter,
    eventTypes: {
      APP_READY: 'app_ready',
      MESSAGE_RECEIVED: 'message_received',
      SETTINGS_UPDATED: 'settings_updated',
    },
    event_types: {
      APP_READY: 'app_ready',
      MESSAGE_RECEIVED: 'message_received',
      SETTINGS_UPDATED: 'settings_updated',
    },
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    saveSettingsDebounced: () => {
      settingsSavedCount += 1;
      emitMirror();
    },
    getPresetManager: () => presetManager,
    executeSlashCommandsWithOptions: async (cmd: string) => {
      pushLog('slash', `宿主执行斜杠命令：${cmd}`);
      return '';
    },
    SlashCommand: {
      fromProps: (props: any) => props,
    },
    SlashCommandParser: {
      commands: Object.fromEntries(slashCommands.entries()),
      addCommandObject: (cmdObj: any) => {
        slashCommands.set(cmdObj.name, cmdObj);
        ctx.SlashCommandParser.commands[cmdObj.name] = cmdObj;
        emitMirror();
      },
    },
  };

  win.extension_settings = extensionSettings;
  win.secret_state = secretState;
  win.SillyTavern = {
    getContext: () => ctx,
  };
  win.toastr = {
    info: (msg: string, title?: string) => pushLog('toast', `${title ? `${title} — ` : ''}${msg}`),
    success: (msg: string, title?: string) => pushLog('toast', `${title ? `${title} — ` : ''}${msg}`),
    warning: (msg: string, title?: string) => pushLog('toast', `${title ? `${title} — ` : ''}${msg}`),
    error: (msg: string, title?: string) => pushLog('toast', `${title ? `${title} — ` : ''}${msg}`),
  };

  // 拦截模拟的酒馆 Secrets API 和失败生成接口
  const nativeFetch = window.fetch.bind(window);
  const mockFetch: typeof window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
    if (url.endsWith('/api/secrets/read')) {
      return new Response(JSON.stringify(secretState), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/api/secrets/rotate')) {
      try {
        const body = JSON.parse(String(init?.body || '{}'));
        const list = secretState[body.key];
        if (Array.isArray(list)) {
          list.forEach((item) => {
            item.active = item.id === body.id;
          });
          const active = list.find((item) => item.active);
          pushLog('switch', `密钥已旋转 → ${body.key}: ${active ? active.label : body.id}`);
          emitMirror();
        }
      } catch (_) {}
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/backends/chat-completions/generate')) {
      return new Response(JSON.stringify({ error: 'Rate limit exceeded (429)' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return nativeFetch(input, init);
  };
  window.fetch = mockFetch;

  emitMirror();

  return {
    ctx,
    emitter,
    emitMirror,
    pushLog,
    runSlashCommand: async (name: string) => {
      const clean = name.replace(/^\//, '');
      const cmd = slashCommands.get(clean);
      if (cmd && typeof cmd.callback === 'function') {
        pushLog('slash', `执行原生斜杠命令 /${clean}`);
        await cmd.callback();
        emitMirror();
      }
    },
    simulateMessageReceived: (content?: string) => {
      const text =
        content ||
        '<think>推演下一幕剧情转折。</think><content>巷口忽然传来急促的脚步声，林雾抬手按住桌上的信封，神色瞬间沉了下来。“来不及解释了，先从后门走。”</content>';
      chatMessages.push({ name: '林雾', is_user: false, mes: text });
      pushLog('event', '触发 MESSAGE_RECEIVED（角色回复结束）');
      emitter.emit('message_received', chatMessages.length - 1);
      setTimeout(emitMirror, 120);
    },
    simulateFailoverError: async () => {
      pushLog('event', '模拟生成接口返回 HTTP 429 限流错误');
      await window.fetch('/api/backends/chat-completions/generate', { method: 'POST' });
      setTimeout(emitMirror, 120);
    },
    cleanup: () => {
      if (window.fetch === mockFetch) {
        window.fetch = nativeFetch;
      }
    },
  };
}
