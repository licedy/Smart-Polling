/**
 * 五维感知外置 AI 裁判引擎
 * 支持白名单正文标签提取 / 黑名单干扰剔除 / 智能首尾采样 / 客观文风体征 / 角色卡摘要 / 裁判记忆轨迹
 */

import { DEFAULT_INJECT_RULES, DEFAULT_JUDGE_SCHEMES } from './constants.js';
import { getHostDocument, getHostWindow, getSTContext } from './context.js';
import { getEntryStatesVersionsForPreset } from './presets.js';
import {
  getProfileById,
  getSavedApiById,
  getState,
  saveState,
  syncActiveQueuePlanItems,
  uiState,
} from './state.js';
import { formatVitalTemplate } from './utils.js';

export function buildExternalEndpoints(rawUrl, suffixPath) {
  const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return [];
  if (clean.endsWith('/chat/completions')) {
    const base = clean.replace(/\/chat\/completions$/, '');
    return [base + suffixPath];
  }
  if (clean.endsWith('/v1')) {
    return [clean + suffixPath, clean.replace(/\/v1$/, '') + suffixPath];
  }
  return [`${clean}/v1${suffixPath}`, clean + suffixPath];
}

export async function pullExternalModelsForJudge(rawUrl, rawKey) {
  const win = getHostWindow();
  const cleanUrl = String(rawUrl || '').trim();
  const cleanKey = String(rawKey || '').trim();
  if (!cleanUrl) return [];

  const models = [];
  const seen = new Set();
  function add(m) {
    const c = String(m || '').trim();
    if (!c || seen.has(c)) return;
    seen.add(c);
    models.push(c);
  }

  const urls = buildExternalEndpoints(cleanUrl, '/models');
  for (let i = 0; i < urls.length; i++) {
    try {
      const headers = { Accept: 'application/json' };
      if (cleanKey) headers.Authorization = `Bearer ${cleanKey}`;
      const res = await win.fetch(urls[i], { method: 'GET', headers });
      if (res && res.ok) {
        const json = await res.json();
        const list = Array.isArray(json.data)
          ? json.data
          : Array.isArray(json.models)
            ? json.models
            : Array.isArray(json)
              ? json
              : [];
        list.forEach((item) => {
          if (typeof item === 'string') add(item);
          else if (item && (item.id || item.name)) add(item.id || item.name);
        });
        if (models.length > 0) break;
      }
    } catch (_) {}
  }
  return models;
}

export function stripTaggedBlocks(rawTxt, rawRule) {
  let res = String(rawTxt || '');
  const rule = String(rawRule || '').trim();
  if (!rule) return res;
  if (rule.charAt(0) === '/' && rule.lastIndexOf('/') > 1) {
    try {
      const lastSlash = rule.lastIndexOf('/');
      res = res.replace(
        new RegExp(rule.slice(1, lastSlash), rule.slice(lastSlash + 1) || 'gi'),
        '',
      );
    } catch (_) {}
    return res;
  }
  const tagList = rule
    .split(/[,，|、\s]+/)
    .map((t) => t.trim().replace(/^[<[【]+|[>\]】]+$/g, ''))
    .filter(Boolean);
  tagList.forEach((tag) => {
    const safeTag = tag.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
    try {
      res = res.replace(
        new RegExp(`<${safeTag}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${safeTag}>`, 'gi'),
        '',
      );
      res = res.replace(
        new RegExp(`\\[${safeTag}\\][\\s\\S]*?\\[\\/${safeTag}\\]`, 'gi'),
        '',
      );
      res = res.replace(
        new RegExp(`【${safeTag}】[\\s\\S]*?【\\/${safeTag}】`, 'gi'),
        '',
      );
    } catch (_) {}
  });
  return res;
}

