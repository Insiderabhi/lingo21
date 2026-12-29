import { WEEKS, DAY_META, STICKERS, VOICE_PRESETS } from './data/curriculumMeta.js';
import { BUILTIN_LANGUAGES, getWordsForDay, getAllLanguageWords } from './data/languages/index.js';
import {
  loadState,
  saveState,
  getLangProgress,
  getTotalStars,
  getCompletedCount,
} from './utils/storage.js';
import {
  playPop,
  playSuccess,
  playGentleRetry,
  playFanfare,
  speakText,
  isSpeechRecognitionSupported,
  listenOnce,
} from './utils/sound.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

function launchConfetti() {
  const layer = document.getElementById('confetti-layer');
  if (!layer) return;
  const colors = ['#F59E0B', '#0D9488', '#F43F5E', '#16A34A', '#0284C7', '#FACC15'];
  for (let i = 0; i < 42; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.45}s`;
    piece.style.animationDuration = `${1.6 + Math.random() * 1.1}s`;
    layer.appendChild(piece);
    setTimeout(() => piece.remove(), 3200);
  }
}

let state = loadState();
let view = 'home'; // 'home' | 'map' | 'lesson' | 'celebrate' | 'edit'
let activeDay = 1;
let lessonMode = 'learn'; // 'learn' | 'quiz' | 'speak'
let cardIndex = 0;
let cardFlipped = false;
let dayWords = [];

// Quiz state
let quizQuestions = [];
let quizIndex = 0;
let quizScore = 0;
let quizSelected = null;
let quizLocked = false;

// Speak state
let speakIndex = 0;
let speakListening = false;
let speakFeedback = '';
let lastRecognition = null;

// Celebration state
let celebrationData = { day: 1, stars: 3, score: 0, total: 0, newStickers: [] };

// Modal state
let modalType = null; // null | 'parent' | 'customLang' | 'name'

function getAllLanguages() {
  return [...BUILTIN_LANGUAGES, ...(state.customLanguages || [])];
}

function getActiveLanguage() {
  const all = getAllLanguages();
  return all.find((l) => l.id === state.selectedLangId) || BUILTIN_LANGUAGES[0];
}

function persist() {
  saveState(state);
}

function computeUnlockedStickers(progress) {
  const doneCount = getCompletedCount(progress);
  const stars = getTotalStars(progress);
  const done = progress.completedDays || {};
  const unlocked = new Set();
  if (done[1]) unlocked.add('first_day');
  if (doneCount >= 3) unlocked.add('streak_3');
  if (done[7]) unlocked.add('week_1');
  if (stars >= 15) unlocked.add('star_15');
  if (done[14]) unlocked.add('week_2');
  if (done[21]) unlocked.add('polyglot_21');
  return unlocked;
}

function buildQuizQuestions(words, lang) {
  const poolAll = getAllLanguageWords(lang, state.customWordsMap);
  const fallbackMeanings = [
    { meaning: 'Sun', emoji: '☀️' },
    { meaning: 'Water', emoji: '💧' },
    { meaning: 'Happy', emoji: '😄' },
    { meaning: 'Cat', emoji: '🐱' },
    { meaning: 'Book', emoji: '📚' },
  ];
  const distractorsPool = poolAll.length >= 4 ? poolAll : [...words, ...fallbackMeanings];

  return words.map((item, idx) => {
    const others = distractorsPool.filter(
      (candidate) => candidate.meaning.toLowerCase() !== item.meaning.toLowerCase()
    );
    const shuffledOthers = [...others].sort(() => Math.random() - 0.5).slice(0, 3);
    const options = [item, ...shuffledOthers].sort(() => Math.random() - 0.5);
    return {
      item,
      options,
      isListenOnly: idx % 3 === 1,
    };
  });
}

function getNextRecommendedDay(progress) {
  for (let d = 1; d <= 21; d++) {
    if (!progress.completedDays?.[d]) return d;
  }
  return 21;
}

function startLesson(dayNum) {
  const lang = getActiveLanguage();
  activeDay = dayNum;
  dayWords = getWordsForDay(lang, dayNum, state.customWordsMap);
  lessonMode = 'learn';
  cardIndex = 0;
  cardFlipped = false;
  quizQuestions = buildQuizQuestions(dayWords, lang);
  quizIndex = 0;
  quizScore = 0;
  quizSelected = null;
  quizLocked = false;
  speakIndex = 0;
  speakListening = false;
  speakFeedback = '';
  view = dayWords.length === 0 && lang.isCustom ? 'edit' : 'lesson';
  playPop(state.muted);
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function completeDay(score, total) {
  const lang = getActiveLanguage();
  const prevProgress = getLangProgress(state, lang.id);
  const prevUnlocked = computeUnlockedStickers(prevProgress);

  const ratio = total > 0 ? score / total : 1;
  const stars = ratio >= 0.85 ? 3 : ratio >= 0.55 ? 2 : 1;

  const today = getTodayIso();
  let newStreak = prevProgress.streak || 0;
  if (prevProgress.lastCompletedDate !== today) {
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    newStreak = prevProgress.lastCompletedDate === yesterday ? newStreak + 1 : Math.max(1, newStreak === 0 ? 1 : newStreak);
  }

  const prevDay = prevProgress.completedDays?.[activeDay];
  const updatedProgress = {
    completedDays: {
      ...(prevProgress.completedDays || {}),
      [activeDay]: {
        stars: Math.max(prevDay?.stars || 0, stars),
        completedAt: new Date().toISOString(),
      },
    },
    streak: newStreak,
    lastCompletedDate: today,
  };

  state.progressByLang[lang.id] = updatedProgress;
  persist();

  const nextUnlocked = computeUnlockedStickers(updatedProgress);
  const newStickers = STICKERS.filter((s) => nextUnlocked.has(s.id) && !prevUnlocked.has(s.id));

  celebrationData = { day: activeDay, stars, score, total, newStickers };
  view = 'celebrate';
  playFanfare(state.muted);
  launchConfetti();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- Render Helpers ---------- */
function renderTopbar() {
  const lang = getActiveLanguage();
  const progress = getLangProgress(state, lang.id);
  const stars = getTotalStars(progress);
  const doneCount = getCompletedCount(progress);

  return `
    <header class="topbar">
      <button class="brand-btn" id="btn-go-home" aria-label="Go to Lingo21 home">
        <img src="./assets/mascot.jpg" alt="Lingo21 toucan mascot" class="brand-logo" />
        <div>
          <div class="brand-name">Lingo21</div>
          <div class="brand-tag">21-Day Free Adventure</div>
        </div>
      </button>
      <div class="topbar-actions">
        <span class="stat-chip" title="Days completed in ${esc(lang.name)}">📅 ${doneCount}/21</span>
        <span class="stat-chip" title="Stars earned in ${esc(lang.name)}">⭐ ${stars}</span>
        <span class="stat-chip" title="Daily streak">🔥 ${progress.streak || 0}</span>
        <button class="icon-btn" id="btn-toggle-mute" title="${state.muted ? 'Unmute sounds' : 'Mute sounds'}">
          ${state.muted ? '🔇' : '🔊'}
        </button>
        <button class="icon-btn" id="btn-open-parent" title="For parents & how it stays 100% free">
          ℹ️ Parents
        </button>
      </div>
    </header>
  `;
}

function renderHomeView() {
  const allLangs = getAllLanguages();
  const activeLang = getActiveLanguage();
  const activeProgress = getLangProgress(state, activeLang.id);
  const nextDay = getNextRecommendedDay(activeProgress);
  const helloLine = state.kidName ? `Ready, ${esc(state.kidName)}? ` : '';

  const langCards = allLangs
    .map((lang) => {
      const p = getLangProgress(state, lang.id);
      const count = getCompletedCount(p);
      const pct = Math.round((count / 21) * 100);
      return `
        <button class="lang-card" data-select-lang="${esc(lang.id)}" style="--card-accent: ${esc(lang.accent || '#0D9488')}">
          <div class="lang-card-top">
            <span class="lang-flag">${esc(lang.flag)}</span>
            <span class="lang-greeting">${esc(lang.greeting)}</span>
          </div>
          <div class="lang-title">${esc(lang.name)}</div>
          <div class="lang-native">${esc(lang.nativeName)}</div>
          <div class="lang-tagline">${esc(lang.tagline || 'Custom 21-day adventure!')}</div>
          <div class="mini-progress-track">
            <div class="mini-progress-fill" style="width:${pct}%; background:${esc(lang.accent || '#0D9488')}"></div>
          </div>
          <div class="lang-progress-label">${count} of 21 days • ${getTotalStars(p)} ⭐</div>
        </button>
      `;
    })
    .join('');

  return `
    <section class="hero">
      <div class="hero-copy">
        <h1>${helloLine}Learn any language in 21 joyful days!</h1>
        <p class="hero-lead">
          Short 5-minute daily adventures made for kids—with real voice pronunciation,
          flip cards, fun quizzes, speaking games, and shiny stickers. <strong>100% free forever</strong>,
          no ads, no sign-up, works right in your browser.
        </p>
        <div class="hero-cta-row">
          <button class="btn btn-amber" id="btn-hero-start">
            ${activeLang.flag} Continue ${esc(activeLang.name)} — Day ${nextDay}
          </button>
          <button class="btn btn-ghost" id="btn-set-name">
            ${state.kidName ? `✏️ Hi, ${esc(state.kidName)}` : '😊 Add Kid Name'}
          </button>
        </div>
        <div class="hero-trust">
          <span>✓ \$0 Forever</span>
          <span>✓ Real Audio Voices</span>
          <span>✓ Any Language Builder</span>
          <span>✓ Saved on Device</span>
        </div>
      </div>
      <div class="hero-art-wrap">
        <div class="hero-mascot-frame">
          <img src="./assets/mascot.jpg" alt="Friendly toucan holding a colorful globe" />
        </div>
      </div>
    </section>

    <section aria-labelledby="pick-lang-heading">
      <div class="section-head">
        <div>
          <h2 id="pick-lang-heading">Pick your 21-day adventure</h2>
          <p>Choose a ready-made world below, or create a custom adventure for any language!</p>
        </div>
      </div>
      <div class="lang-grid">
        ${langCards}
        <button class="lang-card is-custom-add" id="btn-add-custom-lang">
          <div style="font-size:2.3rem; line-height:1;">➕</div>
          <div class="lang-title" style="color:var(--teal-dark)">Add Any Language</div>
          <div class="lang-tagline" style="margin:0;">Tamil, Telugu, Korean, Arabic, Portuguese &amp; more!</div>
        </button>
      </div>
    </section>
  `;
}

function renderMapView() {
  const lang = getActiveLanguage();
  const progress = getLangProgress(state, lang.id);
  const doneCount = getCompletedCount(progress);
  const pct = Math.round((doneCount / 21) * 100);
  const nextDay = getNextRecommendedDay(progress);
  const unlockedStickers = computeUnlockedStickers(progress);

  const weekBlocks = WEEKS.map((week) => {
    const weekDone = week.days.filter((d) => progress.completedDays?.[d]).length;
    const nodes = week.days
      .map((dayNum) => {
        const meta = DAY_META.find((m) => m.day === dayNum);
        const info = progress.completedDays?.[dayNum];
        const isDone = Boolean(info);
        const isNext = !isDone && dayNum === nextDay;
        const starsText = isDone
          ? '⭐'.repeat(info.stars || 1) + '☆'.repeat(3 - (info.stars || 1))
          : meta.isReview
            ? 'Review'
            : 'Start';
        return `
          <button
            class="day-node ${isDone ? 'is-done' : ''} ${isNext ? 'is-next' : ''} ${meta.isReview ? 'is-review' : ''}"
            data-open-day="${dayNum}"
          >
            <span class="day-num">Day ${dayNum}</span>
            <span class="day-emoji">${meta.emoji}</span>
            <span class="day-title">${esc(meta.title)}</span>
            <span class="day-stars">${starsText}</span>
          </button>
        `;
      })
      .join('');

    return `
      <div class="week-block">
        <div class="week-header">
          <div class="week-title-group">
            <div class="week-badge-icon" style="background:${week.bg}">${week.badgeEmoji}</div>
            <div>
              <h2>Week ${week.id}: ${esc(week.title)}</h2>
              <p>${esc(week.subtitle)}</p>
            </div>
          </div>
          <span class="week-pill" style="background:${week.bg}; color:${week.dark}">
            ${weekDone} / 7 completed
          </span>
        </div>
        <div class="day-grid">${nodes}</div>
      </div>
    `;
  }).join('');

  const stickerHtml = STICKERS.map((s) => {
    const ok = unlockedStickers.has(s.id);
    return `
      <div class="sticker-card ${ok ? 'is-unlocked' : ''}">
        <span class="s-emoji">${s.emoji}</span>
        <div class="s-label">${esc(s.label)}</div>
        <div class="s-req">${ok ? 'Unlocked! ✓' : esc(s.req)}</div>
      </div>
    `;
  }).join('');

  return `
    <div style="margin-top:16px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
      <button class="btn btn-ghost btn-sm" id="btn-back-home">← All Languages</button>
      ${
        lang.isCustom
          ? `<button class="btn btn-coral btn-sm" id="btn-delete-custom-lang">Delete Custom Language</button>`
          : ''
      }
    </div>

    <section class="map-banner">
      <div class="map-banner-left">
        <div class="map-flag-circle">${esc(lang.flag)}</div>
        <div>
          <h1>${esc(lang.name)} 21-Day Map</h1>
          <p>
            Say <strong>"${esc(lang.greeting)}"</strong>
            <button class="icon-btn" id="btn-speak-greeting" style="padding:3px 9px; font-size:0.8rem; margin-left:6px;">🔊 Hear</button>
          </p>
        </div>
      </div>
      <div class="map-progress-box">
        <div class="progress-meta">
          <span>Adventure Progress</span>
          <span>${pct}% (${doneCount}/21)</span>
        </div>
        <div class="progress-bar-lg">
          <div class="progress-bar-lg-fill" style="width:${pct}%"></div>
        </div>
        <div style="margin-top:10px;">
          <button class="btn btn-amber btn-sm" style="width:100%" data-open-day="${nextDay}">
            ▶ Play Day ${nextDay} Now
          </button>
        </div>
      </div>
    </section>

    ${weekBlocks}

    <section class="sticker-shelf">
      <div class="section-head" style="margin:0 0 6px;">
        <div>
          <h2>Sticker Trophy Shelf</h2>
          <p>Finish days and earn stars to unlock every shiny badge!</p>
        </div>
      </div>
      <div class="sticker-grid">${stickerHtml}</div>
    </section>
  `;
}

function renderLessonView() {
  const lang = getActiveLanguage();
  const meta = DAY_META.find((d) => d.day === activeDay);

  if (!dayWords || dayWords.length === 0) {
    return `
      <div class="lesson-wrap">
        <div class="lesson-topbar">
          <button class="btn btn-ghost btn-sm" id="btn-back-map">← 21-Day Map</button>
          <span class="stat-chip">Day ${activeDay}: ${esc(meta.title)}</span>
        </div>
        <div class="empty-state">
          <div style="font-size:2.6rem;">📝</div>
          <h2 style="margin:8px 0 6px;">No words added for Day ${activeDay} yet</h2>
          <p style="color:var(--ink-soft); margin:0 0 16px;">Add a few fun words for your custom language and start playing immediately!</p>
          <button class="btn btn-teal" id="btn-open-editor">➕ Add Words for Day ${activeDay}</button>
        </div>
      </div>
    `;
  }

  let bodyHtml = '';

  if (lessonMode === 'learn') {
    const item = dayWords[cardIndex] || dayWords[0];
    bodyHtml = `
      <div class="flashcard-stage">
        <button class="flashcard" id="btn-flip-card" aria-label="Tap to flip flashcard">
          <span class="flashcard-count">${cardIndex + 1} / ${dayWords.length}</span>
          <span class="flashcard-flip-hint">${cardFlipped ? 'Tap to see word' : 'Tap to flip'}</span>
          <div class="card-emoji">${esc(item.emoji || '✨')}</div>
          ${
            !cardFlipped
              ? `
                <div class="card-word">${esc(item.word)}</div>
                ${item.phonetic ? `<div class="card-phonetic">Say it: ${esc(item.phonetic)}</div>` : ''}
              `
              : `
                <div class="card-meaning">${esc(item.meaning)}</div>
                <div style="font-family:'Fredoka',sans-serif; font-size:1.25rem; color:var(--ink);">${esc(item.word)}</div>
                ${item.example ? `<div class="card-example">“${esc(item.example)}”</div>` : ''}
              `
          }
        </button>
      </div>

      <div class="audio-controls">
        <button class="btn btn-teal btn-sm" id="btn-listen-normal">🔊 Listen</button>
        <button class="btn btn-ghost btn-sm" id="btn-listen-slow">🐢 Slow Mode</button>
        <button class="btn btn-amber btn-sm" id="btn-flip-btn">🔄 Flip Card</button>
      </div>

      <div class="nav-controls">
        <button class="btn btn-ghost btn-sm" id="btn-prev-card" ${cardIndex === 0 ? 'disabled' : ''}>← Back</button>
        ${
          cardIndex < dayWords.length - 1
            ? `<button class="btn btn-teal" id="btn-next-card">Next Word →</button>`
            : `<button class="btn btn-amber" id="btn-go-quiz">🎮 Play Quiz Game →</button>`
        }
      </div>
    `;
  } else if (lessonMode === 'quiz') {
    const q = quizQuestions[quizIndex];
    const optionsHtml = q.options
      .map((opt) => {
        const isChosen = quizSelected === opt.meaning;
        const isCorrect = opt.meaning === q.item.meaning;
        let cls = 'quiz-opt';
        if (quizLocked) {
          if (isCorrect) cls += ' is-correct';
          else if (isChosen && !isCorrect) cls += ' is-wrong';
        }
        return `
          <button class="${cls}" data-quiz-answer="${esc(opt.meaning)}" ${quizLocked ? 'disabled' : ''}>
            <span>${esc(opt.emoji || '✨')}</span>
            <span>${esc(opt.meaning)}</span>
          </button>
        `;
      })
      .join('');

    bodyHtml = `
      <div class="quiz-card">
        <div style="display:flex; justify-content:space-between; font-weight:800; font-size:0.86rem; color:var(--ink-soft);">
          <span>Question ${quizIndex + 1} of ${quizQuestions.length}</span>
          <span>Score: ${quizScore} ⭐</span>
        </div>
        <div class="quiz-prompt-box">
          <div class="quiz-label">
            ${q.isListenOnly ? '🎧 Listen and pick the meaning!' : 'What does this mean?'}
          </div>
          <div class="quiz-word">${q.isListenOnly ? '🔊' : esc(q.item.word)}</div>
          <button class="btn btn-teal btn-sm" id="btn-quiz-speak">🔊 Play Audio</button>
          ${!q.isListenOnly && q.item.phonetic ? `<div style="margin-top:8px; color:var(--ink-soft); font-weight:700;">(${esc(q.item.phonetic)})</div>` : ''}
        </div>
        <div class="quiz-options">${optionsHtml}</div>
        ${
          quizLocked
            ? `
              <div class="quiz-feedback ${quizSelected === q.item.meaning ? 'good' : 'retry'}">
                ${
                  quizSelected === q.item.meaning
                    ? `🎉 Awesome! "${esc(q.item.word)}" means "${esc(q.item.meaning)}"!`
                    : `Nice try! "${esc(q.item.word)}" means "${esc(q.item.meaning)}".`
                }
              </div>
              <div style="text-align:center; margin-top:16px;">
                <button class="btn btn-amber" id="btn-quiz-next">
                  ${quizIndex < quizQuestions.length - 1 ? 'Next Question →' : '🏆 Finish Day ' + activeDay + '!'}
                </button>
              </div>
            `
            : ''
        }
      </div>
    `;
  } else {
    const item = dayWords[speakIndex] || dayWords[0];
    const supported = isSpeechRecognitionSupported();
    bodyHtml = `
      <div class="speak-box">
        <div class="quiz-label">Say It Out Loud (${speakIndex + 1} / ${dayWords.length})</div>
        <div class="card-emoji" style="margin:10px 0;">${esc(item.emoji || '🎤')}</div>
        <div class="card-word">${esc(item.word)}</div>
        ${item.phonetic ? `<div class="card-phonetic" style="display:inline-block; margin-top:6px;">${esc(item.phonetic)}</div>` : ''}
        <div style="color:var(--ink-soft); font-weight:700; margin:10px 0 18px;">Meaning: ${esc(item.meaning)}</div>

        <div class="audio-controls">
          <button class="btn btn-teal btn-sm" id="btn-speak-demo">🔊 Hear Example</button>
          ${
            supported
              ? `<button class="btn ${speakListening ? 'btn-coral' : 'btn-amber'}" id="btn-mic-practice">
                  ${speakListening ? '🎙️ Listening...' : '🎙️ Tap & Say It'}
                </button>`
              : `<span class="stat-chip">Say it aloud to your parent! (Mic works best in Chrome)</span>`
          }
        </div>

        ${speakFeedback ? `<div class="speak-result">${esc(speakFeedback)}</div>` : ''}

        <div class="nav-controls" style="margin-top:20px;">
          <button class="btn btn-ghost btn-sm" id="btn-speak-prev" ${speakIndex === 0 ? 'disabled' : ''}>← Back</button>
          ${
            speakIndex < dayWords.length - 1
              ? `<button class="btn btn-teal btn-sm" id="btn-speak-next">Next Word →</button>`
              : `<button class="btn btn-green btn-sm" id="btn-finish-from-speak">🎉 Finish Day ${activeDay}</button>`
          }
        </div>
      </div>
    `;
  }

  return `
    <div class="lesson-wrap">
      <div class="lesson-topbar">
        <button class="btn btn-ghost btn-sm" id="btn-back-map">← 21-Day Map</button>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <span class="stat-chip">${esc(lang.flag)} Day ${activeDay}: ${esc(meta.title)}</span>
          ${lang.isCustom ? `<button class="icon-btn" id="btn-open-editor">✏️ Edit Words</button>` : ''}
        </div>
      </div>

      <div class="mission-strip">
        <span style="font-size:1.3rem;">${meta.emoji}</span>
        <span><strong>Today’s Real-Life Mission:</strong> ${esc(meta.tip)}</span>
      </div>

      <div class="lesson-steps-bar" role="tablist">
        <button class="mode-tab ${lessonMode === 'learn' ? 'is-active' : ''}" data-mode="learn">1. Learn</button>
        <button class="mode-tab ${lessonMode === 'quiz' ? 'is-active' : ''}" data-mode="quiz">2. Quiz</button>
        <button class="mode-tab ${lessonMode === 'speak' ? 'is-active' : ''}" data-mode="speak">3. Speak</button>
      </div>

      ${bodyHtml}
    </div>
  `;
}

function renderCelebrateView() {
  const { day, stars, score, total, newStickers } = celebrationData;
  const lang = getActiveLanguage();
  const nextDay = Math.min(21, day + 1);

  return `
    <section class="celebration-card">
      <img src="./assets/mascot.jpg" alt="Happy toucan celebrating" class="celebration-mascot" />
      <h1 style="font-size:2.1rem; color:var(--ink);">
        ${day === 21 ? '🎓 21-Day Champion!' : `Woohoo! Day ${day} Done!`}
      </h1>
      <div class="big-stars">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <p style="color:var(--ink-soft); font-size:1.05rem; margin:0 0 18px;">
        ${
          total > 0
            ? `You got <strong>${score} out of ${total}</strong> right in ${esc(lang.name)}!`
            : `Amazing practice today in ${esc(lang.name)}!`
        }
      </p>
      ${
        newStickers.length > 0
          ? `
            <div style="background:var(--amber-soft); border:2px solid var(--amber); border-radius:20px; padding:14px; margin-bottom:20px;">
              <div style="font-weight:800; margin-bottom:6px;">New Sticker Unlocked!</div>
              <div style="display:flex; justify-content:center; gap:12px; flex-wrap:wrap;">
                ${newStickers.map((s) => `<span class="stat-chip">${s.emoji} ${esc(s.label)}</span>`).join('')}
              </div>
            </div>
          `
          : ''
      }
      <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap;">
        <button class="btn btn-ghost" id="btn-back-map">Back to Map</button>
        ${
          day < 21
            ? `<button class="btn btn-amber" data-open-day="${nextDay}">Play Day ${nextDay} →</button>`
            : `<button class="btn btn-teal" id="btn-go-home-finish">Try Another Language</button>`
        }
      </div>
    </section>
  `;
}

function renderCustomEditorView() {
  const lang = getActiveLanguage();
  const meta = DAY_META.find((d) => d.day === activeDay);
  const currentList = (state.customWordsMap[lang.id] || {})[activeDay] || [];

  const rowsHtml = currentList
    .map(
      (item, idx) => `
      <div class="word-row" data-row-idx="${idx}">
        <input class="field" name="emoji" value="${esc(item.emoji || '✨')}" aria-label="Emoji" />
        <input class="field" name="word" value="${esc(item.word || '')}" placeholder="Word in ${esc(lang.name)}" aria-label="Target word" />
        <input class="field" name="phonetic" value="${esc(item.phonetic || '')}" placeholder="How to say it" aria-label="Phonetic hint" />
        <input class="field" name="meaning" value="${esc(item.meaning || '')}" placeholder="English meaning" aria-label="English meaning" />
        <button class="icon-btn row-del" data-del-word="${idx}" title="Remove word">🗑️</button>
      </div>
    `
    )
    .join('');

  return `
    <div class="lesson-wrap">
      <div class="lesson-topbar">
        <button class="btn btn-ghost btn-sm" id="btn-back-map">← 21-Day Map</button>
        <span class="stat-chip">Editing ${esc(lang.flag)} ${esc(lang.name)} — Day ${activeDay}</span>
      </div>

      <div class="editor-card">
        <h2>${meta.emoji} ${esc(meta.title)} — Word Builder</h2>
        <p style="color:var(--ink-soft); margin:4px 0 16px;">
          Add any words you like! The app will automatically create flip cards, voice pronunciation, quizzes, and speaking practice for them.
        </p>

        <div id="editor-rows">${rowsHtml || '<p style="color:var(--ink-soft); font-weight:700;">No words yet. Click "Add Word Row" below!</p>'}</div>

        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:16px;">
          <button class="btn btn-ghost btn-sm" id="btn-add-word-row">➕ Add Word Row</button>
          <button class="btn btn-teal btn-sm" id="btn-save-words">💾 Save &amp; Play Day ${activeDay}</button>
        </div>
      </div>
    </div>
  `;
}

function renderModal() {
  const root = document.getElementById('modal-root');
  if (!modalType) {
    root.innerHTML = '';
    return;
  }

  let content = '';

  if (modalType === 'parent') {
    content = `
      <div class="modal-head">
        <h3>ℹ️ For Parents &amp; Educators</h3>
        <button class="icon-btn" id="btn-close-modal">✕</button>
      </div>
      <p style="margin-top:0; color:var(--ink-soft);">
        <strong>Lingo21</strong> turns language learning into a gentle, joyful 21-day habit for kids aged 4–12.
      </p>
      <ul style="padding-left:20px; color:var(--ink); display:grid; gap:8px; font-weight:600;">
        <li><strong>100% Free Forever:</strong> Static web app hosted on GitHub + Vercel. No subscriptions, no ads, no paid AI APIs.</li>
        <li><strong>Real Audio Voices:</strong> Uses your browser’s built-in Speech Synthesis (plus slow turtle mode for beginners).</li>
        <li><strong>Any Language Supported:</strong> Pick 6 full built-in languages or create custom 21-day decks for Tamil, Telugu, Arabic, Korean, Mandarin, Portuguese, and more.</li>
        <li><strong>Privacy First:</strong> All progress, streaks, and custom words stay right on this device using localStorage. Zero accounts required!</li>
      </ul>
      <div style="margin-top:18px; display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
        <button class="btn btn-coral btn-sm" id="btn-reset-progress">Reset All Progress</button>
        <button class="btn btn-teal btn-sm" id="btn-close-modal-ok">Got It!</button>
      </div>
    `;
  } else if (modalType === 'name') {
    content = `
      <div class="modal-head">
        <h3>😊 What’s the explorer’s name?</h3>
        <button class="icon-btn" id="btn-close-modal">✕</button>
      </div>
      <form id="form-kid-name" class="form-grid">
        <div>
          <label class="form-label" for="kid-name-input">First name or nickname</label>
          <input class="field" id="kid-name-input" value="${esc(state.kidName)}" placeholder="e.g. Aarav, Maya, Leo..." maxlength="24" />
        </div>
        <button class="btn btn-amber" type="submit">Save Name</button>
      </form>
    `;
  } else if (modalType === 'customLang') {
    const presetOptions = VOICE_PRESETS.map(
      (v) => `<option value="${v.code}">${esc(v.label)}</option>`
    ).join('');

    content = `
      <div class="modal-head">
        <h3>🌍 Create Any Language</h3>
        <button class="icon-btn" id="btn-close-modal">✕</button>
      </div>
      <p style="margin-top:0; color:var(--ink-soft); font-size:0.92rem;">
        Want to teach your child a family language or a brand new one? Create a custom 21-day adventure in seconds!
      </p>
      <form id="form-custom-lang" class="form-grid">
        <div>
          <label class="form-label" for="cl-name">Language Name</label>
          <input class="field" id="cl-name" placeholder="e.g. Tamil, Korean, Portuguese, Swahili" required maxlength="28" />
        </div>
        <div style="display:grid; grid-template-columns:1fr 90px; gap:10px;">
          <div>
            <label class="form-label" for="cl-greeting">Friendly Greeting</label>
            <input class="field" id="cl-greeting" placeholder="e.g. Vanakkam!" required maxlength="28" />
          </div>
          <div>
            <label class="form-label" for="cl-flag">Emoji</label>
            <input class="field" id="cl-flag" value="🌏" maxlength="4" />
          </div>
        </div>
        <div>
          <label class="form-label" for="cl-voice">Voice Pronunciation Code</label>
          <select class="field" id="cl-voice">${presetOptions}</select>
        </div>
        <button class="btn btn-teal" type="submit">Create 21-Day Adventure</button>
      </form>
    `;
  }

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        ${content}
      </div>
    </div>
  `;

  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') {
      modalType = null;
      renderModal();
    }
  });
  document.getElementById('btn-close-modal')?.addEventListener('click', () => {
    modalType = null;
    renderModal();
  });
  document.getElementById('btn-close-modal-ok')?.addEventListener('click', () => {
    modalType = null;
    renderModal();
  });
  document.getElementById('btn-reset-progress')?.addEventListener('click', () => {
    if (confirm('Reset all saved stars, streaks, and completed days?')) {
      state.progressByLang = {};
      persist();
      modalType = null;
      view = 'home';
      render();
    }
  });

  document.getElementById('form-kid-name')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.kidName = document.getElementById('kid-name-input').value.trim();
    persist();
    modalType = null;
    playPop(state.muted);
    render();
  });

  document.getElementById('form-custom-lang')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('cl-name').value.trim();
    const greeting = document.getElementById('cl-greeting').value.trim();
    const flag = document.getElementById('cl-flag').value.trim() || '🌏';
    const voiceCode = document.getElementById('cl-voice').value;
    if (!name) return;

    const id = `custom_${Date.now()}`;
    const newLang = {
      id,
      name,
      nativeName: greeting,
      flag,
      voiceCode,
      greeting,
      accent: '#0D9488',
      tagline: 'Custom family 21-day adventure!',
      isCustom: true,
    };

    state.customLanguages.push(newLang);
    state.customWordsMap[id] = {
      1: [
        { word: greeting, phonetic: '', meaning: 'Hello', emoji: '👋', example: '' },
      ],
    };
    state.selectedLangId = id;
    persist();
    modalType = null;
    view = 'map';
    playSuccess(state.muted);
    render();
  });
}

