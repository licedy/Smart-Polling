/**
 * 智能轮询 (Smart Polling) 核心常量、默认值与内置裁判方案
 * 保持与原酒馆助手脚本 v1.6.0 ~ v2.7.0 / v2.8.0 全部存储键完全一致，实现零配置无感数据继承。
 */

export const EXTENSION_NAME = 'st-smart-polling';
export const DISPLAY_NAME = '智能轮询';
export const SCRIPT_ID = 'st-preset-api-router-v1';
export const VERSION = '2.8.0';

/**
 * 与原脚本保持完全一致的持久化键名，确保直接继承 settings.json 与 localStorage 全部数据
 */
export const STORAGE_KEY = 'ST_PRESET_API_ROUTER_STATE_V280';
export const EXT_SETTINGS_KEY = 'st_preset_api_router';
export const LEGACY_KEYS = [
  'ST_PRESET_API_ROUTER_STATE_V270',
  'ST_PRESET_API_ROUTER_STATE_V260',
  'ST_PRESET_API_ROUTER_STATE_V250',
  'ST_PRESET_API_ROUTER_STATE_V240',
  'ST_PRESET_API_ROUTER_STATE_V230',
  'ST_PRESET_API_ROUTER_STATE_V220',
  'ST_PRESET_API_ROUTER_STATE_V210',
  'ST_PRESET_API_ROUTER_STATE_V200',
  'ST_PRESET_API_ROUTER_STATE_V170',
  'ST_PRESET_API_ROUTER_STATE_V160',
];

export const SOURCE_LABELS = {
  custom: '自定义',
  vertexai: 'Vertex AI',
  makersuite: 'AI Studio',
  openai: 'OpenAI',
  claude: 'Claude',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
};

export const SOURCE_MODEL_SELECTORS = {
  custom: '#model_custom_select',
  vertexai: '#model_vertexai_select',
  makersuite: '#model_google_select',
  openai: '#model_openai_select',
  claude: '#model_claude_select',
  deepseek: '#model_deepseek_select',
  openrouter: '#model_openrouter_select',
};

export const SOURCE_KEY_INPUT_SELECTORS = {
  custom: '#api_key_custom',
  vertexai: '#api_key_vertexai',
  makersuite: '#api_key_makersuite',
  openai: '#api_key_openai',
  claude: '#api_key_claude',
  deepseek: '#api_key_deepseek',
  openrouter: '#api_key_openrouter',
};

export const DEFAULT_INJECT_RULES = {
  textFilterMode: 'extract',
  extractContentTags: 'content, story, main, narration, 正文, 剧情',
  extractFallbackToClean: true,
  stripThinkTags: 'think, thinking, thought, 思考, 思维链',
  stripHtmlTags: true,
  perMessageCharLimit: 900,
  headSampleRatio: 36,
  dialogueLowThreshold: 15,
  dialogueHighThreshold: 65,
  dialogueMinChars: 250,
  repetitionThreshold: 18,
  ngramLength: 5,
  lowDialogueTemplate:
    '⚠️ 最新回复对白占比偏低({{ratio}}%，低于阈值{{min}}%)，存在纯心理活动/环境描写原地打转倾向',
  highDialogueTemplate:
    '💬 当前以密集对白交锋为主(对白占{{ratio}}%，高于{{max}}%)，可留意环境氛围与神态细节补充',
  normalDialogueTemplate: '✅ 叙事与对白比例均衡(对白占{{ratio}}%)',
  highRepetitionTemplate:
    '⚠️ 最近两轮句式/词汇复读率偏高({{ratio}}%，高于阈值{{max}}%，高频重复：{{phrases}})，建议切换不同模型或预设打破套路',
  normalRepetitionTemplate: '✅ 词汇新鲜度良好(两轮复读率{{ratio}}%)',
  charCardMaxChars: 450,
  judgeHistoryCount: 2,
  injectModelPrior: true,
  injectEntryStateNames: true,
};