export function extractTaggedBlocks(rawTxt, rawRule) {
  const src = String(rawTxt || '');
  const rule = String(rawRule || '').trim();
  if (!rule) return [];
  const chunks = [];
  if (rule.charAt(0) === '/' && rule.lastIndexOf('/') > 1) {
    try {
      const lastSlash = rule.lastIndexOf('/');
      const flagsRaw = rule.slice(lastSlash + 1) || 'gi';
      const flags = flagsRaw.indexOf('g') >= 0 ? flagsRaw : `${flagsRaw}g`;
      const re = new RegExp(rule.slice(1, lastSlash), flags);
      let m;
      while ((m = re.exec(src)) !== null) {
        const val = (m[1] !== undefined ? m[1] : m[0] || '').trim();
        if (val) chunks.push(val);
        if (!m[0]) break;
      }
    } catch (_) {}
    return chunks;
  }
  const tagList = rule
    .split(/[,，|、\s]+/)
    .map((t) => t.trim().replace(/^[<[【]+|[>\]】]+$/g, ''))
    .filter(Boolean);
  if (!tagList.length) return [];
  const alts = tagList.map((tag) => {
    const safeTag = tag.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
    return (
      `<${safeTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${safeTag}>` +
      `|\\[${safeTag}\\]([\\s\\S]*?)\\[\\/${safeTag}\\]` +
      `|【${safeTag}】([\\s\\S]*?)【\\/${safeTag}】`
    );
  });
  try {
    const combinedRe = new RegExp(alts.join('|'), 'gi');
    let m;
    while ((m = combinedRe.exec(src)) !== null) {
      let inner = '';
      for (let k = 1; k < m.length; k++) {
        if (m[k] !== undefined) {
          inner = m[k];
          break;
        }
      }
      if (inner && inner.trim()) chunks.push(inner.trim());
      if (!m[0]) break;
    }
  } catch (_) {}
  return chunks;
}

