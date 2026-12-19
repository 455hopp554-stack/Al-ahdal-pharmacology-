import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { getScopedLocalStorageKey } from '../utils/storageScope';

export type VoiceRecognitionLang = 'ar-SA' | 'en-US';

const VOICE_LANG_STORAGE_KEY = 'pharmacology_voice_lang_v1';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function cleanSpeechTranscript(raw: string): string {
  return raw
    .replace(/[\u061F\u060C؟.,!;:"""''`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSavedVoiceLang(): VoiceRecognitionLang {
  try {
    const saved = localStorage.getItem(getScopedLocalStorageKey(VOICE_LANG_STORAGE_KEY));
    if (saved === 'en-US' || saved === 'ar-SA') return saved;
  } catch {
    // Ignore storage error
  }
  return 'ar-SA';
}

interface VoiceSearchButtonProps {
  onTranscript: (text: string, isFinal: boolean) => void;
  className?: string;
  size?: 'sm' | 'md';
  showLangToggle?: boolean;
}

export const VoiceSearchButton: React.FC<VoiceSearchButtonProps> = ({
  onTranscript,
  className = '',
  size = 'sm',
  showLangToggle = true,
}) => {
  const [lang, setLang] = useState<VoiceRecognitionLang>(() => getSavedVoiceLang());
  const [listening, setListening] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const isSupported = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup errors
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!errorMsg) return;
    const t = window.setTimeout(() => setErrorMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [errorMsg]);

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop error
    }
    setListening(false);
  };

  const toggleLanguage = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const next: VoiceRecognitionLang = lang === 'ar-SA' ? 'en-US' : 'ar-SA';
    setLang(next);
    try {
      localStorage.setItem(getScopedLocalStorageKey(VOICE_LANG_STORAGE_KEY), next);
    } catch {
      // Ignore storage error
    }
    if (listening) {
      stopListening();
    }
  };

  const handleToggleMic = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (listening) {
      stopListening();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg('البحث الصوتي غير مدعوم في هذا المتصفح. جرّب Chrome أو Edge.');
      return;
    }

    setErrorMsg(null);
    try {
      const recognition = new Ctor();
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setListening(true);
      };

      recognition.onresult = (event) => {
        let combined = '';
        let hasFinal = false;
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          if (res?.[0]?.transcript) {
            combined += `${res[0].transcript} `;
          }
          if (res?.isFinal) {
            hasFinal = true;
          }
        }
        const cleaned = cleanSpeechTranscript(combined);
        if (cleaned) {
          onTranscriptRef.current(cleaned, hasFinal);
        }
      };

      recognition.onerror = (event) => {
        setListening(false);
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setErrorMsg('يرجى السماح بإذن الميكروفون لاستخدام البحث الصوتي.');
        } else if (code === 'no-speech') {
          setErrorMsg('لم يتم التقاط صوت واضح — حاول التحدث بالقرب من الميكروفون.');
        } else if (code === 'network') {
          setErrorMsg('يتطلب التعرف على الصوت اتصالاً بالإنترنت في هذا المتصفح.');
        } else if (code && code !== 'aborted') {
          setErrorMsg('تعذر تشغيل البحث الصوتي حالياً.');
        }
      };

      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setListening(false);
      setErrorMsg('تعذر بدء التسجيل الصوتي.');
    }
  };

  const btnPad = size === 'md' ? 'p-2' : 'p-1.5';
  const iconSize = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <div className={`relative inline-flex items-center gap-0.5 ${className}`}>
      {showLangToggle && (
        <button
          type="button"
          onClick={toggleLanguage}
          className="px-1.5 py-0.5 rounded-md text-[10px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors leading-tight"
          title={
            lang === 'ar-SA'
              ? 'لغة البحث الصوتي: العربية (اضغط للتبديل إلى الإنجليزية)'
              : 'لغة البحث الصوتي: الإنجليزية (اضغط للتبديل إلى العربية)'
          }
          aria-label="تبديل لغة البحث الصوتي"
        >
          {lang === 'ar-SA' ? 'ع' : 'EN'}
        </button>
      )}

      <button
        type="button"
        onClick={handleToggleMic}
        className={`${btnPad} rounded-lg transition-all relative ${
          listening
            ? 'bg-rose-600 text-white shadow-sm ring-2 ring-rose-400/50 animate-pulse'
            : isSupported
              ? 'text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40'
              : 'text-slate-300 dark:text-slate-600'
        }`}
        title={
          listening
            ? 'جاري الاستماع... اضغط للإيقاف'
            : `البحث بالصوت (${lang === 'ar-SA' ? 'العربية' : 'English'}) بالاسم العلمي أو التجاري`
        }
        aria-label="البحث بالصوت"
      >
        {listening ? <MicOff className={iconSize} /> : <Mic className={iconSize} />}
      </button>

      {errorMsg && (
        <div
          role="status"
          className="absolute top-full left-0 mt-1.5 z-50 w-56 p-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-[11px] leading-snug shadow-xl border border-slate-700"
        >
          {errorMsg}
        </div>
      )}
    </div>
  );
};