export const DEFAULT_JUDGE_SCHEMES = [
  {
    id: 'judge_comprehensive',
    name: '① 资深总导演：全维剧情与文风诊断（推荐）',
    apiUrl: '',
    apiKey: '',
    model: '',
    availableModels: [],
    mode: 'every_n_turns',
    judgeIntervalTurns: 3,
    minTurnsBeforeSwitch: 1,
    maxTurnsSameProfile: 0,
    temperature: 0.2,
    contextMessagesCount: 4,
    perMessageCharLimit: 900,
    readCharCard: true,
    analyzeTextVitals: true,
    systemPrompt:
      '你是一位资深的互动小说与角色扮演总导演。请结合【角色与场景设定】、【客观文本体征指标】、【最近对话上下文（含首尾关键段落）】以及【历史裁判轨迹】，深度诊断当前剧情的阶段特征与潜在问题，并从当前队列的【候选方案池】中选出最契合下一轮回复的方案。\n\n' +
      '【当前激活方案】：{{current_profile}}（模型：{{current_model}} | 预设：{{current_preset}} | 已连续使用：{{turns_on_current}}轮）\n' +
      '【角色与场景基调】：\n{{char_summary}}\n\n' +
      '【客观文本体征与文风监测】：\n{{chat_vitals}}\n\n' +
      '【近期裁判轨迹】：\n{{judge_history}}\n\n' +
      '【当前队列候选方案池（严格仅限以下方案）】：\n{{candidates}}\n\n' +
      '【最近对话上下文（智能首尾采样）】：\n{{chat_history}}\n\n' +
      '【总导演四步判定法则】：\n' +
      '1. 识别剧情阶段 (sceneType)：明确当前处于「情感升温/拉扯」、「矛盾爆发/冲突推进」、「悬疑铺垫/世界观展开」、「日常过渡」还是「亲密张力/高潮」；\n' +
      '2. 结合文本体征抓真问题：检查是否存在「对白占比过低陷入哑巴心理戏」、「句式/词尾高频复读」、「剧情原地打转缺乏实质事件」或「人设语气偏离」；\n' +
      '3. 精准匹配模型与预设特长：情感细腻拉扯优先选文笔细腻/擅长潜台词的模型与预设；剧情拖沓卡文优先选逻辑强/擅长制造转折与新事件的破局方案；\n' +
      '4. 避免无意义频繁横跳：若当前方案表现健康且高度契合当前阶段，可稳健保持；若出现审美疲劳或阶段转换，则果断切换。\n\n' +
      '请仅输出严格合法的 JSON 格式（不要包裹 Markdown 代码块）：\n' +
      '{"profileId": "选中的方案ID", "sceneType": "四字剧情阶段", "pacingScore": 8, "diagnosis": "结合具体剧情与体征的一针见血诊断", "reason": "为什么该方案的模型与预设组合最适合下一轮", "scores": {"方案ID": 92}}',
  },
  {
    id: 'judge_scoring',
    name: '② 四维量化评分官：精准打分与防审美疲劳',
    apiUrl: '',
    apiKey: '',
    model: '',
    availableModels: [],
    mode: 'every_n_turns',
    judgeIntervalTurns: 3,
    minTurnsBeforeSwitch: 1,
    maxTurnsSameProfile: 0,
    temperature: 0.15,
    contextMessagesCount: 5,
    perMessageCharLimit: 900,
    readCharCard: true,
    analyzeTextVitals: true,
    systemPrompt:
      '你是角色扮演质量评估与模型调度量化裁判。请根据【客观文本体征】与【最近对话上下文】，对当前队列中的每个候选方案进行四维量化打分（总分100分），最终选出得分最高的方案。\n\n' +
      '【当前方案】：{{current_profile}}（模型：{{current_model}} | 预设：{{current_preset}} | 已连续使用：{{turns_on_current}}轮）\n' +
      '【角色与场景摘要】：\n{{char_summary}}\n' +
      '【客观文本体征】：\n{{chat_vitals}}\n' +
      '【候选方案池】：\n{{candidates}}\n\n' +
      '【最近对话上下文】：\n{{chat_history}}\n\n' +
      '【四维评分准则（每项 0-25 分）】：\n' +
      '1. 情绪与张力契合度 (0-25分)：当前情绪浓度下，方案的文风与细腻度是否匹配；\n' +
      '2. 叙事推进与破局力 (0-25分)：若体征显示对白偏低或剧情停滞，给擅长推进事件、制造新悬念的方案高分；\n' +
      '3. 新鲜度与防复读 (0-25分)：若当前方案已连续使用多轮或出现句式套路化，给不同模型家族或不同状态预设加分以打破定势；\n' +
      '4. 人设还原与逻辑严密度 (0-25分)：复杂互动或伏笔回收时优先高逻辑模型。\n\n' +
      '请仅输出严格合法的 JSON（不要用代码块）：\n' +
      '{"profileId": "最高分方案ID", "sceneType": "当前阶段标签", "pacingScore": 8, "scores": {"方案ID": 94}, "diagnosis": "四维量化诊断结论", "reason": "最高分方案胜出核心依据"}',
  },
  {
    id: 'judge_pacing_boost',
    name: '③ 专治水文与卡文：节奏破局与防复读导演',
    apiUrl: '',
    apiKey: '',
    model: '',
    availableModels: [],
    mode: 'every_n_turns',
    judgeIntervalTurns: 2,
    minTurnsBeforeSwitch: 1,
    maxTurnsSameProfile: 4,
    temperature: 0.25,
    contextMessagesCount: 4,
    perMessageCharLimit: 900,
    readCharCard: true,
    analyzeTextVitals: true,
    systemPrompt:
      '你是专治“剧情推进缓慢、心理活动水字数、句式复读、缺乏戏剧冲突”的破局导演裁判。请严格审阅【客观文本体征】与【最近对话收尾段落】做出果断调度：\n\n' +
      '【当前方案】：{{current_profile}}（已连续使用：{{turns_on_current}}轮）\n' +
      '【客观文本体征】：\n{{chat_vitals}}\n' +
      '【近期裁判轨迹】：\n{{judge_history}}\n' +
      '【候选方案池】：\n{{candidates}}\n\n' +
      '【最近对话上下文】：\n{{chat_history}}\n\n' +
      '【铁腕破局准则】：\n' +
      '1. 若最近两轮都在重复心理描写、环境渲染或原地寒暄，且无实质性新动作/新信息推进，立即切换到特点为「逻辑推进/制造冲突/破局创新」的模型与预设；\n' +
      '2. 若客观体征提示存在重复句式或对白占比过低，优先切换到另一模型家族洗刷文风惯性；\n' +
      '3. 若刚完成重大转折或激烈冲突、角色需要情感缓冲与细腻心理安抚，则切回「细腻文笔/情感张力」方案。\n\n' +
      '请仅输出严格合法的 JSON（不要用代码块）：\n' +
      '{"profileId": "选中的方案ID", "sceneType": "节奏诊断标签", "pacingScore": 7, "diagnosis": "当前卡文/水文病灶诊断", "reason": "破局调度理由", "scores": {"方案ID": 90}}',
  },
  {
    id: 'judge_persona_emotion',
    name: '④ 情绪光谱与人设守护：细腻拉扯与防OOC裁判',
    apiUrl: '',
    apiKey: '',
    model: '',
    availableModels: [],
    mode: 'every_n_turns',
    judgeIntervalTurns: 3,
    minTurnsBeforeSwitch: 1,
    maxTurnsSameProfile: 0,
    temperature: 0.2,
    contextMessagesCount: 4,
    perMessageCharLimit: 1000,
    readCharCard: true,
    analyzeTextVitals: true,
    systemPrompt:
      '你是专注于「角色人设还原度 (防OOC)、微表情与潜台词张力、情感升温节奏」的文学审美裁判。\n\n' +
      '【角色与场景设定】：\n{{char_summary}}\n' +
      '【当前方案】：{{current_profile}}（模型：{{current_model}} | 预设：{{current_preset}}）\n' +
      '【客观文本体征】：\n{{chat_vitals}}\n' +
      '【候选方案池】：\n{{candidates}}\n\n' +
      '【最近对话上下文】：\n{{chat_history}}\n\n' +
      '【审美与人设判定准则】：\n' +
      '1. 对照【角色与场景设定】，检查最近一轮 AI 回复是否出现语气扁平化、用词出戏或性格偏离；\n' +
      '2. 在双人对手戏、暧昧拉扯或情绪爆发节点，优先挑选擅长细腻感官描写、潜台词与心理博弈的模型（如 Claude 系列或特定细腻预设）；\n' +
      '3. 在群像互动、长线解谜或大场景转移节点，挑选长文记忆与空间逻辑更稳的模型。\n\n' +
      '请仅输出严格合法的 JSON（不要用代码块）：\n' +
      '{"profileId": "选中的方案ID", "sceneType": "情绪光谱阶段", "pacingScore": 9, "diagnosis": "人设还原度与情绪张力诊断", "reason": "选定该方案的审美理由", "scores": {"方案ID": 95}}',
  },
];

