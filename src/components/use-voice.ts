"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// TypeScript does not ship types for this browser API yet.
interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const { SpeechRecognition, webkitSpeechRecognition } = window as unknown as Record<
    string,
    RecognitionClass | undefined
  >;
  return SpeechRecognition ?? webkitSpeechRecognition;
}

const PROBLEMS: Record<string, string> = {
  "not-allowed": "Allow the microphone in your browser to talk to Genie.",
  "no-speech": "I did not hear anything. Please try again.",
};

/** Indian English also copes with Hinglish, and writes it in Latin letters. */
const LANGUAGE = "en-IN";

export function speak(text: string): void {
  const speech = new SpeechSynthesisUtterance(text.replaceAll("₹", "rupees "));
  speech.lang = LANGUAGE;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(speech);
}

/** Listens for one sentence. `onHeard` gets the words so far, then the final ones. */
export function useVoice(onHeard: (text: string, final: boolean) => void) {
  const recognition = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const supported = useSyncExternalStore(
    () => () => {},
    () => recognitionClass() !== undefined,
    () => false,
  );

  useEffect(
    () => () => {
      recognition.current?.abort();
      window.speechSynthesis?.cancel();
    },
    [],
  );

  function toggle() {
    if (listening) {
      recognition.current?.abort();
      return;
    }
    // Do not let the microphone pick up Genie's own voice.
    window.speechSynthesis?.cancel();
    setProblem(null);
    let heard = "";
    const session = new (recognitionClass()!)();
    session.lang = LANGUAGE;
    session.interimResults = true;
    session.onresult = ({ results }) => {
      heard = Array.from(results, (result) => result[0].transcript).join("");
      onHeard(heard, false);
    };
    session.onerror = ({ error }) => {
      heard = "";
      if (error !== "aborted") {
        setProblem(PROBLEMS[error] ?? "Voice is not working right now. Please type instead.");
      }
    };
    session.onend = () => {
      setListening(false);
      if (heard.trim()) onHeard(heard, true);
    };
    recognition.current = session;
    session.start();
    setListening(true);
  }

  return { supported, listening, problem, toggle };
}
