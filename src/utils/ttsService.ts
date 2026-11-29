// Local, zero-dependency, zero-API-call Text-to-Speech (TTS) engine using the browser's built-in local speech synthesis models.
// Runs 100% locally on the device (macOS Siri/Samantha/Daniel, Windows Natural/Aria/Guy, Android/Chrome local models) with 0 network calls.

export interface TTSSettings {
  enabled: boolean;
  rate: number;
  pitch: number;
}

// Legacy robotic PlainTalk voices on Mac to avoid/deprioritize
const ROBOTIC_VOICE_NAMES = [
  'alex', 'fred', 'victoria', 'albert', 'bad news', 'bahh', 'bells', 'boing',
  'bubbles', 'cellos', 'deranged', 'good news', 'hysterical', 'junior',
  'kathy', 'pipe organ', 'princess', 'ralph', 'trinoids', 'whisper', 'zarvox'
];

class TTSService {
  private voices: SpeechSynthesisVoice[] = [];
  private enabled: boolean = true;
  private isSpeakingState: boolean = false;
  private isPausedState: boolean = false;
  private selectedVoiceURI: string | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speakingListeners: Set<(isSpeaking: boolean, isPaused: boolean) => void> = new Set();
  private enabledListeners: Set<(enabled: boolean) => void> = new Set();
  private voiceListeners: Set<(voices: SpeechSynthesisVoice[]) => void> = new Set();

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

      // Load preferred voice URI from localStorage
      try {
        const storedVoice = localStorage.getItem('chessglobe_tts_voice_uri');
        if (storedVoice) {
          this.selectedVoiceURI = storedVoice;
        }
      } catch (_) {}

