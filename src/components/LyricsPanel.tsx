import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Copy, Loader2, Minus, Music2, Plus, RotateCw, Search } from 'lucide-react';
import { formatTime, isValidVideoId } from '../lib/validation';

export interface LyricLine {
  time: number | null;
  text: string;
}

export interface LyricsPayload {
  found: boolean;
  trackName: string;
  artistName: string;
  synced: boolean;
  source: string;
  lines: LyricLine[];
  plainText: string;
  queryUsed?: string;
}

interface LyricsPanelProps {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  currentTime: number;
  onSeekTo: (seconds: number) => void;
  compact?: boolean;
}

const SYNC_OFFSETS_KEY = 'cronos_lyric_offsets_v1';

function loadSavedOffset(videoId: string): number {
  if (!isValidVideoId(videoId)) return 0;
  try {
    const raw = localStorage.getItem(SYNC_OFFSETS_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, unknown>;
    const val = map[videoId];
    return typeof val === 'number' && Number.isFinite(val)
      ? Math.max(-30, Math.min(30, val))
      : 0;
  } catch {
    return 0;
  }
}

function saveOffset(videoId: string, offsetSec: number): void {
  if (!isValidVideoId(videoId)) return;
  try {
    const raw = localStorage.getItem(SYNC_OFFSETS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const clamped = Math.max(-30, Math.min(30, Number(offsetSec.toFixed(2))));
    if (Math.abs(clamped) < 0.05) {
      delete map[videoId];
    } else {
      map[videoId] = clamped;
    }
    const entries = Object.entries(map)
      .filter(([k, v]) => isValidVideoId(k) && typeof v === 'number' && Number.isFinite(v))
      .slice(-80);
    localStorage.setItem(SYNC_OFFSETS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage failures
  }
}

export function LyricsPanel({
  videoId,
  title,
  artist,
  duration,
  currentTime,
  onSeekTo,
  compact = false,
}: LyricsPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<LyricsPayload | null>(null);
  const [copied, setCopied] = useState(false);
  const [showManualSearch, setShowManualSearch] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [overrideQuery, setOverrideQuery] = useState('');
  const [syncShiftSec, setSyncShiftSec] = useState<number>(() => loadSavedOffset(videoId));

  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | HTMLParagraphElement | null>>([]);
  const manualScrollUntilRef = useRef<number>(0);
  const cacheRef = useRef<Map<string, LyricsPayload>>(new Map());
  const durationRounded = Math.round(duration || 0);

  // Reset per-track overrides when switching song
  useEffect(() => {
    setOverrideQuery('');
    setManualQuery('');
    setShowManualSearch(false);
    setCopied(false);
    setSyncShiftSec(loadSavedOffset(videoId));
    lineRefs.current = [];
  }, [videoId]);

  useEffect(() => {
    const cacheKey = `${videoId}::${overrideQuery}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setData(cached);
      setError('');
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError('');

    const params = new URLSearchParams({
      videoId,
      title,
      artist,
      duration: String(durationRounded),
    });
    if (overrideQuery.trim()) {
      params.set('q', overrideQuery.trim());
    }

    fetch(`/api/lyrics?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json()) as LyricsPayload & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || 'Não foi possível buscar a letra agora.');
        }
        cacheRef.current.set(cacheKey, json);
        setData(json);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Erro ao carregar a letra.');
        setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [videoId, title, artist, durationRounded, overrideQuery]);

  const activeLineIndex = useMemo(() => {
    if (!data?.synced || data.lines.length === 0) return -1;
    let active = -1;
    // Small 60ms display compensation minus user sync shift
    const t = currentTime + 0.06 - syncShiftSec;
    for (let i = 0; i < data.lines.length; i++) {
      const lineTime = data.lines[i].time;
      if (lineTime !== null && lineTime <= t) {
        active = i;
      } else if (lineTime !== null && lineTime > t) {
        break;
      }
    }
    return active;
  }, [data, currentTime, syncShiftSec]);

  // Smoothly auto-scroll ONLY inside the lyrics container when active line changes
  useEffect(() => {
    if (activeLineIndex < 0) return;
    if (Date.now() < manualScrollUntilRef.current) return;
    const box = scrollBoxRef.current;
    const lineEl = lineRefs.current[activeLineIndex];
    if (!box || !lineEl) return;

    const targetTop = lineEl.offsetTop - box.clientHeight / 2 + lineEl.clientHeight / 2;
    box.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [activeLineIndex]);

  const handleAdjustSync = (delta: number) => {
    setSyncShiftSec((prev) => {
      const next = Math.max(-30, Math.min(30, Number((prev + delta).toFixed(2))));
      saveOffset(videoId, next);
      manualScrollUntilRef.current = 0;
      return next;
    });
  };

  const handleResetSync = () => {
    setSyncShiftSec(0);
    saveOffset(videoId, 0);
    manualScrollUntilRef.current = 0;
  };

  const handleCopyLyrics = async () => {
    if (!data?.plainText) return;
    try {
      await navigator.clipboard.writeText(data.plainText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualQuery.trim();
    if (!clean) return;
    setOverrideQuery(clean);
    setShowManualSearch(false);
  };

  return (
    <div
      className={`w-full rounded-xl border border-white/10 bg-[#0C0D10]/75 backdrop-blur-sm ${
        compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Music2 className="h-4 w-4 shrink-0 text-[#E5484D]" />
          <span className="truncate font-display text-xs font-semibold text-[#F4F5F7] sm:text-sm">
            {data?.found && data.trackName ? data.trackName : 'Letra da música'}
          </span>
          {data?.found && (
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                data.synced
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-white/8 text-[#969BA8]'
              }`}
            >
              {data.synced ? 'Sincronizada' : 'Letra'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {data?.found && data.plainText && (
            <button
              type="button"
              onClick={handleCopyLyrics}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-white/[0.06] px-2 text-[11px] font-medium text-[#D1D5DB] transition-colors hover:bg-white/12 hover:text-white"
              title="Copiar letra completa"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  Copiada
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copiar
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setManualQuery(overrideQuery || data?.queryUsed || '');
              setShowManualSearch((v) => !v);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-white/[0.06] px-2 text-[11px] font-medium text-[#969BA8] transition-colors hover:bg-white/12 hover:text-white"
            title="Buscar manualmente por artista e música"
          >
            <Search className="h-3 w-3" />
            Ajustar busca
          </button>
        </div>
      </div>

      {/* Sync fine-tuning strip for YouTube videos with intro/offset */}
      {data?.found && data.synced && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-[#969BA8]">
            <Clock className="h-3 w-3 text-[#666C7A]" />
            Sincronia da letra
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleAdjustSync(-0.5)}
              title="Adiantar letra em 0,5s (se estiver atrasada)"
              className="inline-flex h-6 items-center gap-0.5 rounded bg-white/[0.07] px-2 font-mono text-[11px] text-[#D1D5DB] transition-colors hover:bg-white/15 hover:text-white"
            >
              <Minus className="h-2.5 w-2.5" />
              0.5s
            </button>
            <button
              type="button"
              onClick={handleResetSync}
              title="Zerar ajuste de sincronia"
              className={`inline-flex h-6 min-w-[46px] items-center justify-center rounded px-2 font-mono text-[11px] tabular-nums transition-colors ${
                Math.abs(syncShiftSec) >= 0.05
                  ? 'bg-[#E5484D]/20 font-medium text-[#FF8085]'
                  : 'text-[#969BA8] hover:text-white'
              }`}
            >
              {syncShiftSec > 0 ? `+${syncShiftSec.toFixed(1)}s` : `${syncShiftSec.toFixed(1)}s`}
            </button>
            <button
              type="button"
              onClick={() => handleAdjustSync(0.5)}
              title="Atrasar letra em 0,5s (útil quando o clipe tem intro)"
              className="inline-flex h-6 items-center gap-0.5 rounded bg-white/[0.07] px-2 font-mono text-[11px] text-[#D1D5DB] transition-colors hover:bg-white/15 hover:text-white"
            >
              <Plus className="h-2.5 w-2.5" />
              0.5s
            </button>
          </div>
        </div>
      )}

      {/* Optional manual search bar when YouTube title didn't match cleanly */}
      {showManualSearch && (
        <form onSubmit={handleManualSubmit} className="mt-2.5 flex items-center gap-2">
          <input
            type="text"
            value={manualQuery}
            onChange={(e) => setManualQuery(e.target.value)}
            placeholder="Ex: Legião Urbana Tempo Perdido"
            maxLength={140}
            className="min-w-0 flex-1 rounded-lg border border-white/12 bg-[#13151A] px-3 py-1.5 text-xs text-[#F4F5F7] placeholder-[#666C7A] outline-none focus:border-[#E5484D]"
          />
          <button
            type="submit"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#E5484D] px-3 text-xs font-medium text-white hover:bg-[#EF5A5F]"
          >
            Buscar
          </button>
        </form>
      )}

      {/* Body */}
      <div
        ref={scrollBoxRef}
        onScroll={() => {
          manualScrollUntilRef.current = Date.now() + 3500;
        }}
        className={`relative mt-2.5 overflow-y-auto pr-1 ${
          compact ? 'max-h-60 sm:max-h-72' : 'max-h-72 sm:max-h-96'
        }`}
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-[#969BA8]">
            <Loader2 className="h-5 w-5 animate-spin text-[#E5484D]" />
            <span>Buscando letra...</span>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-xs text-[#969BA8]">{error}</p>
            <button
              type="button"
              onClick={() => setOverrideQuery((q) => (q ? `${q} ` : title))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/8 px-3 py-1.5 text-xs font-medium text-[#F4F5F7] hover:bg-white/14"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Tentar novamente
            </button>
          </div>
        ) : !data?.found || data.lines.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
            <p className="max-w-xs text-xs leading-relaxed text-[#969BA8]">
              Não encontramos a letra automaticamente para este vídeo.
            </p>
            <button
              type="button"
              onClick={() => {
                setManualQuery(data?.queryUsed || '');
                setShowManualSearch(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/8 px-3 py-1.5 text-xs font-medium text-[#F4F5F7] hover:bg-white/14"
            >
              <Search className="h-3.5 w-3.5" />
              Digitar nome da música e artista
            </button>
          </div>
        ) : data.synced ? (
          <div className="space-y-1.5 py-2">
            {data.lines.map((line, idx) => {
              const isActive = idx === activeLineIndex;
              const isPast = activeLineIndex >= 0 && idx < activeLineIndex;
              const text = line.text.trim();
              if (!text) {
                return <div key={`${idx}_gap`} className="h-2" aria-hidden="true" />;
              }
              const displayTime =
                line.time !== null ? Math.max(0, line.time + syncShiftSec) : null;
              return (
                <button
                  key={`${idx}_${line.time}`}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (displayTime !== null) {
                      manualScrollUntilRef.current = 0;
                      onSeekTo(displayTime);
                    }
                  }}
                  className={`flex w-full items-baseline gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors duration-150 ${
                    isActive
                      ? 'bg-[#E5484D]/20 text-sm font-semibold text-white ring-1 ring-[#E5484D]/40 sm:text-base'
                      : isPast
                        ? 'text-xs text-[#666C7A] hover:bg-white/5 hover:text-[#D1D5DB] sm:text-sm'
                        : 'text-xs text-[#969BA8] hover:bg-white/5 hover:text-[#F4F5F7] sm:text-sm'
                  }`}
                >
                  {displayTime !== null && (
                    <span className="shrink-0 font-mono text-[10px] text-[#666C7A] tabular-nums">
                      {formatTime(displayTime)}
                    </span>
                  )}
                  <span className="leading-relaxed">{text}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2 py-1 text-left">
            {data.lines.map((line, idx) => {
              const text = line.text.trim();
              if (!text) {
                return <div key={`${idx}_gap`} className="h-2.5" aria-hidden="true" />;
              }
              return (
                <p
                  key={`${idx}_plain`}
                  className="text-xs leading-relaxed text-[#D1D5DB] sm:text-sm"
                >
                  {text}
                </p>
              );
            })}
          </div>
        )}
      </div>

      {data?.found && (
        <div className="mt-2.5 flex items-center justify-between border-t border-white/6 pt-2 text-[10px] text-[#666C7A]">
          <span className="truncate">
            {data.artistName ? `${data.artistName} · ` : ''}
            {data.synced ? 'Toque em qualquer verso para pular' : 'Letra sem sincronização'}
          </span>
          <span className="shrink-0 font-mono uppercase">{data.source}</span>
        </div>
      )}
    </div>
  );
}
