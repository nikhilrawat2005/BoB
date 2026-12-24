/**
 * Deterministic Devanagari -> Hinglish transliterator & rolling-caption cleaner.
 * Ensures Hindi subtitles never vanish when LLM transliteration times out or is skipped.
 */

const VOWELS = {
  '\u0905': 'a',
  '\u0906': 'aa',
  '\u0907': 'i',
  '\u0908': 'ee',
  '\u0909': 'u',
  '\u090A': 'oo',
  '\u090B': 'ri',
  '\u090E': 'e',
  '\u090F': 'e',
  '\u0910': 'ai',
  '\u0912': 'o',
  '\u0913': 'o',
  '\u0914': 'au',
};

const MATRAS = {
  '\u093E': 'aa',
  '\u093F': 'i',
  '\u0940': 'ee',
  '\u0941': 'u',
  '\u0942': 'oo',
  '\u0943': 'ri',
  '\u0946': 'e',
  '\u0947': 'e',
  '\u0948': 'ai',
  '\u094A': 'o',
  '\u094B': 'o',
  '\u094C': 'au',
  '\u0945': 'e',
  '\u0949': 'o',
};

const CONSONANTS = {
  '\u0915': 'k',
  '\u0916': 'kh',
  '\u0917': 'g',
  '\u0918': 'gh',
  '\u0919': 'ng',
  '\u091A': 'ch',
  '\u091B': 'chh',
  '\u091C': 'j',
  '\u091D': 'jh',
  '\u091E': 'ny',
  '\u091F': 't',
  '\u0920': 'th',
  '\u0921': 'd',
  '\u0922': 'dh',
  '\u0923': 'n',
  '\u0924': 't',
  '\u0925': 'th',
  '\u0926': 'd',
  '\u0927': 'dh',
  '\u0928': 'n',
  '\u0929': 'n',
  '\u092A': 'p',
  '\u092B': 'ph',
  '\u092C': 'b',
  '\u092D': 'bh',
  '\u092E': 'm',
  '\u092F': 'y',
  '\u0930': 'r',
  '\u0931': 'r',
  '\u0932': 'l',
  '\u0933': 'l',
  '\u0935': 'v',
  '\u0936': 'sh',
  '\u0937': 'sh',
  '\u0938': 's',
  '\u0939': 'h',
  // Precomposed nukta consonants
  '\u0958': 'q',
  '\u0959': 'kh',
  '\u095A': 'gh',
  '\u095B': 'z',
  '\u095C': 'd',
  '\u095D': 'dh',
  '\u095E': 'f',
  '\u095F': 'y',
};

const NUKTA_COMBINATIONS = {
  '\u0915': 'q',
  '\u0916': 'kh',
  '\u0917': 'gh',
  '\u091C': 'z',
  '\u0921': 'd',
  '\u0922': 'dh',
  '\u092B': 'f',
  '\u092F': 'y',
};

const DIGITS = {
  '\u0966': '0',
  '\u0967': '1',
  '\u0968': '2',
  '\u0969': '3',
  '\u096A': '4',
  '\u096B': '5',
  '\u096C': '6',
  '\u096D': '7',
  '\u096E': '8',
  '\u096F': '9',
};

const VIRAMA = '\u094D';
const NUKTA = '\u093C';
const ANUSVARA = '\u0902';
const CHANDRABINDU = '\u0901';
const VISARGA = '\u0903';

function hasDevanagari(text) {
  return /[\u0900-\u097F]/.test(String(text || ''));
}

function isWordDevanagariChar(ch) {
  return Boolean(ch && /[\u0900-\u0963\u0970-\u097F]/.test(ch));
}