      this.initVoices();
    }
  }

  private initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const updateVoices = () => {
      const allVoices = window.speechSynthesis.getVoices() || [];
      if (allVoices.length > 0) {
        this.voices = allVoices;
        this.voiceListeners.forEach(cb => cb(this.getAvailableVoices()));
      }
    };

    updateVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }

    // Resume speech synthesis on user interaction if browser suspended it
    const resumeSpeech = () => {
      if (window.speechSynthesis && window.speechSynthesis.paused && !this.isPausedState) {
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
    return this.isSpeakingState && !this.isPausedState;
  }

  public isPaused(): boolean {
    return this.isPausedState;
  }

  public pause(): void {
    if (!this.isSupported() || !this.isSpeakingState) return;
    try {
      window.speechSynthesis.pause();
      this.isPausedState = true;
      this.notifySpeakingListeners();
    } catch (_) {}
  }

  public resume(): void {
    if (!this.isSupported() || !this.isPausedState) return;
    try {
      window.speechSynthesis.resume();
      this.isPausedState = false;
      this.notifySpeakingListeners();
    } catch (_) {}
  }

  public getSelectedVoiceURI(): string | null {
    return this.selectedVoiceURI;
  }

  public setSelectedVoiceURI(uri: string): void {
    this.selectedVoiceURI = uri;
    try {
      localStorage.setItem('chessglobe_tts_voice_uri', uri);
    } catch (_) {}
    this.voiceListeners.forEach(cb => cb(this.getAvailableVoices()));
  }

  public onSpeakingChange(callback: (isSpeaking: boolean, isPaused: boolean) => void): () => void {
    this.speakingListeners.add(callback);
    callback(this.isSpeakingState, this.isPausedState);
    return () => this.speakingListeners.delete(callback);
  }

  public onEnabledChange(callback: (enabled: boolean) => void): () => void {
    this.enabledListeners.add(callback);
    callback(this.enabled);
    return () => this.enabledListeners.delete(callback);
  }

  public onVoicesChange(callback: (voices: SpeechSynthesisVoice[]) => void): () => void {
    this.voiceListeners.add(callback);
    callback(this.getAvailableVoices());
    return () => this.voiceListeners.delete(callback);
  }

  private notifySpeakingListeners() {
    this.speakingListeners.forEach(cb => cb(this.isSpeakingState, this.isPausedState));
  }

  private setSpeaking(speaking: boolean, paused: boolean = false) {
    if (this.isSpeakingState !== speaking || this.isPausedState !== paused) {
      this.isSpeakingState = speaking;
      this.isPausedState = paused;
      this.notifySpeakingListeners();
    }
  }

  // Score a voice based on how natural, expressive and clear it sounds
  private scoreVoice(voice: SpeechSynthesisVoice): number {
    let score = 0;
    const name = voice.name.toLowerCase();
    const lang = voice.lang.toLowerCase();

    // Must be English for our opening commentary
    if (lang.startsWith('en')) score += 50;
    if (lang.includes('en-us') || lang.includes('en-gb')) score += 15;

    // Highest rank: Google Chrome high-definition neural voices (warm, natural, human studio quality)
    if (name.includes('google')) score += 150;

    // Microsoft Natural neural voices
    if (name.includes('natural') || name.includes('online')) score += 140;

    // Apple Enhanced/Premium voices
    if (name.includes('enhanced') || name.includes('premium')) score += 120;

    // Siri voices
    if (name.includes('siri')) score += 110;

    // Modern high-quality named voices
    if (name.includes('daniel') || name.includes('samantha') || name.includes('ava') ||
        name.includes('oliver') || name.includes('karen') || name.includes('aria') ||
        name.includes('guy') || name.includes('jenny') || name.includes('serena')) {
      score += 60;
    }

    // Heavy penalty for legacy robotic PlainTalk Mac voices (Alex, Fred, etc.)
    for (const rob of ROBOTIC_VOICE_NAMES) {
      if (name.includes(rob)) {
        score -= 500;
        break;
      }
    }

    return score;
  }

  // Get filtered and sorted list of available English voices (highest quality first)
  public getAvailableVoices(): SpeechSynthesisVoice[] {
    if (this.voices.length === 0 && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }

    const englishVoices = this.voices.filter(v => v.lang.toLowerCase().startsWith('en'));
    const pool = englishVoices.length > 0 ? englishVoices : this.voices;

    // Sort by score descending (non-robotic, high-quality voices first)
    return [...pool].sort((a, b) => this.scoreVoice(b) - this.scoreVoice(a));
  }

  // Select best voice: user's custom pick if set, or the top natural voice
  private getBestVoice(): SpeechSynthesisVoice | null {
    const available = this.getAvailableVoices();
    if (available.length === 0) return null;

    if (this.selectedVoiceURI) {
      const match = available.find(v => v.voiceURI === this.selectedVoiceURI || v.name === this.selectedVoiceURI);
      if (match) return match;
    }

    return available[0] || null;
  }

  // Clean and prepare chess commentary so it sounds natural when spoken aloud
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
        clean = bracketMatch[1].trim();
      }
    } else {
      clean = clean.replace(/\[.*?\]/g, ' ');
    }

    // 2. Expand chess notation for fluid, natural speech
    clean = clean
      // Castling
      .replace(/\bO-O-O\b/gi, 'castles queenside')
      .replace(/\bO-O\b/gi, 'castles kingside')
      .replace(/\b0-0-0\b/g, 'castles queenside')
      .replace(/\b0-0\b/g, 'castles kingside')

      // Disambiguated piece captures (e.g. "Nbxd7", "Raxd1")
      .replace(/\b([NBRQK])([a-h1-8])[x×]([a-h][1-8])\b/g, (_, piece, fileOrRank, dest) => {
        const pieceName = piece === 'N' ? 'Knight' : piece === 'B' ? 'Bishop' : piece === 'R' ? 'Rook' : piece === 'Q' ? 'Queen' : 'King';
        return `${pieceName} ${fileOrRank} takes ${dest}`;
      })

      // Disambiguated piece moves (e.g. "Nbd7", "Rad1", "Nfd7", "Rfe8")
      .replace(/\b([NBRQK])([a-h1-8])([a-h][1-8])\b/g, (_, piece, fileOrRank, dest) => {
        const pieceName = piece === 'N' ? 'Knight' : piece === 'B' ? 'Bishop' : piece === 'R' ? 'Rook' : piece === 'Q' ? 'Queen' : 'King';
        return `${pieceName} ${fileOrRank} to ${dest}`;
      })

      // Standard piece captures: "Qxc2" -> "Queen takes c2", "Bxf7" -> "Bishop takes f7"
      .replace(/\bN[x×]([a-h][1-8])\b/g, 'Knight takes $1')
      .replace(/\bB[x×]([a-h][1-8])\b/g, 'Bishop takes $1')
      .replace(/\bR[x×]([a-h][1-8])\b/g, 'Rook takes $1')
      .replace(/\bQ[x×]([a-h][1-8])\b/g, 'Queen takes $1')
      .replace(/\bK[x×]([a-h][1-8])\b/g, 'King takes $1')

      // Pawn captures: "cxd4" -> "c takes d4", "exf6" -> "e takes f6"
      .replace(/\b([a-h])[x×]([a-h][1-8])\b/g, '$1 takes $2')

      // Standard piece moves: "Nf3" -> "Knight f3", "Bf4" -> "Bishop f4", "Qe2" -> "Queen e2"
      .replace(/\bN([a-h][1-8])\b/g, 'Knight $1')
      .replace(/\bB([a-h][1-8])\b/g, 'Bishop $1')
      .replace(/\bR([a-h][1-8])\b/g, 'Rook $1')
      .replace(/\bQ([a-h][1-8])\b/g, 'Queen $1')
      .replace(/\bK([a-h][1-8])\b/g, 'King $1')

      // Black move numbers: "3...Nc6" -> "Knight c6" or "3...e5" -> "e5"
      .replace(/\b([1-9][0-9]?)\.\.\.([A-Za-z0-9]+)\b/g, '$2')

      // White move numbers: "1. e4" -> "1. e4"
      .replace(/\b([1-9][0-9]?)\.\s*/g, '$1. ')

      // En passant
      .replace(/\be\.p\.\b/gi, 'en passant')

      // Checks and checkmates
      .replace(/\+/g, ' check')
      .replace(/#/g, ' checkmate')

      // Evaluations symbols
      .replace(/\+\/\-/g, ', White is winning, ')
      .replace(/\-\/\+/g, ', Black is winning, ')
      .replace(/\+\=/g, ', White is slightly better, ')
      .replace(/\=\+/g, ', Black is slightly better, ')

      // Annotations
      .replace(/\b\?\?\b/g, ', blunder, ')
      .replace(/\b\!\!\b/g, ', brilliant move, ')
      .replace(/\b\!\?\b/g, ', interesting move, ')
      .replace(/\b\?\!\b/g, ', inaccuracy, ')

      // Strip trailing punctuation artifacts
      .replace(/([a-h][1-8])[!?]+/g, '$1')
      .replace(/["“”'‘’]/g, '')
      .replace(/—/g, ', ')
      .replace(/;/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();

    return clean;
  }

  // Speak text with the selected natural local model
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
        this.setSpeaking(true, false);
        options?.onStart?.();
      };

      utterance.onend = () => {
        this.activeUtterance = null;
        this.setSpeaking(false, false);
        options?.onEnd?.();
      };

      utterance.onerror = (e) => {
        this.activeUtterance = null;
        this.setSpeaking(false, false);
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
      this.setSpeaking(false, false);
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
    this.setSpeaking(false, false);
  }
}

export const ttsService = new TTSService();
