// Local, zero-dependency, zero-API-call Text-to-Speech (TTS) engine using the browser's built-in local speech synthesis models.
// Runs 100% locally on the device (macOS Siri/Samantha/Daniel, Windows Natural/Aria/Guy, Android/Chrome local models) with 0 network calls.

export interface TTSSettings {
  enabled: boolean;
  rate: number;
  pitch: number;
}

class TTSService {
  private voices: SpeechSynthesisVoice[] = [];
  private enabled: boolean = true;
  private isSpeakingState: boolean = false;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speakingListeners: Set<(isSpeaking: boolean) => void> = new Set();
  private enabledListeners: Set<(enabled: boolean) => void> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      // Load enabled preference from localStorage (default to true)
      try {
        const stored = localStorage.getItem('chessglobe_tts_enabled');
        if (stored !== null) {
          this.enabled = stored === 'true';
        }
      } catch (_) {
        this.enabled = true;
      }

      this.initVoices();
    }
  }

  private initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const updateVoices = () => {
      this.voices = window.speechSynthesis.getVoices() || [];
    };

    updateVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }

    // Resume speech synthesis on user interaction if browser suspended it
    const resumeSpeech = () => {
      if (window.speechSynthesis && window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    };
    window.addEventListener('click', resumeSpeech);
    window.addEventListener('keydown', resumeSpeech);
  }

  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      'SpeechSynthesisUtterance' in window
    );
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(value: boolean): void {
    this.enabled = value;
    try {
      localStorage.setItem('chessglobe_tts_enabled', String(value));
    } catch (_) {}
    if (!value) {
      this.stop();
    }
    this.enabledListeners.forEach(listener => listener(value));
  }

  public toggleEnabled(): boolean {
    const next = !this.enabled;
    this.setEnabled(next);
    return next;
  }

  public isSpeaking(): boolean {
    return this.isSpeakingState;
  }

  public onSpeakingChange(callback: (isSpeaking: boolean) => void): () => void {
    this.speakingListeners.add(callback);
    callback(this.isSpeakingState);
    return () => this.speakingListeners.delete(callback);
  }

  public onEnabledChange(callback: (enabled: boolean) => void): () => void {
    this.enabledListeners.add(callback);
    callback(this.enabled);
    return () => this.enabledListeners.delete(callback);
  }

  private setSpeaking(val: boolean) {
    if (this.isSpeakingState !== val) {
      this.isSpeakingState = val;
      this.speakingListeners.forEach(cb => cb(val));
    }
  }

  // Select the highest quality local natural English voice available on this machine
  private getBestVoice(): SpeechSynthesisVoice | null {
    if (this.voices.length === 0 && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    if (this.voices.length === 0) return null;

    const englishVoices = this.voices.filter(v => v.lang.toLowerCase().startsWith('en'));
    const pool = englishVoices.length > 0 ? englishVoices : this.voices;

    // Score voices for naturalness and clarity
    let bestVoice: SpeechSynthesisVoice | null = null;
    let highestScore = -1;

    for (const voice of pool) {
      let score = 0;
      const name = voice.name.toLowerCase();

      // Prefer English
      if (voice.lang.toLowerCase().startsWith('en')) score += 50;
      if (voice.lang.toLowerCase().includes('en-us') || voice.lang.toLowerCase().includes('en-gb')) score += 15;

      // Prefer local models/services
      if (voice.localService) score += 20;

      // Natural/Enhanced/Premium neural local voices
      if (name.includes('natural')) score += 40;
      if (name.includes('siri')) score += 35;
      if (name.includes('enhanced') || name.includes('premium')) score += 30;
      if (name.includes('daniel') || name.includes('samantha') || name.includes('oliver') || name.includes('karen')) score += 25;
      if (name.includes('google')) score += 20;
      if (name.includes('aria') || name.includes('guy') || name.includes('jenny')) score += 20;
      if (voice.default) score += 10;

      if (score > highestScore) {
        highestScore = score;
        bestVoice = voice;
      }
    }

    return bestVoice || pool[0] || null;
  }

  // Clean and prepare chess commentary so it sounds natural when spoken
  public cleanChessCommentary(text: string): string {
    if (!text) return '';

    let clean = text.trim();

    // 1. Remove bracketed headers like "[Line 1: Beginner's Mistake 3...Nc6?]" if followed by text
    const bracketMatch = clean.match(/^\[(.*?)\]\s*(.*)$/s);
    if (bracketMatch) {
      const rest = bracketMatch[2].trim();
      if (rest.length > 0) {
        clean = rest;
      } else {
        // If the entire text was bracketed, just strip the brackets
        clean = bracketMatch[1].trim();
      }
    } else {
      // Remove inline bracket tags [tag]
      clean = clean.replace(/\[.*?\]/g, ' ');
    }

    // 2. Expand chess notation for fluid speech
    clean = clean
      // Castling
      .replace(/\bO-O-O\b/g, 'castles queenside')
      .replace(/\bO-O\b/g, 'castles kingside')
      .replace(/\b0-0-0\b/g, 'castles queenside')
      .replace(/\b0-0\b/g, 'castles kingside')

      // Move numbers like "1...e5" or "3...Nc6" -> "move 3, Knight c6"
      .replace(/\b([1-9][0-9]?)\.\.\.([A-Za-z0-9]+)\b/g, '$2')

      // Piece captures: "Nxd4" -> "Knight takes d4", "Bxf7+" -> "Bishop takes f7 check"
      .replace(/\bN[x×]([a-h][1-8])\b/g, 'Knight takes $1')
      .replace(/\bB[x×]([a-h][1-8])\b/g, 'Bishop takes $1')
      .replace(/\bR[x×]([a-h][1-8])\b/g, 'Rook takes $1')
      .replace(/\bQ[x×]([a-h][1-8])\b/g, 'Queen takes $1')
      .replace(/\bK[x×]([a-h][1-8])\b/g, 'King takes $1')
      .replace(/\b([a-h])[x×]([a-h][1-8])\b/g, '$1 takes $2')

      // Piece moves: "Nf3" -> "Knight f3", "Bf4" -> "Bishop f4"
      .replace(/\bN([a-h][1-8])\b/g, 'Knight $1')
      .replace(/\bB([a-h][1-8])\b/g, 'Bishop $1')
      .replace(/\bR([a-h][1-8])\b/g, 'Rook $1')
      .replace(/\bQ([a-h][1-8])\b/g, 'Queen $1')
      .replace(/\bK([a-h][1-8])\b/g, 'King $1')

      // Checks and mates
      .replace(/\+/g, ' check')
      .replace(/#/g, ' checkmate')

      // Punctuation clean-up (remove trailing chess annotation symbols like !?, !!, ??, ! and ?)
      .replace(/([a-h][1-8])[!?]+/g, '$1')
      .replace(/["“”'‘’]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    return clean;
  }

  // Speak text with local model
  public speak(
    rawText: string,
    options?: { onStart?: () => void; onEnd?: () => void; onError?: () => void }
  ): void {
    if (!this.isSupported() || !this.enabled) return;

    const cleanedText = this.cleanChessCommentary(rawText);
    if (!cleanedText) return;

    // Stop any in-progress speech first
    this.stop();

    try {
      const utterance = new SpeechSynthesisUtterance(cleanedText);
      const voice = this.getBestVoice();
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = 'en-US';
      }

      // Slightly tuned pacing for calm, authoritative chess narration
      utterance.rate = 0.95;
      utterance.pitch = 1.0;

      // Retain reference on instance to prevent premature garbage collection in Chromium
      this.activeUtterance = utterance;

      utterance.onstart = () => {
        this.setSpeaking(true);
        options?.onStart?.();
      };

      utterance.onend = () => {
        this.activeUtterance = null;
        this.setSpeaking(false);
        options?.onEnd?.();
      };

      utterance.onerror = (e) => {
        // "canceled" or "interrupted" is normal when skipping to next move
        this.activeUtterance = null;
        this.setSpeaking(false);
        if (e.error !== 'canceled' && e.error !== 'interrupted') {
          options?.onError?.();
        }
      };

      // Ensure speech synthesis is active
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      window.speechSynthesis.speak(utterance);
    } catch (_) {
      this.setSpeaking(false);
      this.activeUtterance = null;
    }
  }

  // Immediately cancel any speech
  public stop(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
    this.activeUtterance = null;
    this.setSpeaking(false);
  }
}

export const ttsService = new TTSService();
