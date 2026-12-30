import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FastForward,
  Folder,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Share2,
  ShieldCheck,
  SkipForward,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  SkipCategory,
  SkipSegment,
  UserPreferences,
  VideoItem,
  WatchHistoryItem,
} from '../types';
import {
  ALL_SKIP_CATEGORIES,
  DEFAULT_FOLDERS,
  SKIP_CATEGORY_META,
} from '../types';
import { formatTime, parseTimeInput } from '../lib/validation';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          host?: string;
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setPlaybackRate: (suggestedRate: number) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const existing = document.getElementById('youtube-iframe-api');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prevCallback) prevCallback();
      resolve();
    };
    if (!existing) {
      const script = document.createElement('script');
      script.id = 'youtube-iframe-api';
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface YouTubePlayerProps {
  video: VideoItem;
  sponsorSegments: SkipSegment[];
  customSegments: SkipSegment[];
  loadingSegments: boolean;
  preferences: UserPreferences;
  historyEntry?: WatchHistoryItem;
  theaterMode: boolean;
  onToggleTheater: () => void;
  onToggleAutoSkip: () => void;
  onChangePlaybackRate: (rate: number) => void;
  onSegmentSkipped: (secondsSaved: number, segment: SkipSegment) => void;
  onToggleFavorite: () => void;
  onChangeFolder: (folder: string) => void;
  onSaveNote: (note: string) => void;
  onAddCustomSkip: (start: number, end: number, category: SkipCategory, label: string) => void;
  onDeleteCustomSkip: (id: string) => void;
  onVideoEnded?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export function YouTubePlayer({
  video,
  sponsorSegments,
  customSegments,
  loadingSegments,
  preferences,
  historyEntry,
  theaterMode,
  onToggleTheater,
  onToggleAutoSkip,
  onChangePlaybackRate,
  onSegmentSkipped,
  onToggleFavorite,
  onChangeFolder,
  onSaveNote,
  onAddCustomSkip,
  onDeleteCustomSkip,
  onVideoEnded,
}: YouTubePlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const skippedIdsRef = useRef<Set<string>>(new Set());

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSeconds || 0);
  const [skipNotice, setSkipNotice] = useState<{ label: string; seconds: number } | null>(null);
  const [noteDraft, setNoteDraft] = useState(historyEntry?.note || '');
  const [noteSavedFeedback, setNoteSavedFeedback] = useState(false);

  // Custom skip creator state
  const [showAddSkip, setShowAddSkip] = useState(false);
  const [skipStartInput, setSkipStartInput] = useState('0:00');
  const [skipEndInput, setSkipEndInput] = useState('0:30');
  const [skipCategoryInput, setSkipCategoryInput] = useState<SkipCategory>('sponsor');
  const [skipLabelInput, setSkipLabelInput] = useState('');
  const [skipFormError, setSkipFormError] = useState('');
  const [shareCopied, setShareCopied] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const allSegments = useMemo(() => {
    return [...sponsorSegments, ...customSegments].sort((a, b) => a.startTime - b.startTime);
  }, [sponsorSegments, customSegments]);

  const activeCategories = useMemo(
    () => new Set(preferences.skipCategories),
    [preferences.skipCategories]
  );

  // Keep latest values in refs for the 250ms playback polling interval
  const latestRef = useRef({
    allSegments,
    activeCategories,
    autoSkipEnabled: preferences.autoSkipEnabled,
    onSegmentSkipped,
    onVideoEnded,
  });

  useEffect(() => {
    latestRef.current = {
      allSegments,
      activeCategories,
      autoSkipEnabled: preferences.autoSkipEnabled,
      onSegmentSkipped,
      onVideoEnded,
    };
  }, [allSegments, activeCategories, preferences.autoSkipEnabled, onSegmentSkipped, onVideoEnded]);

  useEffect(() => {
    setNoteDraft(historyEntry?.note || '');
  }, [historyEntry?.note, video.videoId]);

  useEffect(() => {
    skippedIdsRef.current.clear();
    setSkipNotice(null);
    setCurrentTime(0);
    setDuration(video.durationSeconds || 0);
    setIsReady(false);
    setIsPlaying(false);
  }, [video.videoId, video.durationSeconds]);

  // Mount YouTube IFrame Player API
  useEffect(() => {
    let cancelled = false;
    const hostEl = containerRef.current;
    if (!hostEl) return;

    // Create a fresh child div because YT.Player replaces the target element
    hostEl.innerHTML = '';
    const mountDiv = document.createElement('div');
    mountDiv.style.width = '100%';
    mountDiv.style.height = '100%';
    hostEl.appendChild(mountDiv);

    loadYouTubeIframeAPI().then(() => {
      if (cancelled || !window.YT?.Player) return;

      const player = new window.YT.Player(mountDiv, {
        host: preferences.privacyEmbed
          ? 'https://www.youtube-nocookie.com'
          : 'https://www.youtube.com',
        videoId: video.videoId,
        playerVars: {
          autoplay: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          cc_lang_pref: 'pt',
          hl: 'pt-BR',
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            playerRef.current = e.target;
            setIsReady(true);
            const dur = e.target.getDuration();
            if (dur > 0) setDuration(dur);
            if (preferences.playbackRate !== 1) {
              try {
                e.target.setPlaybackRate(preferences.playbackRate);
              } catch {
                // Ignore if rate unsupported
              }
            }
          },
          onStateChange: (e) => {
            if (cancelled) return;
            const state = window.YT?.PlayerState;
            if (!state) return;
            if (e.data === state.PLAYING) {
              setIsPlaying(true);
              const dur = e.target.getDuration();
              if (dur > 0) setDuration(dur);
            } else if (e.data === state.PAUSED || e.data === state.BUFFERING) {
              setIsPlaying(false);
            } else if (e.data === state.ENDED) {
              setIsPlaying(false);
              latestRef.current.onVideoEnded?.();
            }
          },
        },
      });

      playerRef.current = player;
    });

    return () => {
      cancelled = true;
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore teardown issues
      }
      playerRef.current = null;
    };
  }, [video.videoId, preferences.privacyEmbed]);

  // Apply playback rate changes dynamically
  useEffect(() => {
    if (!isReady || !playerRef.current) return;
    try {
      playerRef.current.setPlaybackRate(preferences.playbackRate);
    } catch {
      // Ignore
    }
  }, [isReady, preferences.playbackRate]);

  // Real-time segment skipping loop (runs strictly client-side while playing)
  useEffect(() => {
    if (!isReady) return;
    const timer = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      let t = 0;
      let dur = 0;
      try {
        t = p.getCurrentTime();
        dur = p.getDuration();
      } catch {
        return;
      }
      if (Number.isFinite(t)) setCurrentTime(t);
      if (Number.isFinite(dur) && dur > 0) setDuration(dur);

      const { autoSkipEnabled, allSegments: segs, activeCategories: cats, onSegmentSkipped: onSkip } =
        latestRef.current;

      if (!autoSkipEnabled || segs.length === 0) return;

      for (const seg of segs) {
        const shouldSkip = seg.source === 'custom' || cats.has(seg.category);
        if (!shouldSkip) continue;
        if (t >= seg.startTime && t < seg.endTime - 0.5) {
          if (!skippedIdsRef.current.has(seg.id)) {
            skippedIdsRef.current.add(seg.id);
            const saved = Math.max(0, Math.round(seg.endTime - t));
            try {
              p.seekTo(seg.endTime, true);
            } catch {
              return;
            }
            setSkipNotice({ label: seg.label, seconds: saved });
            onSkip(saved, seg);
            window.setTimeout(() => {
              setSkipNotice((prev) => (prev?.label === seg.label && prev?.seconds === saved ? null : prev));
            }, 4000);
          }
          break;
        }
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [isReady]);

  const handleTogglePlay = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    if (isPlaying) p.pauseVideo();
    else p.playVideo();
  }, [isPlaying]);

  const handleSeekBy = useCallback(
    (delta: number) => {
      const p = playerRef.current;
      if (!p) return;
      const target = Math.max(0, Math.min(duration || 999999, currentTime + delta));
      p.seekTo(target, true);
      setCurrentTime(target);
    },
    [currentTime, duration]
  );

  const handleSeekTo = useCallback((seconds: number) => {
    const p = playerRef.current;
    if (!p) return;
    p.seekTo(Math.max(0, seconds), true);
    setCurrentTime(Math.max(0, seconds));
  }, []);

  const currentOrNextSegment = useMemo(() => {
    const inside = allSegments.find(
      (s) => currentTime >= s.startTime - 0.5 && currentTime < s.endTime - 0.5
    );
    if (inside) return inside;
    return allSegments.find((s) => s.startTime > currentTime) || null;
  }, [allSegments, currentTime]);

  // Keyboard shortcuts (ignored when typing in inputs/textareas)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'k' || e.key === 'K' || e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'j' || e.key === 'J') {
        handleSeekBy(-10);
      } else if (e.key === 'l' || e.key === 'L') {
        handleSeekBy(10);
      } else if ((e.key === 's' || e.key === 'S') && currentOrNextSegment) {
        e.preventDefault();
        handleSeekTo(currentOrNextSegment.endTime);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleSeekBy, handleSeekTo, currentOrNextSegment]);

  // Media Session API for mobile lock-screen / notification controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({
        title: video.title,
        artist: video.channelName,
        album: 'Corto',
        artwork: [
          { src: video.thumbnail, sizes: '480x360', type: 'image/jpeg' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch {
      // Ignore unsupported MediaMetadata environments
    }

    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported action
      }
    };

    safeSet('play', () => playerRef.current?.playVideo());
    safeSet('pause', () => playerRef.current?.pauseVideo());
    safeSet('seekbackward', (details) => handleSeekBy(-(details.seekOffset || 10)));
    safeSet('seekforward', (details) => handleSeekBy(details.seekOffset || 10));
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') handleSeekTo(details.seekTime);
    });
    safeSet('nexttrack', () => latestRef.current.onVideoEnded?.());

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
      safeSet('seekto', null);
      safeSet('nexttrack', null);
    };
  }, [video.videoId, video.title, video.channelName, video.thumbnail, handleSeekBy, handleSeekTo]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    if (duration > 0 && 'setPositionState' in navigator.mediaSession) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: preferences.playbackRate || 1,
          position: Math.min(duration, Math.max(0, currentTime)),
        });
      } catch {
        // Ignore invalid position states
      }
    }
  }, [isPlaying, currentTime, duration, preferences.playbackRate]);

  // Screen Wake Lock while actively watching so mobile screen stays awake
  useEffect(() => {
    let disposed = false;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };

    const releaseLock = async () => {
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (lock) {
        try {
          await lock.release();
        } catch {
          // Ignore
        }
      }
    };

    const requestLock = async () => {
      if (!isPlaying || document.visibilityState !== 'visible' || !nav.wakeLock) return;
      if (wakeLockRef.current) return;
      try {
        const lock = await nav.wakeLock.request('screen');
        if (disposed) {
          await lock.release();
        } else {
          wakeLockRef.current = lock;
        }
      } catch {
        // Battery saver / unsupported browser
      }
    };

    if (isPlaying) {
      requestLock();
    } else {
      releaseLock();
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && isPlaying) {
        requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      releaseLock();
    };
  }, [isPlaying]);

  const handleShare = async () => {
    const shareUrl = `https://www.youtube.com/watch?v=${video.videoId}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: video.title,
          text: `${video.title} — ${video.channelName}`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share failed; fall through to copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSaveCustomSkipSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const start = parseTimeInput(skipStartInput);
    const end = parseTimeInput(skipEndInput);
    if (start === null || end === null) {
      setSkipFormError('Use formato mm:ss (ex: 1:20) ou segundos.');
      return;
    }
    if (end <= start + 0.5) {
      setSkipFormError('O tempo final deve ser maior que o inicial.');
      return;
    }
    setSkipFormError('');
    onAddCustomSkip(start, end, skipCategoryInput, skipLabelInput.trim());
    setSkipLabelInput('');
    setShowAddSkip(false);
  };

  const handleSaveNote = () => {
    onSaveNote(noteDraft);
    setNoteSavedFeedback(true);
    window.setTimeout(() => setNoteSavedFeedback(false), 2000);
  };

  const totalSkippableSeconds = useMemo(() => {
    return allSegments
      .filter((s) => s.source === 'custom' || activeCategories.has(s.category))
      .reduce((acc, s) => acc + Math.max(0, s.endTime - s.startTime), 0);
  }, [allSegments, activeCategories]);

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div className="w-full">
      {/* Main Video Frame */}
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
        <div ref={containerRef} className="h-full w-full" />

        {/* Transient Skip Confirmation Toast */}
        {skipNotice && (
          <div className="pointer-events-none absolute top-4 right-4 flex items-center gap-2 rounded-lg bg-[#0C0D10]/90 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-sm ring-1 ring-emerald-500/40">
            <FastForward className="h-3.5 w-3.5 text-emerald-400" />
            <span>
              {skipNotice.label} pulado
              {skipNotice.seconds > 0 ? ` · +${skipNotice.seconds}s` : ''}
            </span>
          </div>
        )}
      </div>

      {/* Interactive SponsorBlock / Custom Timeline Bar */}
      <div className="mt-3">
        <div
          className="relative h-2.5 w-full cursor-pointer overflow-hidden rounded-full bg-white/10"
          onClick={(e) => {
            if (!duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            handleSeekTo(ratio * duration);
          }}
          role="slider"
          aria-label="Linha do tempo do vídeo com marcações de patrocínio"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
        >
          {/* Current Progress */}
          <div
            className="absolute inset-y-0 left-0 bg-white/35 transition-[width] duration-150"
            style={{ width: `${progressPct}%` }}
          />
          {/* Segment Markers */}
          {duration > 0 &&
            allSegments.map((seg) => {
              const left = Math.min(100, Math.max(0, (seg.startTime / duration) * 100));
              const width = Math.min(
                100 - left,
                Math.max(0.8, ((seg.endTime - seg.startTime) / duration) * 100)
              );
              const enabled = seg.source === 'custom' || activeCategories.has(seg.category);
              const color = SKIP_CATEGORY_META[seg.category]?.color || '#22c55e';
              return (
                <div
                  key={seg.id}
                  title={`${seg.label}: ${formatTime(seg.startTime)} – ${formatTime(seg.endTime)}`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    backgroundColor: color,
                    opacity: enabled ? 0.95 : 0.35,
                  }}
                  className="absolute inset-y-0"
                />
              );
            })}
        </div>

        <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-[#969BA8] tabular-nums">
          <span>
            {formatTime(currentTime)} / {duration > 0 ? formatTime(duration) : video.duration || '--:--'}
          </span>
          <span>
            {loadingSegments
              ? 'Verificando trechos patrocinados...'
              : allSegments.length > 0
                ? `${allSegments.length} trecho${allSegments.length > 1 ? 's' : ''} detectado${allSegments.length > 1 ? 's' : ''} · ${Math.round(totalSkippableSeconds)}s puláveis`
                : 'Nenhum patrocínio catalogado para este vídeo'}
          </span>
        </div>
      </div>

      {/* Player Utility Control Row */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B] sm:min-h-[36px] whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pausar' : 'Reproduzir'}
          </button>

          <button
            type="button"
            onClick={() => handleSeekBy(-10)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#1E222B] hover:text-white sm:min-h-[36px] whitespace-nowrap shrink-0"
            title="Voltar 10 segundos (J)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            -10s
          </button>

          <button
            type="button"
            onClick={() => handleSeekBy(10)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#1E222B] hover:text-white sm:min-h-[36px] whitespace-nowrap shrink-0"
            title="Avançar 10 segundos (L)"
          >
            <RotateCw className="h-3.5 w-3.5" />
            +10s
          </button>

          {currentOrNextSegment && (
            <button
              type="button"
              onClick={() => handleSeekTo(currentOrNextSegment.endTime)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25 sm:min-h-[36px] whitespace-nowrap shrink-0"
              title="Pular este trecho agora (S)"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Pular {currentOrNextSegment.label.toLowerCase()}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutoSkip}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-[36px] whitespace-nowrap shrink-0 ${
              preferences.autoSkipEnabled
                ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-[#181B22] text-[#969BA8] hover:bg-[#1E222B] hover:text-white'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {preferences.autoSkipEnabled ? 'Pulo automático ativo' : 'Pulo automático pausado'}
          </button>

          <select
            aria-label="Velocidade de reprodução"
            value={preferences.playbackRate}
            onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
            className="min-h-[44px] rounded-lg bg-[#181B22] px-2.5 font-mono text-xs text-[#F4F5F7] outline-none transition-colors hover:bg-[#1E222B] sm:min-h-[36px] tabular-nums"
          >
            {SPEED_OPTIONS.map((rate) => (
              <option key={rate} value={rate} className="bg-[#13151A]">
                {rate}x
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#1E222B] hover:text-white sm:min-h-[36px] whitespace-nowrap shrink-0"
            title="Compartilhar vídeo"
          >
            <Share2 className="h-3.5 w-3.5" />
            {shareCopied ? 'Copiado' : 'Compartilhar'}
          </button>

          <button
            type="button"
            onClick={onToggleTheater}
            className="hidden h-9 items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#1E222B] hover:text-white lg:inline-flex whitespace-nowrap shrink-0"
            title="Modo teatro"
          >
            {theaterMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {theaterMode ? 'Padrão' : 'Teatro'}
          </button>
        </div>
      </div>

      {/* Title, Metadata & History Organization Controls */}
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-xl leading-snug font-semibold text-[#F4F5F7] sm:text-2xl">
            {video.title}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#969BA8]">
            <span className="font-medium text-[#D1D5DB]">{video.channelName}</span>
            {video.views && (
              <>
                <span aria-hidden="true" className="text-[#666C7A]">
                  ·
                </span>
                <span>{video.views}</span>
              </>
            )}
            {video.publishedTime && (
              <>
                <span aria-hidden="true" className="text-[#666C7A]">
                  ·
                </span>
                <span>{video.publishedTime}</span>
              </>
            )}
            <span aria-hidden="true" className="text-[#666C7A]">
              ·
            </span>
            <span className="text-xs text-[#666C7A]">
              {preferences.privacyEmbed ? 'Player sem rastreamento (nocookie)' : 'Player padrão'}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleFavorite}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              historyEntry?.favorite
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-[#181B22] text-[#969BA8] hover:bg-[#1E222B] hover:text-white'
            }`}
          >
            <Star
              className="h-3.5 w-3.5"
              fill={historyEntry?.favorite ? 'currentColor' : 'none'}
            />
            {historyEntry?.favorite ? 'Favorito' : 'Favoritar'}
          </button>

          <div className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#181B22] px-2.5 text-xs text-[#969BA8]">
            <Folder className="h-3.5 w-3.5 shrink-0" />
            <select
              aria-label="Organizar em pasta"
              value={historyEntry?.folder || 'Assistidos'}
              onChange={(e) => onChangeFolder(e.target.value)}
              className="bg-transparent text-xs font-medium text-[#F4F5F7] outline-none"
            >
              {DEFAULT_FOLDERS.map((folder) => (
                <option key={folder} value={folder} className="bg-[#13151A]">
                  {folder}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Segments List & Custom Skip Creator */}
      <div className="mt-6 grid gap-6 border-t border-white/10 pt-5 lg:grid-cols-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
              Trechos identificados ({allSegments.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setSkipStartInput(formatTime(currentTime));
                setSkipEndInput(formatTime(Math.min(duration || currentTime + 30, currentTime + 30)));
                setShowAddSkip((v) => !v);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#E5484D] transition-colors hover:text-[#EF5A5F] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Marcar trecho manual
            </button>
          </div>

          {showAddSkip && (
            <form
              onSubmit={handleSaveCustomSkipSubmit}
              className="mt-3 space-y-3 rounded-lg border border-white/10 bg-[#13151A] p-4"
            >
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs text-[#969BA8]">
                  Início
                  <input
                    type="text"
                    value={skipStartInput}
                    onChange={(e) => setSkipStartInput(e.target.value)}
                    placeholder="1:20"
                    className="mt-1 w-full rounded-md border border-white/10 bg-[#0C0D10] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-[#E5484D]"
                  />
                </label>
                <label className="block text-xs text-[#969BA8]">
                  Fim
                  <input
                    type="text"
                    value={skipEndInput}
                    onChange={(e) => setSkipEndInput(e.target.value)}
                    placeholder="2:05"
                    className="mt-1 w-full rounded-md border border-white/10 bg-[#0C0D10] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-[#E5484D]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs text-[#969BA8]">
                  Categoria
                  <select
                    value={skipCategoryInput}
                    onChange={(e) => setSkipCategoryInput(e.target.value as SkipCategory)}
                    className="mt-1 w-full rounded-md border border-white/10 bg-[#0C0D10] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#E5484D]"
                  >
                    {ALL_SKIP_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {SKIP_CATEGORY_META[cat].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-[#969BA8]">
                  Descrição (opcional)
                  <input
                    type="text"
                    maxLength={80}
                    value={skipLabelInput}
                    onChange={(e) => setSkipLabelInput(e.target.value)}
                    placeholder="Ex: Anúncio de VPN"
                    className="mt-1 w-full rounded-md border border-white/10 bg-[#0C0D10] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#E5484D]"
                  />
                </label>
              </div>
              {skipFormError && <p className="text-xs text-[#E5484D]">{skipFormError}</p>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddSkip(false)}
                  className="rounded-md px-3 py-1.5 text-xs text-[#969BA8] hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-[#E5484D] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#EF5A5F]"
                >
                  Salvar trecho
                </button>
              </div>
            </form>
          )}

          {allSegments.length === 0 ? (
            <p className="mt-2 text-xs leading-relaxed text-[#666C7A]">
              Quando a comunidade do SponsorBlock cataloga patrocínios, intros ou pedidos de like neste vídeo, eles aparecem aqui e são pulados automaticamente. Você também pode marcar um trecho manual acima.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-white/6">
              {allSegments.map((seg) => {
                const enabled = seg.source === 'custom' || activeCategories.has(seg.category);
                const color = SKIP_CATEGORY_META[seg.category]?.color || '#22c55e';
                const dur = Math.max(0, Math.round(seg.endTime - seg.startTime));
                return (
                  <li key={seg.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: color, opacity: enabled ? 1 : 0.35 }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-[#E5E7EB]">{seg.label}</span>
                      <span className="shrink-0 font-mono text-[11px] text-[#969BA8] tabular-nums">
                        {formatTime(seg.startTime)}–{formatTime(seg.endTime)} ({dur}s)
                      </span>
                      {seg.source === 'custom' && (
                        <span className="shrink-0 text-[11px] text-[#666C7A]">manual</span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSeekTo(seg.endTime)}
                        className="text-[11px] font-medium text-[#969BA8] transition-colors hover:text-white whitespace-nowrap"
                      >
                        Pular
                      </button>
                      {seg.source === 'custom' && (
                        <button
                          type="button"
                          onClick={() => onDeleteCustomSkip(seg.id)}
                          aria-label="Remover trecho manual"
                          className="text-[#666C7A] transition-colors hover:text-[#E5484D]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="mt-4 text-[11px] leading-relaxed text-[#666C7A]">
            O Corto pula automaticamente trechos patrocinados via SponsorBlock e usa o player sem cookies para reduzir rastreamento. Anúncios nativos pré-roll dentro do iframe do YouTube são controlados pelo próprio YouTube no navegador.
          </p>
        </div>

        {/* Personal Note for Organized History */}
        <div>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
              Anotação no histórico
            </h2>
            {noteSavedFeedback && (
              <span className="text-xs text-emerald-400">Salvo</span>
            )}
          </div>
          <textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            maxLength={500}
            rows={4}
            placeholder="Guarde um resumo, minuto importante ou motivo pelo qual salvou este vídeo..."
            className="mt-2 w-full resize-none rounded-lg border border-white/10 bg-[#13151A] px-3.5 py-2.5 text-sm leading-relaxed text-[#F4F5F7] placeholder:text-[#666C7A] outline-none transition-colors focus:border-[#E5484D]/70"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="font-mono text-[11px] text-[#666C7A] tabular-nums">
              {noteDraft.length}/500
            </span>
            <button
              type="button"
              onClick={handleSaveNote}
              className="rounded-lg bg-[#181B22] px-3.5 py-1.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B]"
            >
              Salvar anotação
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
