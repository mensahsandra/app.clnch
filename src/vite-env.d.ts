/// <reference types="vite/client" />
import type * as _React from 'react';

declare global {
  namespace React {
    type ReactNode = _React.ReactNode;
    type ReactElement = _React.ReactElement;
    type CSSProperties = _React.CSSProperties;
    type MouseEvent<T = Element> = _React.MouseEvent<T>;
    type KeyboardEvent<T = Element> = _React.KeyboardEvent<T>;
    type FormEvent<T = Element> = _React.FormEvent<T>;
    type ChangeEvent<T = Element> = _React.ChangeEvent<T>;
    type DragEvent<T = Element> = _React.DragEvent<T>;
    type ComponentType<P = {}> = _React.ComponentType<P>;
    type ElementType<P = any> = _React.ElementType<P>;
    type Key = _React.Key;
  }
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
  type SpeechRecognition = any;
  type SpeechRecognitionEvent = any;
  var SpeechRecognition: any;
  var SpeechRecognitionEvent: any;
  var chrome: any;
}

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_FIRECRAWL_API_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

