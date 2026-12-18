"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Minimal Web Speech API typing (not in lib.dom for every TS version).
type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
};
type RecCtor = new () => Rec;

function ctor(): RecCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Voice dictation for the steer box. Progressive enhancement: `supported` is
 * false on the server and in browsers without the Web Speech API, and the mic is hidden.
 */
export function useDictation(language: "en" | "fi", onFinal: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Rec | null>(null);
  const cb = useRef(onFinal);
  cb.current = onFinal;

  // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection must run after hydration
  useEffect(() => setSupported(ctor() !== null), []);

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  const start = useCallback(() => {
    const C = ctor();
    if (!C) return;
    const r = new C();
    r.lang = language === "fi" ? "fi-FI" : "en-GB";
    r.continuous = false;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) cb.current(e.results[i][0].transcript.trim());
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  }, [language]);

  useEffect(() => () => rec.current?.stop(), []);
  return { supported, listening, start, stop };
}
