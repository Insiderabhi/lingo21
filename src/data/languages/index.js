import { spanish } from './spanish.js';
import { french } from './french.js';
import { hindi } from './hindi.js';
import { japanese } from './japanese.js';
import { german } from './german.js';
import { italian } from './italian.js';
import { DAY_META } from '../curriculumMeta.js';

export const BUILTIN_LANGUAGES = [spanish, french, hindi, japanese, german, italian];

// Deterministic shuffle per day so quizzes feel fresh yet stable within a session
function pickSample(arr, count) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export function getWordsForDay(language, dayNumber, customWordsMap = {}) {
  const meta = DAY_META.find((d) => d.day === dayNumber);
  if (!meta) return [];

  if (language.isCustom) {
    const allCustom = customWordsMap[language.id] || {};
    if (meta.isReview) {
      const pool = (meta.reviewDays || []).flatMap((d) => allCustom[d] || []);
      if (pool.length > 0) return pickSample(pool, Math.min(8, pool.length));
      return [];
    }
    return allCustom[dayNumber] || [];
  }

  if (meta.isReview) {
    const pool = (meta.reviewDays || []).flatMap((d) => language.days[d] || []);
    return pickSample(pool, Math.min(8, pool.length));
  }

  return language.days[dayNumber] || [];
}

export function getAllLanguageWords(language, customWordsMap = {}) {
  if (language.isCustom) {
    const allCustom = customWordsMap[language.id] || {};
    return Object.values(allCustom).flat();
  }
  return Object.values(language.days).flat();
}
