export function playChime(type: 'COMPRA' | 'VENDA'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const freqs = type === 'COMPRA' ? [523.25, 659.25, 783.99] : [659.25, 523.25, 440.0];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.1;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.18);
    });
  } catch {
    // Ignore browser audio context restrictions
  }
}

export function speakTradeAlert(side: 'COMPRA' | 'VENDA', price?: number | null): void {
  playChime(side);

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const baseText = side === 'COMPRA' ? 'Compra agora' : 'Venda agora';
    const fullText =
      typeof price === 'number' && Number.isFinite(price)
        ? `${baseText}. Gatilho confirmado no Mini Dólar em ${price.toFixed(1)} pontos.`
        : `${baseText}. Gatilho confirmado no Mini Dólar.`;

    const utterance = new SpeechSynthesisUtterance(fullText);
    utterance.lang = 'pt-BR';
    utterance.rate = 1.05;
    utterance.pitch = side === 'COMPRA' ? 1.08 : 0.96;

    const voices = window.speechSynthesis.getVoices();
    const ptVoice = voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
    if (ptVoice) utterance.voice = ptVoice;

    window.speechSynthesis.speak(utterance);
  } catch {
    // Graceful fallback if speech synthesis is unavailable
  }
}
