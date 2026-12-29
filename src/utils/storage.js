const STORAGE_KEY = 'lingo21_state_v1';

const DEFAULT_STATE = {
  kidName: '',
  selectedLangId: 'spanish',
  muted: false,
  // progressByLang: { [langId]: { completedDays: { [day]: { stars: 1-3, completedAt: iso } }, streak: 0, lastCompletedDate: '' } }
  progressByLang: {},
  // customLanguages: [{ id, name, nativeName, flag, voiceCode, greeting, accent, tagline, isCustom: true }]
  customLanguages: [],
  // customWordsMap: { [langId]: { [day]: [{ word, phonetic, meaning, emoji, example }] } }
  customWordsMap: {},
};

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      progressByLang: parsed.progressByLang || {},
      customLanguages: parsed.customLanguages || [],
      customWordsMap: parsed.customWordsMap || {},
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function getLangProgress(state, langId) {
  return (
    state.progressByLang[langId] || {
      completedDays: {},
      streak: 0,
      lastCompletedDate: '',
    }
  );
}

export function getTotalStars(progress) {
  return Object.values(progress.completedDays || {}).reduce(
    (sum, item) => sum + (item.stars || 0),
    0
  );
}

export function getCompletedCount(progress) {
  return Object.keys(progress.completedDays || {}).length;
}