function transliterateDevanagariToHinglish(input) {
  const src = String(input || '');
  if (!hasDevanagari(src)) return src;

  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (DIGITS[ch]) {
      out += DIGITS[ch];
      continue;
    }
    if (ch === '\u0964' || ch === '\u0965') {
      out += '.';
      continue;
    }
    if (VOWELS[ch]) {
      out += VOWELS[ch];
      continue;
    }
    if (CONSONANTS[ch]) {
      let base = CONSONANTS[ch];
      if (src[i + 1] === NUKTA && NUKTA_COMBINATIONS[ch]) {
        base = NUKTA_COMBINATIONS[ch];
        i += 1;
      }
      const next = src[i + 1];
      if (next === VIRAMA) {
        out += base;
        i += 1;
      } else if (MATRAS[next]) {
        out += base + MATRAS[next];
        i += 1;
      } else if (!isWordDevanagariChar(next)) {
        // Word-final inherent schwa is silent in spoken Hindi (except single-consonant words)
        const prevIsDevanagari = isWordDevanagariChar(src[i - 1]);
        out += prevIsDevanagari ? base : `${base}a`;
      } else {
        out += `${base}a`;
      }
      continue;
    }
    if (ch === ANUSVARA || ch === CHANDRABINDU) {
      const next = src[i + 1];
      // Before bilabials (p, ph, b, bh, m) anusvara sounds like 'm', otherwise 'n'
      if (next && /[\u092A-\u092E]/.test(next)) {
        out += 'm';
      } else {
        out += 'n';
      }
      continue;
    }
    if (ch === VISARGA) {
      out += 'h';
      continue;
    }
    if (MATRAS[ch]) {
      out += MATRAS[ch];
      continue;
    }
    if (ch === VIRAMA || ch === NUKTA) {
      continue;
    }
    out += ch;
  }

  return out.replace(/\s+/g, ' ').trim();
}

function sanitizeSubtitleText(text) {
  let s = String(text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...');
  if (hasDevanagari(s)) {
    s = transliterateDevanagariToHinglish(s);
  }
  return s
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cleans rolling YouTube auto-caption duplicates:
 * If segment B repeats segment A's trailing words or starts with segment A,
 * trims the repeated prefix and clamps overlaps so lines do not flash twice.
 */
function dedupeRollingCaptionSegments(rawSegments = []) {
  const sorted = (Array.isArray(rawSegments) ? rawSegments : [])
    .map((s) => ({
      text: sanitizeSubtitleText(s?.text || ''),
      startSec: Number(s?.startSec || 0),
      durationSec: Math.max(0.25, Number(s?.durationSec || 2)),
    }))
    .filter((s) => s.text.length > 0 && Number.isFinite(s.startSec))
    .sort((a, b) => a.startSec - b.startSec);

  const cleaned = [];
  for (const seg of sorted) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev) {
      cleaned.push({ ...seg });
      continue;
    }
    const prevWords = prev.text.split(/\s+/);
    const curWords = seg.text.split(/\s+/);
    const prevLower = prev.text.toLowerCase();
    const curLower = seg.text.toLowerCase();

    // Exact duplicate within 2.5s
    if (curLower === prevLower && Math.abs(seg.startSec - prev.startSec) < 2.5) {
      const prevEnd = prev.startSec + prev.durationSec;
      const curEnd = seg.startSec + seg.durationSec;
      prev.durationSec = Number(Math.max(prev.durationSec, curEnd - prev.startSec, prevEnd - prev.startSec).toFixed(2));
      continue;
    }

    // Current line starts with previous line ("aaj hum" -> "aaj hum baat")
    if (curLower.startsWith(`${prevLower} `) && Math.abs(seg.startSec - prev.startSec) < 2.5) {
      const suffix = curWords.slice(prevWords.length).join(' ').trim();
      if (!suffix) continue;
      seg.text = suffix;
    } else if (prevLower.endsWith(` ${curLower}`) && Math.abs(seg.startSec - prev.startSec) < 2.5) {
      continue;
    } else {
      // Check word-level suffix/prefix overlap (rolling 2-line captions)
      let overlap = 0;
      const maxCheck = Math.min(prevWords.length, curWords.length, 6);
      for (let k = maxCheck; k >= 2; k -= 1) {
        const tail = prevWords.slice(-k).join(' ').toLowerCase();
        const head = curWords.slice(0, k).join(' ').toLowerCase();
        if (tail === head) {
          overlap = k;
          break;
        }
      }
      if (overlap > 0) {
        const trimmed = curWords.slice(overlap).join(' ').trim();
        if (!trimmed) continue;
        seg.text = trimmed;
      }
    }

    // Clamp previous duration to end cleanly before current starts
    if (prev.startSec + prev.durationSec > seg.startSec && seg.startSec > prev.startSec + 0.25) {
      prev.durationSec = Number((seg.startSec - prev.startSec - 0.02).toFixed(2));
    }
    cleaned.push({ ...seg });
  }

  return cleaned.filter((s) => s.text.length > 0 && s.durationSec >= 0.2);
}

module.exports = {
  hasDevanagari,
  transliterateDevanagariToHinglish,
  sanitizeSubtitleText,
  dedupeRollingCaptionSegments,
};
