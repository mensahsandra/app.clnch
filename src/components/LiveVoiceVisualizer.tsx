import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Square, Volume2, VolumeX, AlertCircle, X } from 'lucide-react';

export type VoiceState = 'idle' | 'listening' | 'processing' | 'error';

interface LiveVoiceVisualizerProps {
  voiceState: VoiceState;
  audioLevels: number[];
  errorMessage?: string | null;
  onStop: () => void;
  onClearError?: () => void;
}

export default function LiveVoiceVisualizer({
  voiceState,
  audioLevels,
  errorMessage,
  onStop,
  onClearError,
}: LiveVoiceVisualizerProps) {
  if (voiceState === 'idle' && !errorMessage) return null;

  return (
    <div className="mb-2">
      {errorMessage ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 animate-fade-in">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
          {onClearError && (
            <button
              onClick={onClearError}
              className="p-1 hover:bg-red-100 rounded text-red-500"
              title="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : voiceState === 'listening' ? (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-card-white border border-card-border rounded-xl shadow-xs animate-fade-in">
          <div className="flex items-center gap-2.5">
            <div className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs font-semibold text-charcoal">Listening</span>
            <span className="text-[11px] text-slate/80">Speak your question or thoughts</span>
          </div>

          {/* Real Audio Waveform reacting to microphone frequency data */}
          <div className="flex items-center gap-1 h-5 px-2">
            {(audioLevels.length > 0 ? audioLevels : [0.1, 0.15, 0.2, 0.15, 0.1]).map((lvl, i) => {
              // Clamp height between 4px and 20px based on real mic volume
              const height = Math.max(4, Math.min(20, Math.round(lvl * 24)));
              return (
                <div
                  key={i}
                  className="w-1 rounded-full bg-burnt-orange transition-all duration-75"
                  style={{
                    height: `${height}px`,
                    opacity: Math.max(0.4, Math.min(1, lvl + 0.3)),
                  }}
                />
              );
            })}
          </div>

          <button
            onClick={onStop}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-cream-fill hover:bg-cream text-charcoal border border-card-border rounded-lg text-xs font-medium transition-colors"
          >
            <Square className="w-3 h-3 fill-current text-burnt-orange" />
            <span>Done</span>
          </button>
        </div>
      ) : voiceState === 'processing' ? (
        <div className="flex items-center gap-2 px-3 py-2 bg-cream-fill border border-card-border rounded-xl text-xs text-slate animate-fade-in">
          <div className="w-2 h-2 rounded-full bg-burnt-orange animate-ping" />
          <span>Processing audio transcription...</span>
        </div>
      ) : null}
    </div>
  );
}
