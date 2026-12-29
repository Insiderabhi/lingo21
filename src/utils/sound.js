// Zero-cost synthesized sound effects using Web Audio API
// No external MP3 files required!

let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playTone(freq, duration = 0.12, type = 'sine', volume = 0.12, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playPop(muted = false) {
  if (muted) return;
  playTone(520, 0.07, 'triangle', 0.09);
}

export function playSuccess(muted = false) {
  if (muted) return;
  playTone(523.25, 0.11, 'triangle', 0.12, 0);
  playTone(659.25, 0.14, 'triangle', 0.12, 0.08);
  playTone(783.99, 0.22, 'triangle', 0.12, 0.16);
}

export function playGentleRetry(muted = false) {
  if (muted) return;
  playTone(280, 0.13, 'sine', 0.1, 0);
  playTone(220, 0.18, 'sine', 0.08, 0.1);
}

export function playFanfare(muted = false) {
  if (muted) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => {
    playTone(n, i === 3 ? 0.36 : 0.14, 'triangle', 0.13, i * 0.09);
  });
}

// Browser Web Speech API pronunciation (100% free, built into modern browsers)
export function speakText(text, langCode = 'es-ES', rate = 0.92, onEnd) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    if (onEnd) onEnd(false);
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langCode;
    utterance.rate = rate;
    utterance.pitch = 1.05;

    const voices = window.speechSynthesis.getVoices();
    const exactMatch = voices.find((v) => v.lang.toLowerCase() === langCode.toLowerCase());
    const prefix = langCode.split('-')[0].toLowerCase();
    const prefixMatch = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (exactMatch || prefixMatch) {
      utterance.voice = exactMatch || prefixMatch;
    }

    utterance.onend = () => {
      if (onEnd) onEnd(true);
    };
    utterance.onerror = () => {
      if (onEnd) onEnd(false);
    };

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    if (onEnd) onEnd(false);
    return false;
  }
}

export function isSpeechRecognitionSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function listenOnce(langCode, { onResult, onError, onEnd }) {
  if (!isSpeechRecognitionSupported()) {
    onError?.('Speech mic is not supported in this browser.');
    return null;
  }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new SR();
  recognition.lang = langCode;
  recognition.interimResults = false;
  recognition.maxAlternatives = 3;

  recognition.onresult = (event) => {
    const results = [];
    for (let i = 0; i < event.results[0].length; i++) {
      results.push(event.results[0][i].transcript);
    }
    onResult?.(results);
  };
  recognition.onerror = (event) => {
    onError?.(event.error || 'Could not hear clearly. Try again!');
  };
  recognition.onend = () => {
    onEnd?.();
  };

  recognition.start();
  return recognition;
}
