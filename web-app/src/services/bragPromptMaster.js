'use strict';

/**
 * Prompts & Creative Direction Enhancer for /brag Launch Videos
 * Grounded in all 7 tones + working-app flow & grounded copy principles.
 */

const llmService = require('./llmService');
const { getToneProfile, TONE_PROFILES } = require('./bragSkillsKnowledge');

function buildDeterministicMasterBrief(targetUrl, tone = 'cinematic', format = 'landscape', durationSec = 20, customTone = '', rawBrief = '') {
  const profile = getToneProfile(tone);
  const aspectLabel = format === 'vertical' ? 'Vertical 9:16 Reels/Shorts (respect mobile safe zone)' : 'Widescreen 16:9 Landscape';
  const focusNote = rawBrief ? `Prioritize: ${rawBrief.trim()}. ` : '';
  const customNote = customTone ? `Stylistic note: ${customTone.trim()}. ` : '';

  return [
    `${focusNote}${customNote}Direct a ${durationSec}s ${aspectLabel} product launch film for ${targetUrl} in the "${profile.label}" aesthetic.`,
    `Lead with an immediate 2s hook anchored on the real brand palette and typography.`,
    `Show an authentic interactive workflow or live product state transition instead of generic static feature cards.`,
    `Lock scene cuts cleanly to music strongCues, enforce >= 4.5:1 text contrast and reading-time holds, and finish with a crisp >= 2s brand lockup.`
  ].join(' ');
}

async function masterBragPrompt(opts = {}) {
  const targetUrl = opts.targetUrl || opts.url || '';
  const tone = opts.tone || 'cinematic';
  const format = opts.format || 'landscape';
  const durationSec = Number(opts.durationSec || opts.duration || 20);
  const customTone = opts.customTone || '';
  const rawBrief = opts.rawBrief || opts.userDescription || opts.description || opts.customPrompt || '';

  const profile = getToneProfile(tone);
  const fallback = buildDeterministicMasterBrief(targetUrl, tone, format, durationSec, customTone, rawBrief);

  const systemPrompt = `You are a Principal Launch Film Creative Director sharpening a brief for Bob's /brag engine.
Available tones: ${Object.keys(TONE_PROFILES).join(', ')}.
Selected tone "${profile.id}": ${profile.description}
Typography/Motion voice: ${profile.typographyStyle} ${profile.motionStyle}

Turn the user's raw inputs into ONE tight, concrete 3-4 sentence production brief (max 110 words). Focus on what must appear visually, which real user flow should be animated, palette fidelity (preserve light or dark site theme), beat-locked pacing, and zero generic AI SaaS clichés. Return plain text ONLY.`;

  const userPrompt = `URL/Repo: ${targetUrl || '(unspecified)'}
Tone: ${profile.label}
${customTone ? `Custom style: ${customTone}` : ''}
Format: ${format} | Duration: ${durationSec}s
${rawBrief ? `User rough description: ${rawBrief}` : 'No extra notes provided — propose a crisp concrete angle based on the URL/tone.'}`;

  try {
    const res = await llmService.callLLM({
      role: 'seo',
      useGeminiPool: true,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      max_tokens: 450,
      temperature: 0.4,
      timeoutMs: 20000
    });
    const text = String(res?.text || '').trim().replace(/^```[\s\S]*?\n|\n```$/g, '');
    const finalText = text || fallback;
    return { prompt: finalText, brief: finalText, tone: profile.id, model: res?.model || null };
  } catch (_) {
    try {
      const strongRes = await llmService.callLLM({
        role: 'builder',
        model: llmService.strongModelName(),
        preferOpenRouter: true,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: 450,
        temperature: 0.4,
        timeoutMs: 20000
      });
      const text = String(strongRes?.text || '').trim();
      const finalText = text || fallback;
      return { prompt: finalText, brief: finalText, tone: profile.id, model: strongRes?.model || null };
    } catch (_) {
      return { prompt: fallback, brief: fallback, tone: profile.id, model: 'deterministic' };
    }
  }
}

module.exports = {
  masterBragPrompt,
  buildDeterministicMasterBrief
};