export const DEFAULT_STATE = {
  updatedAtMs: 0,
  uiTheme: 'night', // 'day' | 'night' | 'follow'
  pollingEnabled: false,
  presetOnlyMode: false,
  notifyOnSwitch: true,
  failoverEnabled: true,
  currentQueueIndex: 0,
  currentStepInNode: 0,
  totalSwitchesCount: 0,
  activeQueuePlanId: 'qplan_default',
  floatingBall: {
    enabled: true,
    size: 40,
    opacity: 0.92,
    customImage: '',
    dockSide: 'right',
    topPercent: 35,
  },
  apiGroups: ['GEMINI', 'Claude', '国模'],
  savedApis: [
    {
      id: 'api_default_1',
      name: '自定义 API / 默认模型',
      group: 'Claude',
      source: 'custom',
      sourceLabel: '自定义 (兼容 OpenAI)',
      model: 'claude-opus-4-6',
      customUrl: 'https://api.huihuiyun.top/v1',
      proxyPreset: '',
      reverseProxy: '',
      proxyPassword: '',
      hasProxyConfig: false,
      vertexAuthMode: 'express',
      vertexRegion: 'us-central1',
      vertexProjectId: '',
      secretId: '',
      secretLabel: '',
      updatedAt: '默认示例',
    },
  ],
  profiles: [
    {
      id: 'prof_1',
      name: '主力细腻叙事方案',
      savedApiId: 'api_default_1',
      presetName: '',
      entryStateVersionId: '',
      entryStateVersionName: '',
      description: '文笔细腻，擅长情感拉扯、心理刻画与感官氛围描写',
    },
    {
      id: 'prof_2',
      name: '剧情破局推进方案',
      savedApiId: 'api_default_1',
      presetName: '',
      entryStateVersionId: '',
      entryStateVersionName: '',
      description: '逻辑严密，擅长解决剧情拖沓、引入新冲突与创新转折',
    },
  ],
  queuePlans: [
    {
      id: 'qplan_default',
      name: '默认交替轮询队列',
      items: [
        { id: 'q_1', profileId: 'prof_1', repeatCount: 2, enabled: true },
        { id: 'q_2', profileId: 'prof_2', repeatCount: 1, enabled: true },
      ],
    },
  ],
  queue: [
    { id: 'q_1', profileId: 'prof_1', repeatCount: 2, enabled: true },
    { id: 'q_2', profileId: 'prof_2', repeatCount: 1, enabled: true },
  ],
  aiRouter: {
    ...DEFAULT_INJECT_RULES,
    enabled: false,
    activeJudgeSchemeId: 'judge_comprehensive',
    apiUrl: '',
    apiKey: '',
    model: '',
    availableModels: [],
    mode: 'every_n_turns',
    judgeIntervalTurns: 3,
    minTurnsBeforeSwitch: 1,
    maxTurnsSameProfile: 0,
    turnsSinceLastJudge: 0,
    turnsOnCurrentProfile: 0,
    currentActiveProfileId: 'prof_1',
    temperature: 0.2,
    contextMessagesCount: 4,
    readCharCard: true,
    analyzeTextVitals: true,
    injectRulesExpanded: false,
    livePreviewExpanded: false,
    systemPrompt: DEFAULT_JUDGE_SCHEMES[0].systemPrompt,
    judgeSchemes: DEFAULT_JUDGE_SCHEMES,
    lastDecisionReason: '',
    lastDecisionTime: '',
    logsExpanded: false,
    decisionLogs: [],
  },
  keywordRules: [],
};