function bindEvents() {
  document.getElementById('btn-go-home')?.addEventListener('click', () => {
    view = 'home';
    playPop(state.muted);
    render();
  });
  document.getElementById('btn-go-home-finish')?.addEventListener('click', () => {
    view = 'home';
    render();
  });
  document.getElementById('btn-back-home')?.addEventListener('click', () => {
    view = 'home';
    playPop(state.muted);
    render();
  });
  document.getElementById('btn-back-map')?.addEventListener('click', () => {
    if (lastRecognition) try { lastRecognition.stop(); } catch {}
    view = 'map';
    playPop(state.muted);
    render();
  });
  document.getElementById('btn-toggle-mute')?.addEventListener('click', () => {
    state.muted = !state.muted;
    persist();
    render();
  });
  document.getElementById('btn-open-parent')?.addEventListener('click', () => {
    modalType = 'parent';
    playPop(state.muted);
    renderModal();
  });
  document.getElementById('btn-set-name')?.addEventListener('click', () => {
    modalType = 'name';
    playPop(state.muted);
    renderModal();
  });
  document.getElementById('btn-add-custom-lang')?.addEventListener('click', () => {
    modalType = 'customLang';
    playPop(state.muted);
    renderModal();
  });

  document.getElementById('btn-hero-start')?.addEventListener('click', () => {
    const p = getLangProgress(state, getActiveLanguage().id);
    startLesson(getNextRecommendedDay(p));
  });

  document.querySelectorAll('[data-select-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedLangId = btn.dataset.selectLang;
      persist();
      view = 'map';
      playPop(state.muted);
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  document.querySelectorAll('[data-open-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      startLesson(Number(btn.dataset.openDay));
    });
  });

  document.getElementById('btn-speak-greeting')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    speakText(lang.greeting, lang.voiceCode, 0.9);
  });

  document.getElementById('btn-delete-custom-lang')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    if (!lang.isCustom) return;
    if (confirm(`Delete custom language "${lang.name}" and its words?`)) {
      state.customLanguages = state.customLanguages.filter((l) => l.id !== lang.id);
      delete state.customWordsMap[lang.id];
      delete state.progressByLang[lang.id];
      state.selectedLangId = BUILTIN_LANGUAGES[0].id;
      persist();
      view = 'home';
      render();
    }
  });

  // Lesson mode tabs
  document.querySelectorAll('[data-mode]').forEach((tab) => {
    tab.addEventListener('click', () => {
      lessonMode = tab.dataset.mode;
      speakFeedback = '';
      playPop(state.muted);
      render();
    });
  });

  // Flashcard controls
  const toggleFlip = () => {
    cardFlipped = !cardFlipped;
    playPop(state.muted);
    render();
  };
  document.getElementById('btn-flip-card')?.addEventListener('click', toggleFlip);
  document.getElementById('btn-flip-btn')?.addEventListener('click', toggleFlip);

  document.getElementById('btn-listen-normal')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    speakText(dayWords[cardIndex].word, lang.voiceCode, 0.92);
  });
  document.getElementById('btn-listen-slow')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    speakText(dayWords[cardIndex].word, lang.voiceCode, 0.62);
  });
  document.getElementById('btn-prev-card')?.addEventListener('click', () => {
    if (cardIndex > 0) {
      cardIndex--;
      cardFlipped = false;
      playPop(state.muted);
      render();
    }
  });
  document.getElementById('btn-next-card')?.addEventListener('click', () => {
    if (cardIndex < dayWords.length - 1) {
      cardIndex++;
      cardFlipped = false;
      playPop(state.muted);
      render();
    }
  });
  document.getElementById('btn-go-quiz')?.addEventListener('click', () => {
    lessonMode = 'quiz';
    quizIndex = 0;
    quizScore = 0;
    quizSelected = null;
    quizLocked = false;
    playPop(state.muted);
    render();
  });

  // Quiz controls
  document.getElementById('btn-quiz-speak')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    speakText(quizQuestions[quizIndex].item.word, lang.voiceCode, 0.88);
  });

  document.querySelectorAll('[data-quiz-answer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (quizLocked) return;
      const chosen = btn.dataset.quizAnswer;
      const current = quizQuestions[quizIndex];
      quizSelected = chosen;
      quizLocked = true;
      if (chosen === current.item.meaning) {
        quizScore++;
        playSuccess(state.muted);
      } else {
        playGentleRetry(state.muted);
      }
      render();
    });
  });

  document.getElementById('btn-quiz-next')?.addEventListener('click', () => {
    if (quizIndex < quizQuestions.length - 1) {
      quizIndex++;
      quizSelected = null;
      quizLocked = false;
      playPop(state.muted);
      render();
    } else {
      completeDay(quizScore, quizQuestions.length);
    }
  });

  // Speak controls
  document.getElementById('btn-speak-demo')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    speakText(dayWords[speakIndex].word, lang.voiceCode, 0.85);
  });
  document.getElementById('btn-mic-practice')?.addEventListener('click', () => {
    if (speakListening) return;
    const lang = getActiveLanguage();
    const target = dayWords[speakIndex].word.toLowerCase().trim();
    speakListening = true;
    speakFeedback = 'Listening... go ahead and say the word!';
    render();

    lastRecognition = listenOnce(lang.voiceCode, {
      onResult: (alts) => {
        const heard = alts[0] || '';
        const matched = alts.some((a) =>
          a.toLowerCase().includes(target.slice(0, Math.max(2, Math.floor(target.length * 0.6))))
        );
        speakListening = false;
        if (matched) {
          speakFeedback = `🎉 Superstar! You said "${heard}"!`;
          playSuccess(state.muted);
        } else {
          speakFeedback = `Nice try! I heard "${heard}". Tap 🔊 to hear it again!`;
          playPop(state.muted);
        }
        render();
      },
      onError: () => {
        speakListening = false;
        speakFeedback = 'Oops, could not hear clearly. Try tapping again!';
        render();
      },
      onEnd: () => {
        if (speakListening) {
          speakListening = false;
          render();
        }
      },
    });
  });
  document.getElementById('btn-speak-prev')?.addEventListener('click', () => {
    if (speakIndex > 0) {
      speakIndex--;
      speakFeedback = '';
      render();
    }
  });
  document.getElementById('btn-speak-next')?.addEventListener('click', () => {
    if (speakIndex < dayWords.length - 1) {
      speakIndex++;
      speakFeedback = '';
      render();
    }
  });
  document.getElementById('btn-finish-from-speak')?.addEventListener('click', () => {
    completeDay(dayWords.length, dayWords.length);
  });

  // Custom editor
  document.getElementById('btn-open-editor')?.addEventListener('click', () => {
    view = 'edit';
    render();
  });

  const collectEditorRows = () => {
    const rows = Array.from(document.querySelectorAll('#editor-rows .word-row'));
    return rows
      .map((row) => ({
        emoji: row.querySelector('[name="emoji"]').value.trim() || '✨',
        word: row.querySelector('[name="word"]').value.trim(),
        phonetic: row.querySelector('[name="phonetic"]').value.trim(),
        meaning: row.querySelector('[name="meaning"]').value.trim(),
        example: '',
      }))
      .filter((item) => item.word && item.meaning);
  };

  document.getElementById('btn-add-word-row')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    const existing = Array.from(document.querySelectorAll('#editor-rows .word-row')).map((row) => ({
      emoji: row.querySelector('[name="emoji"]').value,
      word: row.querySelector('[name="word"]').value,
      phonetic: row.querySelector('[name="phonetic"]').value,
      meaning: row.querySelector('[name="meaning"]').value,
      example: '',
    }));
    existing.push({ emoji: '✨', word: '', phonetic: '', meaning: '', example: '' });
    if (!state.customWordsMap[lang.id]) state.customWordsMap[lang.id] = {};
    state.customWordsMap[lang.id][activeDay] = existing;
    persist();
    render();
  });

  document.querySelectorAll('[data-del-word]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.delWord);
      const lang = getActiveLanguage();
      const list = (state.customWordsMap[lang.id] || {})[activeDay] || [];
      list.splice(idx, 1);
      if (!state.customWordsMap[lang.id]) state.customWordsMap[lang.id] = {};
      state.customWordsMap[lang.id][activeDay] = list;
      persist();
      render();
    });
  });

  document.getElementById('btn-save-words')?.addEventListener('click', () => {
    const lang = getActiveLanguage();
    const cleaned = collectEditorRows();
    if (!state.customWordsMap[lang.id]) state.customWordsMap[lang.id] = {};
    state.customWordsMap[lang.id][activeDay] = cleaned;
    persist();
    playSuccess(state.muted);
    startLesson(activeDay);
  });
}

function render() {
  const app = document.getElementById('app');
  let main = '';
  if (view === 'home') main = renderHomeView();
  else if (view === 'map') main = renderMapView();
  else if (view === 'lesson') main = renderLessonView();
  else if (view === 'celebrate') main = renderCelebrateView();
  else if (view === 'edit') main = renderCustomEditorView();

  app.innerHTML = `
    ${renderTopbar()}
    <main>${main}</main>
    <footer class="footer-note">
      Lingo21 • Built for curious kids everywhere • 100% free on GitHub &amp; Vercel • No ads, no accounts
    </footer>
  `;

  renderModal();
  bindEvents();
}

// Warm up browser voices list
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}

render();