export function cleanMessageTextForJudge(rawText) {
  if (!rawText) return '';
  let out = String(rawText);
  const state = getState();
  const cfg = (state && state.aiRouter) || DEFAULT_INJECT_RULES;
  const mode = cfg.textFilterMode || DEFAULT_INJECT_RULES.textFilterMode;
  const extractRule =
    cfg.extractContentTags !== undefined
      ? cfg.extractContentTags
      : DEFAULT_INJECT_RULES.extractContentTags;
  const stripRule =
    cfg.stripThinkTags !== undefined ? cfg.stripThinkTags : DEFAULT_INJECT_RULES.stripThinkTags;

  if (mode === 'extract') {
    const extracted = extractTaggedBlocks(out, extractRule);
    if (extracted.length > 0) {
      out = extracted.join('\n\n');
    } else if (cfg.extractFallbackToClean === false) {
      return '';
    }
  }

  out = stripTaggedBlocks(out, stripRule);

  if (cfg.stripHtmlTags !== false) {
    out = out
      .replace(
        /<(?:details|summary|style|script)[^>]*>[\s\S]*?<\/(?:details|summary|style|script)>/gi,
        '',
      )
      .replace(/<[^>]+>/g, '');
  }

  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function cleanCharFieldText(rawText) {
  if (!rawText) return '';
  const state = getState();
  const cfg = (state && state.aiRouter) || DEFAULT_INJECT_RULES;
  let out = stripTaggedBlocks(
    String(rawText),
    cfg.stripThinkTags !== undefined ? cfg.stripThinkTags : DEFAULT_INJECT_RULES.stripThinkTags,
  );
  if (cfg.stripHtmlTags !== false) {
    out = out
      .replace(
        /<(?:details|summary|style|script)[^>]*>[\s\S]*?<\/(?:details|summary|style|script)>/gi,
        '',
      )
      .replace(/<[^>]+>/g, '');
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function smartSampleSingleMessage(cleanTxt, limitChars) {
  const state = getState();
  const cfg = (state && state.aiRouter) || DEFAULT_INJECT_RULES;
  const maxLen = Math.max(200, Number(limitChars || cfg.perMessageCharLimit) || 900);
  if (cleanTxt.length <= maxLen) return cleanTxt;
  const headPct = Math.min(80, Math.max(10, Number(cfg.headSampleRatio) || 36)) / 100;
  const headLen = Math.round(maxLen * headPct);
  const tailLen = Math.max(50, maxLen - headLen);
  return (
    `${cleanTxt.slice(0, headLen).trim()}\n...[中段略，原长${cleanTxt.length}字，采样前${Math.round(headPct * 100)}%+后${Math.round((1 - headPct) * 100)}%]...\n${cleanTxt.slice(-tailLen).trim()}`
  );
}

export function getRecentRawMessages(count) {
  const doc = getHostDocument();
  const n = Math.max(1, parseInt(count, 10) || 4);
  try {
    const ctx = getSTContext();
    if (ctx && Array.isArray(ctx.chat) && ctx.chat.length > 0) {
      return ctx.chat.slice(-n).map((m, idx) => {
        const clean = cleanMessageTextForJudge(m.mes || '');
        return {
          speaker: m.is_user ? ctx.name1 || 'User' : m.name || ctx.name2 || 'Character',
          isUser: Boolean(m.is_user),
          rawLength: clean.length,
          text: clean,
          indexOffset: idx + 1,
        };
      });
    }
    const mesEls = doc.querySelectorAll('.mes');
    if (mesEls && mesEls.length > 0) {
      return Array.from(mesEls)
        .slice(-n)
        .map((el, idx) => {
          const isUser = el.getAttribute('is_user') === 'true';
          const nameEl = el.querySelector('.name_text');
          const txtEl = el.querySelector('.mes_text');
          const clean = cleanMessageTextForJudge(txtEl ? txtEl.textContent : '');
          return {
            speaker: (nameEl && nameEl.textContent.trim()) || (isUser ? 'User' : 'Character'),
            isUser,
            rawLength: clean.length,
            text: clean,
            indexOffset: idx + 1,
          };
        });
    }
  } catch (_) {}
  return [];
}

export function getRecentChatHistoryText(count, perMsgLimit) {
  const state = getState();
  const msgs = getRecentRawMessages(count);
  if (!msgs.length) return '（暂无对话上下文）';
  const limit = perMsgLimit || state.aiRouter.perMessageCharLimit || 900;
  return msgs
    .map((m, i) => {
      const sampled = smartSampleSingleMessage(m.text, limit);
      const roleTag = m.isUser ? '[用户]' : '[角色]';
      return `【第${i + 1}/${msgs.length}条 ${roleTag} ${m.speaker} (净长${m.rawLength}字)】：\n${sampled}`;
    })
    .join('\n---\n');
}

export function analyzeChatVitalSigns(count) {
  const state = getState();
  const cfg = state.aiRouter || DEFAULT_INJECT_RULES;
  if (cfg.analyzeTextVitals === false) {
    return '（未开启客观文本体征监测）';
  }
  const msgs = getRecentRawMessages(count);
  const aiMsgs = msgs.filter((m) => !m.isUser && m.text.length > 0);
  if (aiMsgs.length === 0) {
    return '（暂无角色回复可供体征分析）';
  }

  const lengths = aiMsgs.map((m) => m.rawLength);
  const avgLen = Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length);
  const lastAi = aiMsgs[aiMsgs.length - 1];

  const quoteMatches = lastAi.text.match(/“[^”]*”|"[^"]*"|「[^」]*」|『[^』]*』/g) || [];
  const dialogueChars = quoteMatches.reduce((acc, q) => acc + q.length, 0);
  const dialogueRatio =
    lastAi.rawLength > 0 ? Math.min(100, Math.round((dialogueChars / lastAi.rawLength) * 100)) : 0;

  const lowTh = Number(cfg.dialogueLowThreshold ?? 15);
  const highTh = Number(cfg.dialogueHighThreshold || 65);
  const minCharsForLowAlert = Number(cfg.dialogueMinChars || 250);
  const repTh = Number(cfg.repetitionThreshold || 18);
  const gramN = Math.min(10, Math.max(3, Number(cfg.ngramLength) || 5));

  let overlapRatio = 0;
  const repeatedPhrases = [];
  if (aiMsgs.length >= 2) {
    const prevTxt = aiMsgs[aiMsgs.length - 2].text.replace(/\s+/g, '');
    const currTxt = lastAi.text.replace(/\s+/g, '');
    if (prevTxt.length > 40 && currTxt.length > 40) {
      const prevGrams = new Set();
      for (let i = 0; i <= prevTxt.length - gramN; i += 2) {
        prevGrams.add(prevTxt.slice(i, i + gramN));
      }
      let hits = 0;
      let totalChecks = 0;
      const seenRep = new Set();
      for (let j = 0; j <= currTxt.length - gramN; j += 2) {
        const g = currTxt.slice(j, j + gramN);
        totalChecks++;
        if (prevGrams.has(g)) {
          hits++;
          if (!seenRep.has(g) && repeatedPhrases.length < 4 && !/^[，。！？、…—]+$/.test(g)) {
            seenRep.add(g);
            repeatedPhrases.push(g);
          }
        }
      }
      overlapRatio = totalChecks > 0 ? Math.round((hits / totalChecks) * 100) : 0;
    }
  }

  const alerts = [];
  if (dialogueRatio < lowTh && lastAi.rawLength >= minCharsForLowAlert) {
    alerts.push(
      formatVitalTemplate(
        cfg.lowDialogueTemplate || DEFAULT_INJECT_RULES.lowDialogueTemplate,
        { ratio: dialogueRatio, min: lowTh, max: highTh },
      ),
    );
  } else if (dialogueRatio > highTh) {
    alerts.push(
      formatVitalTemplate(
        cfg.highDialogueTemplate || DEFAULT_INJECT_RULES.highDialogueTemplate,
        { ratio: dialogueRatio, min: lowTh, max: highTh },
      ),
    );
  } else {
    alerts.push(
      formatVitalTemplate(
        cfg.normalDialogueTemplate || DEFAULT_INJECT_RULES.normalDialogueTemplate,
        { ratio: dialogueRatio, min: lowTh, max: highTh },
      ),
    );
  }

  if (overlapRatio >= repTh) {
    alerts.push(
      formatVitalTemplate(
        cfg.highRepetitionTemplate || DEFAULT_INJECT_RULES.highRepetitionTemplate,
        {
          ratio: overlapRatio,
          max: repTh,
          phrases: repeatedPhrases.slice(0, 3).join(' / ') || '局部句式重复',
        },
      ),
    );
  } else {
    alerts.push(
      formatVitalTemplate(
        cfg.normalRepetitionTemplate || DEFAULT_INJECT_RULES.normalRepetitionTemplate,
        { ratio: overlapRatio, max: repTh },
      ),
    );
  }

  return (
    `- 字数统计：最近 ${aiMsgs.length} 轮角色回复均长 ${avgLen} 字（最新一轮 ${lastAi.rawLength} 字，含 ${quoteMatches.length} 处对白，对白占 ${dialogueRatio}%）\n` +
    `- 文风体征：${alerts.join('；')}`
  );
}

export function getCharacterAndScenarioSummary() {
  const state = getState();
  const cfg = state.aiRouter || DEFAULT_INJECT_RULES;
  if (cfg.readCharCard === false) {
    return '（未开启角色卡与场景摘要读取）';
  }
  const maxTotal = Math.max(100, Number(cfg.charCardMaxChars) || 450);
  try {
    const ctx = getSTContext();
    if (!ctx) return '（未获取到酒馆上下文）';
    const userName = ctx.name1 || 'User';
    const charName = ctx.name2 || 'Character';
    const charId = ctx.characterId;
    const charObj =
      ctx.characters && charId !== undefined && ctx.characters[charId]
        ? ctx.characters[charId]
        : null;

    if (!charObj) {
      return `当前互动双方：用户「${userName}」与角色「${charName}」`;
    }

    const descLimit = Math.round(maxTotal * 0.55);
    const persLimit = Math.round(maxTotal * 0.22);
    const scenLimit = Math.max(60, maxTotal - descLimit - persLimit);

    const desc = cleanCharFieldText(
      charObj.description || (charObj.data && charObj.data.description) || '',
    ).slice(0, descLimit);
    const personality = cleanCharFieldText(
      charObj.personality || (charObj.data && charObj.data.personality) || '',
    ).slice(0, persLimit);
    const scenario = cleanCharFieldText(
      charObj.scenario || (charObj.data && charObj.data.scenario) || '',
    ).slice(0, scenLimit);

    const parts = [`互动双方：用户「${userName}」 vs 角色「${charName}」`];
    if (personality) parts.push(`角色核心性格：${personality}`);
    if (scenario) parts.push(`当前场景设定：${scenario}`);
    if (desc) parts.push(`角色人设摘要：${desc}${desc.length >= descLimit ? '...' : ''}`);
    return parts.join('\n');
  } catch (_) {
    return '（常规角色扮演对话）';
  }
}

export function inferModelPriorStrengths(modelName, presetName) {
  const s = `${modelName || ''} ${presetName || ''}`.toLowerCase();
  const tags = [];
  if (s.includes('opus')) {
    tags.push('顶级戏剧张力、深层心理剖析、细腻潜台词与情感拉扯');
  } else if (s.includes('sonnet') || s.includes('claude')) {
    tags.push('自然对话交互、细腻神态描写、人设还原度高');
  }
  if (s.includes('gemini') && (s.includes('pro') || s.includes('argon') || s.includes('exp'))) {
    tags.push('长线逻辑严密、宏大世界观展开、擅长推进新事件与破局转折');
  } else if (s.includes('gemini') || s.includes('flash')) {
    tags.push('节奏明快、画面感强、抗截断与高效率剧情推进');
  }
  if (s.includes('deepseek') || s.includes('r1') || s.includes('v3')) {
    tags.push('中文母语级张力、冲突犀利、擅长打破温吞水文');
  }
  if (s.includes('gpt-4') || s.includes('o1') || s.includes('o3')) {
    tags.push('结构化叙事、指令遵循精准、复杂逻辑推理');
  }
  return tags.length > 0 ? tags.join('；') : '均衡叙事与对话生成';
}

export function getRecentJudgeMemoryText() {
  const state = getState();
  const cfg = state.aiRouter || DEFAULT_INJECT_RULES;
  const rawMax = parseInt(cfg.judgeHistoryCount, 10);
  const maxCount = Math.min(8, Math.max(0, Number.isNaN(rawMax) ? 2 : rawMax));
  if (maxCount === 0) return '（已设置不注入历史裁判轨迹）';
  const logs = Array.isArray(cfg.decisionLogs) ? cfg.decisionLogs : [];
  if (logs.length === 0) return '（此前尚无历史裁判记录，本次为首次诊断）';
  return logs
    .slice(0, maxCount)
    .map(
      (l, idx) =>
        `- 前第${idx + 1}次 [${l.time}]：${l.fromProfile} → ${l.toProfile}${l.sceneType ? ` [${l.sceneType}]` : ''} | 当时诊断：${l.diagnosis || '常规'}`,
    )
    .join('\n');
}

export async function requestExternalJudgeCompletion(finalPrompt) {
  const win = getHostWindow();
  const cfg = getState().aiRouter;
  const cleanUrl = String(cfg.apiUrl || '').trim();
  const cleanKey = String(cfg.apiKey || '').trim();
  const cleanModel = String(cfg.model || '').trim();

  if (!cleanUrl) {
    throw new Error('请先在 AI 裁判页填写「外置 API 地址 (URL)」');
  }
  if (!cleanModel) {
    throw new Error('请先在 AI 裁判页选择或填写「外置裁判模型」');
  }

  const endpoints = buildExternalEndpoints(cleanUrl, '/chat/completions');
  const headers = { 'Content-Type': 'application/json' };
  if (cleanKey) headers.Authorization = `Bearer ${cleanKey}`;

  let lastErr = null;
  for (let i = 0; i < endpoints.length; i++) {
    try {
      const res = await win.fetch(endpoints[i], {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cleanModel,
          temperature: typeof cfg.temperature === 'number' ? cfg.temperature : 0.2,
          messages: [{ role: 'user', content: finalPrompt }],
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const content =
        data.choices &&
        data.choices[0] &&
        data.choices[0].message &&
        data.choices[0].message.content;
      if (content) return String(content);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('外置裁判 API 请求失败，请检查 URL 与 Key');
}

export function recordJudgeDecisionLog(entry) {
  const state = getState();
  if (!Array.isArray(state.aiRouter.decisionLogs)) {
    state.aiRouter.decisionLogs = [];
  }
  state.aiRouter.decisionLogs.unshift({
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    time: entry.time || new Date().toLocaleTimeString(),
    triggerType: entry.triggerType || '自动裁判',
    fromProfile: entry.fromProfile || '无',
    toProfile: entry.toProfile || '无',
    switched: Boolean(entry.switched),
    sceneType: entry.sceneType || '',
    pacingScore: entry.pacingScore || 0,
    scoresText: entry.scoresText || '',
    diagnosis: entry.diagnosis || '',
    reason: entry.reason || '',
  });
  if (state.aiRouter.decisionLogs.length > 10) {
    state.aiRouter.decisionLogs = state.aiRouter.decisionLogs.slice(0, 10);
  }
}

export function getQueueCandidateProfiles() {
  const state = getState();
  syncActiveQueuePlanItems();
  const seen = new Set();
  const list = [];
  (state.queue || []).forEach((node) => {
    if (!node || !node.enabled) return;
    const prof = getProfileById(node.profileId);
    if (prof && !seen.has(prof.id)) {
      seen.add(prof.id);
      list.push(prof);
    }
  });
  return list;
}

export function buildRichCandidatesPrompt(candidatePool, currentProfId, turnsOnCur) {
  const state = getState();
  const cfg = state.aiRouter || DEFAULT_INJECT_RULES;
  return candidatePool
    .map((p, idx) => {
      const apiObj = getSavedApiById(p.savedApiId);
      const modelStr = state.presetOnlyMode
        ? '保持当前API(只轮询预设)'
        : (apiObj && apiObj.model) || '默认模型';
      const presetStr = p.presetName || '保持当前预设';
      const stateStr = p.entryStateVersionName ? ` · 状态版本:${p.entryStateVersionName}` : '';

      let activeEntriesHint = '';
      if (cfg.injectEntryStateNames !== false && p.presetName && p.entryStateVersionId) {
        const esInfo = getEntryStatesVersionsForPreset(p.presetName);
        const matchedVer = esInfo.versions.find((v) => v.id === p.entryStateVersionId);
        if (matchedVer && matchedVer.enabledEntryNames && matchedVer.enabledEntryNames.length > 0) {
          activeEntriesHint = ` (含开启条目: ${matchedVer.enabledEntryNames.slice(0, 4).join('/')})`;
        }
      }

      const qNode = (state.queue || []).find((n) => n && n.enabled && n.profileId === p.id);
      const weightTurns = qNode ? qNode.repeatCount || 1 : 1;
      const isCurrent = p.id === currentProfId;
      const statusFlag = isCurrent
        ? `【当前正在使用 · 已连续 ${turnsOnCur} 轮】`
        : `【候选待命 · 队列权重 ${weightTurns} 轮】`;

      const inferredTrait = inferModelPriorStrengths(modelStr, presetStr);
      let userDesc = p.description || '通用叙事方案';
      if (cfg.injectModelPrior !== false) {
        userDesc = p.description
          ? `${p.description}（模型先验特长：${inferredTrait}）`
          : inferredTrait;
      }

      return (
        `${idx + 1}. 方案ID: "${p.id}" | 方案名: 「${p.name}」 ${statusFlag}\n` +
        `   - 绑定模型: ${modelStr} | 绑定预设: ${presetStr}${stateStr}${activeEntriesHint}\n` +
        `   - 定位与特长: ${userDesc}`
      );
    })
    .join('\n');
}

export function buildLiveInjectionPreview() {
  const state = getState();
  const cfg = state.aiRouter || DEFAULT_INJECT_RULES;
  const queueCandidates = getQueueCandidateProfiles();
  const curProf =
    getProfileById(cfg.currentActiveProfileId) ||
    queueCandidates[0] ||
    state.profiles[0] ||
    null;
  const candidatesText = buildRichCandidatesPrompt(
    queueCandidates,
    curProf ? curProf.id : '',
    cfg.turnsOnCurrentProfile || 0,
  );
  const vitalsText = analyzeChatVitalSigns(cfg.contextMessagesCount || 4);
  const charText = getCharacterAndScenarioSummary();
  const historyLogText = getRecentJudgeMemoryText();
  const chatSampleText = getRecentChatHistoryText(
    cfg.contextMessagesCount || 4,
    cfg.perMessageCharLimit || 900,
  );
  return (
    `=== 1. {{chat_vitals}} (客观文风体征实际注入) ===\n${vitalsText}\n\n` +
    `=== 2. {{char_summary}} (人设与场景摘要实际注入) ===\n${charText}\n\n` +
    `=== 3. {{judge_history}} (近期裁判轨迹实际注入) ===\n${historyLogText}\n\n` +
    `=== 4. {{candidates}} (候选方案池实际注入) ===\n${candidatesText || '（当前队列无勾选方案）'}\n\n` +
    `=== 5. {{chat_history}} (清洗思维链与首尾采样后的上下文) ===\n${chatSampleText}`
  );
}

/**
 * 运行一次独立外置 AI 裁判并切换方案
 * @param {{ forceDifferentFromId?: string, triggerLabel?: string, applyProfile?: (prof: any, reason: string) => Promise<boolean>, onUiRefresh?: () => void }} [options]
 */
export async function runIndependentAiRouter(options = {}) {
  const state = getState();
  const forceDifferentFromId = options.forceDifferentFromId || '';
  const triggerLabel = options.triggerLabel || 'AI裁判';
  const applyProfile = options.applyProfile;
  const onUiRefresh = options.onUiRefresh;

  if (uiState.isRoutingBusy) return false;

  const queueCandidates = getQueueCandidateProfiles();
  if (queueCandidates.length === 0) {
    uiState.statusBannerText = '⚠️ 当前轮询队列中没有已勾选启用的方案节点';
    if (onUiRefresh) onUiRefresh();
    return false;
  }

  uiState.isRoutingBusy = true;
  uiState.statusBannerText = '🧠 外置 AI 裁判正在多维诊断剧情与体征...';
  if (onUiRefresh) onUiRefresh();

  try {
    const activeNode = state.queue[state.currentQueueIndex];
    const activeNodeProf =
      activeNode && activeNode.enabled ? getProfileById(activeNode.profileId) : null;
    const currentProf =
      queueCandidates.find((p) => p.id === state.aiRouter.currentActiveProfileId) ||
      activeNodeProf ||
      queueCandidates[0];

    const currentApi = currentProf ? getSavedApiById(currentProf.savedApiId) : null;

    let candidatePool = queueCandidates.slice();
    if (forceDifferentFromId && candidatePool.length > 1) {
      candidatePool = candidatePool.filter((p) => p.id !== forceDifferentFromId);
    }

    const turnsOnCur = state.aiRouter.turnsOnCurrentProfile || 0;
    const candidatesText = buildRichCandidatesPrompt(
      candidatePool,
      currentProf ? currentProf.id : '',
      turnsOnCur,
    );
    const msgCount = state.aiRouter.contextMessagesCount || 4;
    const charLimit = state.aiRouter.perMessageCharLimit || 900;
    const historyText = getRecentChatHistoryText(msgCount, charLimit);
    const vitalsText = analyzeChatVitalSigns(msgCount);
    const charSummaryText = getCharacterAndScenarioSummary();
    const judgeHistoryText = getRecentJudgeMemoryText();

    let promptTemplate = state.aiRouter.systemPrompt || DEFAULT_JUDGE_SCHEMES[0].systemPrompt;
    if (
      promptTemplate.indexOf('{{chat_vitals}}') === -1 &&
      state.aiRouter.analyzeTextVitals !== false
    ) {
      promptTemplate += '\n\n【客观文本体征监测】：\n{{chat_vitals}}';
    }
    if (
      promptTemplate.indexOf('{{char_summary}}') === -1 &&
      state.aiRouter.readCharCard !== false
    ) {
      promptTemplate += '\n\n【角色与场景参考】：\n{{char_summary}}';
    }
    if (forceDifferentFromId && queueCandidates.length > 1) {
      promptTemplate +=
        `\n\n【强制轮换指令】：原方案「${currentProf ? currentProf.name : ''}」已连续使用达到最大轮数上限，本轮请务必从上述队列候选方案列表中挑选一个不同的新方案！`;
    }

    const finalPrompt = promptTemplate
      .replace(/\{\{candidates\}\}/g, candidatesText)
      .replace(/\{\{current_profile\}\}/g, currentProf ? currentProf.name : '无')
      .replace(/\{\{current_model\}\}/g, (currentApi && currentApi.model) || '默认')
      .replace(/\{\{current_preset\}\}/g, (currentProf && currentProf.presetName) || '当前预设')
      .replace(/\{\{turns_on_current\}\}/g, String(turnsOnCur))
      .replace(/\{\{chat_vitals\}\}/g, vitalsText)
      .replace(/\{\{char_summary\}\}/g, charSummaryText)
      .replace(/\{\{judge_history\}\}/g, judgeHistoryText)
      .replace(/\{\{chat_history\}\}/g, historyText);

    const rawReply = await requestExternalJudgeCompletion(finalPrompt);
    const jsonMatch = String(rawReply || '').match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error(`裁判返回内容未包含 JSON: ${String(rawReply).slice(0, 70)}`);
    }

    const parsed = JSON.parse(jsonMatch[0]);
    let targetProf =
      candidatePool.find((p) => p.id === parsed.profileId || p.name === parsed.profileId) ||
      queueCandidates.find((p) => p.id === parsed.profileId || p.name === parsed.profileId);

    if (
      forceDifferentFromId &&
      candidatePool.length > 0 &&
      (!targetProf || targetProf.id === forceDifferentFromId)
    ) {
      targetProf = candidatePool[0];
    }

    if (!targetProf) {
      targetProf = candidatePool[0];
    }

    const nowStr = new Date().toLocaleTimeString();
    const sceneTypeStr = parsed.sceneType ? String(parsed.sceneType).trim() : '';
    const pacingScoreNum = Number(parsed.pacingScore) || 0;
    const diagnosisStr = parsed.diagnosis ? String(parsed.diagnosis) : '常规剧情诊断';
    const reasonStr = parsed.reason ? String(parsed.reason) : 'AI 裁判队列内匹配';
    const didSwitch = !currentProf || currentProf.id !== targetProf.id;

    let scoresText = '';
    if (parsed.scores && typeof parsed.scores === 'object') {
      const scorePairs = [];
      Object.keys(parsed.scores).forEach((k) => {
        const pObj = queueCandidates.find((cand) => cand.id === k || cand.name === k);
        scorePairs.push(`${pObj ? pObj.name : k}:${parsed.scores[k]}分`);
      });
      if (scorePairs.length > 0) {
        scoresText = scorePairs.join(' · ');
      }
    }

    const summaryReason = `${sceneTypeStr ? `[${sceneTypeStr}] ` : ''}${diagnosisStr} · ${reasonStr}`;
    state.aiRouter.lastDecisionReason = `选定【${targetProf.name}】：${summaryReason}`;
    state.aiRouter.lastDecisionTime = nowStr;
    state.aiRouter.turnsSinceLastJudge = 0;

    recordJudgeDecisionLog({
      time: nowStr,
      triggerType: triggerLabel,
      fromProfile: currentProf ? currentProf.name : '无',
      toProfile: targetProf.name,
      switched: didSwitch,
      sceneType: sceneTypeStr,
      pacingScore: pacingScoreNum,
      scoresText,
      diagnosis: diagnosisStr,
      reason: reasonStr,
    });

    const qIdx = state.queue.findIndex((q) => q && q.enabled && q.profileId === targetProf.id);
    if (qIdx >= 0) {
      state.currentQueueIndex = qIdx;
      state.currentStepInNode = 0;
    }

    if (typeof applyProfile === 'function') {
      await applyProfile(
        targetProf,
        triggerLabel + (sceneTypeStr ? `·${sceneTypeStr}` : ''),
      );
    }

    uiState.isRoutingBusy = false;
    saveState();
    if (onUiRefresh) onUiRefresh();
    return true;
  } catch (err) {
    uiState.isRoutingBusy = false;
    uiState.statusBannerText = `外置裁判异常: ${err && err.message ? err.message : String(err)}`;
    if (onUiRefresh) onUiRefresh();
    return false;
  }
}
