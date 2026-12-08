const llmService = require('./llmService');

function parseJsonSafe(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Deterministic fallback if LLM is unavailable when mastering a user prompt.
 */
function buildDeterministicMasterBrief({ userDescription = '', url = '', siteMeta = {}, tone = 'cinematic', format = 'vertical', durationSec = 20 }) {
  const brand = (siteMeta.title || 'This Brand').split('|')[0].split('—')[0].trim();
  const desc = String(userDescription || '').trim();
  const tagline = siteMeta.tagline || siteMeta.description || 'Crafted for modern quality.';

  return {
    hookAngle: desc ? `${brand}: ${desc.slice(0, 72)}` : `Discover ${brand} — ${tagline.slice(0, 64)}`,
    visualMood: `${tone} pacing, warm editorial contrast, smooth Ken Burns motion, frosted product cards`,
    keyBeats: [
      `Open with ${brand} brand mark and bold visual hook`,
      `Showcase core offering: ${tagline.slice(0, 80)}`,
      ...(siteMeta.highlights || []).slice(0, 2).map((h) => `Highlight: ${h}`),
      `Close with clean ${url || brand} call-to-action`,
    ].slice(0, 4),
    ctaDirection: `Explore ${brand} now`,
    masteredPrompt: [
      `Direct a ${durationSec}s ${format} launch film for ${brand} in a ${tone} tone.`,
      desc ? `User creative intent: ${desc}.` : '',
      `Anchor every scene in real site copy ("${tagline.slice(0, 100)}") and showcase distinct product/brand visuals.`,
      `Keep copy punchy, mobile-readable, and end with a steady CTA hold.`,
    ]
      .filter(Boolean)
      .join(' '),
    source: 'fallback',
  };
}

/**
 * Converts a rough user description + extracted website metadata into a structured,
 * cinematic Director Brief for /brag video generation.
 */
async function masterBragPrompt({
  userDescription = '',
  url = '',
  siteMeta = {},
  tone = 'cinematic',
  customTone = '',
  format = 'vertical',
  durationSec = 20,
} = {}) {
  const toneDesc = customTone ? `${tone} (${customTone})` : tone;
  const systemPrompt = `You are an elite Creative Director & Prompt Master for short-form product launch films.
The user will give a rough, casual, or incomplete description of the video they want, along with extracted website metadata.
Your job: transform their rough idea into a sharp, structured, production-ready Director Brief.

STRICT RULES:
1. Grounding: Use ONLY real brand names, products, claims, and copy from the provided siteMeta or userDescription. Never invent fake stats, prices, or testimonials.
2. Clarity & Punch: Turn vague wishes ("make it cool", "show my dry fruits") into concrete visual mood, hook angle, and 3-4 crisp story beats.
3. Return ONLY valid JSON with this exact schema:
{
  "hookAngle": "1 punchy sentence (<= 14 words) for the opening hook",
  "visualMood": "lighting, typography, pacing, and motion feel",
  "keyBeats": ["beat 1", "beat 2", "beat 3", "beat 4"],
  "ctaDirection": "short closing CTA (<= 6 words)",
  "masteredPrompt": "2-3 crisp sentences combining user intent + brand truth into an actionable director prompt"
}`;

  const userPayload = JSON.stringify({
    userDescription: String(userDescription || '').trim() || '(No custom description provided — craft the strongest angle from siteMeta)',
    url,
    tone: toneDesc,
    format,
    durationSec,
    siteMeta: {
      title: siteMeta.title || '',
      tagline: siteMeta.tagline || '',
      highlights: (siteMeta.highlights || []).slice(0, 5),
      colors: siteMeta.colors || {},
    },
  });

  try {
    let resp;
    try {
      resp = await llmService.callLLM({
        persona: 'builder',
        role: 'builder',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPayload },
        ],
        maxTokens: 900,
        temperature: 0.45,
      });
    } catch (err) {
      resp = await llmService.callLLM({
        role: 'seo',
        useGeminiPool: true,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPayload },
        ],
        maxTokens: 900,
        temperature: 0.45,
      });
    }

    const parsed = parseJsonSafe(resp?.content || resp?.text || '');
    if (parsed && parsed.masteredPrompt && Array.isArray(parsed.keyBeats) && parsed.keyBeats.length > 0) {
      return {
        hookAngle: String(parsed.hookAngle || '').trim(),
        visualMood: String(parsed.visualMood || '').trim(),
        keyBeats: parsed.keyBeats.map((b) => String(b).trim()).filter(Boolean).slice(0, 4),
        ctaDirection: String(parsed.ctaDirection || '').trim(),
        masteredPrompt: String(parsed.masteredPrompt || '').trim(),
        source: 'llm',
      };
    }
  } catch (err) {
    console.warn('[bragPromptMaster] LLM mastering failed, using deterministic fallback:', err.message);
  }

  return buildDeterministicMasterBrief({ userDescription, url, siteMeta, tone: toneDesc, format, durationSec });
}

module.exports = {
  masterBragPrompt,
  buildDeterministicMasterBrief,
};
