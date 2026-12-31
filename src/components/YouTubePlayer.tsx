import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FastForward,
  Folder,
  Headphones,
  ImageDown,
  Info,
  ListMusic,
  ListPlus,
  Maximize2,
  Minimize2,
  Moon,
  Music2,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Share2,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Star,
  Sun,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { LyricsPanel } from './LyricsPanel';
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
import { formatTime, isValidVideoId, parseTimeInput, sanitizeThumbnailUrl } from '../lib/validation';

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
            onError?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED?: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED?: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  destroy: () => void;
  loadVideoById: (video: string | { videoId: string; startSeconds?: number }) => void;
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

export interface YouTubePlayerHandle {
  pause: () => void;
  play: () => void;
  togglePlay: () => void;
  restart: () => void;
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
  onNextVideo?: () => void;
  onPrevVideo?: () => void;
  hasNext?: boolean;
  hasPrev?: boolean;
  autoPlayEnabled?: boolean;
  onToggleAutoPlay?: () => void;
  onSaveToPlaylist?: () => void;
  activePlaylistInfo?: {
    name: string;
    index: number;
    total: number;
    repeatPlaylist?: boolean;
    onToggleRepeatPlaylist?: () => void;
    onExit: () => void;
  };
  minimized?: boolean;
  hideMiniBar?: boolean;
  onExpand?: () => void;
  onClose?: () => void;
  mediaSessionActive?: boolean;
  onPlaybackStart?: () => void;
  onOpenLocalAudio?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export const YouTubePlayer = forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(function YouTubePlayer(
  {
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
    onNextVideo,
    onPrevVideo,
    hasNext = false,
    hasPrev = false,
    autoPlayEnabled = true,
    onToggleAutoPlay,
    onSaveToPlaylist,
    activePlaylistInfo,
    minimized = false,
    hideMiniBar = false,
    onExpand,
    onClose,
    mediaSessionActive = true,
    onPlaybackStart,
    onOpenLocalAudio,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const skippedIdsRef = useRef<Set<string>>(new Set());
  const initialVideoIdRef = useRef(video.videoId);
  const loadedVideoIdRef = useRef(video.videoId);
  const latestVideoIdRef = useRef(video.videoId);
  const endedFiredForIdRef = useRef<string | null>(null);
  const errorSkippedIdRef = useRef<string | null>(null);
  const consecutiveErrorsRef = useRef(0);
  const isPlayingRef = useRef(false);
  const hasStartedCurrentTrackRef = useRef(false);
  const awaitingNewTrackRef = useRef(false);
  const trackLoadStartedAtRef = useRef(Date.now());
  latestVideoIdRef.current = video.videoId;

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
  const [musicMode, setMusicMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('corto_music_mode_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [repeatOne, setRepeatOne] = useState(false);
  const [keepAwake, setKeepAwake] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('corto_keep_awake_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);
  const [dimScreen, setDimScreen] = useState(false);
  const [showIosTips, setShowIosTips] = useState(false);
  const [showMiniVideoInMusicMode, setShowMiniVideoInMusicMode] = useState(false);
  const [showLyrics, setShowLyrics] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cronos_show_lyrics_v1') === '1';
    } catch {
      return false;
    }
  });
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [downloadingCover, setDownloadingCover] = useState(false);
  const [coverDownloaded, setCoverDownloaded] = useState(false);
  const [downloadLinkCopied, setDownloadLinkCopied] = useState(false);
  const [pipActive, setPipActive] = useState(false);
  const pipWindowRef = useRef<Window | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const handleOpenScreenOverlayPiP = async () => {
    if (typeof window === 'undefined') return;
    const docPip = (
      window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;

    if (docPip) {
      try {
        const width = 380;
        const height = musicMode ? 230 : 260;
        const pWin = await docPip.requestWindow({ width, height });
        pipWindowRef.current = pWin;
        setPipActive(true);

        const style = pWin.document.createElement('style');
        style.textContent = `
          body { background: #0C0D10; color: #F4F5F7; font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 12px; display: flex; flex-direction: column; height: 100vh; box-sizing: border-box; justify-content: space-between; user-select: none; }
          .card { display: flex; gap: 12px; align-items: center; }
          img { width: 64px; height: 64px; border-radius: 8px; object-fit: cover; background: #181B22; flex-shrink: 0; }
          h3 { font-size: 13px; font-weight: 600; margin: 0 0 2px 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
          p { font-size: 11px; color: #969BA8; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .controls { display: flex; justify-content: center; align-items: center; gap: 8px; margin-top: 8px; }
          button { background: #181B22; color: #F4F5F7; border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; padding: 6px 10px; font-size: 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
          button:hover { background: #222631; }
          button.primary { background: #E5484D; color: white; border: none; }
          button.primary:hover { background: #EF5A5F; }
          .time { font-family: monospace; font-size: 11px; color: #D1D5DB; margin-top: 4px; tabular-nums: true; }
        `;
        pWin.document.head.appendChild(style);

        const updatePipContent = () => {
          if (pWin.closed) {
            setPipActive(false);
            pipWindowRef.current = null;
            return;
          }
          let root = pWin.document.getElementById('pip-root');
          if (!root) {
            root = pWin.document.createElement('div');
            root.id = 'pip-root';
            pWin.document.body.appendChild(root);
          }
          const thumb = video.thumbnail || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`;
          const curT = formatTime(currentTime);
          const durT = duration > 0 ? formatTime(duration) : video.duration || '--:--';

          root.innerHTML = `
            <div class="card">
              <img src="${thumb}" referrerpolicy="no-referrer" />
              <div style="min-width:0; flex:1;">
                <h3>${video.title}</h3>
                <p>${video.channelName}</p>
                <div class="time">${curT} / ${durT}</div>
              </div>
            </div>
            <div class="controls">
              <button id="pip-prev" title="Anterior">⏮</button>
              <button id="pip-rew" title="-10s">⏪ -10s</button>
              <button id="pip-play" class="primary">${isPlaying ? '⏸ Pausa' : '▶ Play'}</button>
              <button id="pip-fwd" title="+10s">+10s ⏩</button>
              <button id="pip-next" title="Próxima">⏭</button>
            </div>
          `;

          pWin.document.getElementById('pip-prev')?.addEventListener('click', () => {
            if (hasPrev) onPrevVideo?.();
            else handleSeekTo(0);
          });
          pWin.document.getElementById('pip-rew')?.addEventListener('click', () => handleSeekBy(-10));
          pWin.document.getElementById('pip-play')?.addEventListener('click', () => handleTogglePlay());
          pWin.document.getElementById('pip-fwd')?.addEventListener('click', () => handleSeekBy(10));
          pWin.document.getElementById('pip-next')?.addEventListener('click', () => onNextVideo?.());
        };

        updatePipContent();
        const interval = window.setInterval(updatePipContent, 500);

        pWin.addEventListener(
          'unload',
          () => {
            window.clearInterval(interval);
            setPipActive(false);
            pipWindowRef.current = null;
          },
          { once: true }
        );
      } catch (err) {
        console.error('Document PiP error:', err);
      }
    } else {
      alert(
        'A sobreposição de tela flutuante (Document Picture-in-Picture) requer Google Chrome ou Microsoft Edge no Windows.'
      );
    }
  };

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
    autoPlayEnabled,
    repeatOne,
    hasNext,
    hasPrev,
    playbackRate: preferences.playbackRate,
    onSegmentSkipped,
    onVideoEnded,
    onNextVideo,
    onPrevVideo,
    onPlaybackStart,
  });

  useEffect(() => {
    latestRef.current = {
      allSegments,
      activeCategories,
      autoSkipEnabled: preferences.autoSkipEnabled,
      autoPlayEnabled,
      repeatOne,
      hasNext,
      hasPrev,
      playbackRate: preferences.playbackRate,
      onSegmentSkipped,
      onVideoEnded,
      onNextVideo,
      onPrevVideo,
      onPlaybackStart,
    };
  }, [
    allSegments,
    activeCategories,
    preferences.autoSkipEnabled,
    autoPlayEnabled,
    repeatOne,
    hasNext,
    hasPrev,
    preferences.playbackRate,
    onSegmentSkipped,
    onVideoEnded,
    onNextVideo,
    onPrevVideo,
    onPlaybackStart,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem('corto_music_mode_v1', musicMode ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }, [musicMode]);

  useEffect(() => {
    try {
      localStorage.setItem('corto_keep_awake_v1', keepAwake ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }, [keepAwake]);

  useEffect(() => {
    try {
      localStorage.setItem('cronos_show_lyrics_v1', showLyrics ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }, [showLyrics]);

  useEffect(() => {
    setWakeLockSupported(
      typeof navigator !== 'undefined' &&
        'wakeLock' in (navigator as unknown as Record<string, unknown>)
    );
  }, []);

  useEffect(() => {
    setNoteDraft(historyEntry?.note || '');
  }, [historyEntry?.note, video.videoId]);

  useEffect(() => {
    skippedIdsRef.current.clear();
    endedFiredForIdRef.current = null;
    if (errorSkippedIdRef.current === null) {
      consecutiveErrorsRef.current = 0;
    }
    errorSkippedIdRef.current = null;
    isPlayingRef.current = false;
    hasStartedCurrentTrackRef.current = false;
    trackLoadStartedAtRef.current = Date.now();
    setSkipNotice(null);
    setCurrentTime(0);
    setDuration(video.durationSeconds || 0);

    const p = playerRef.current;
    if (isReady && p && loadedVideoIdRef.current !== video.videoId) {
      awaitingNewTrackRef.current = true;
      loadedVideoIdRef.current = video.videoId;
      try {
        p.loadVideoById({ videoId: video.videoId, startSeconds: 0 });
        if (latestRef.current.playbackRate !== 1) {
          p.setPlaybackRate(latestRef.current.playbackRate);
        }
        // Nudge playVideo in case mobile browser cued instead of auto-starting
        window.setTimeout(() => {
          if (loadedVideoIdRef.current !== video.videoId) return;
          try {
            const st = playerRef.current?.getPlayerState?.();
            if (st === -1 || st === 5 || st === 2) {
              playerRef.current?.playVideo();
            }
          } catch {
            // Ignore
          }
        }, 450);
      } catch {
        // Ignore transient load error
      }
    }
  }, [video.videoId, video.durationSeconds, isReady]);

  // Mount YouTube IFrame Player API once (never destroy on track changes so autoplay stays unlocked)
  useEffect(() => {
    let cancelled = false;
    const hostEl = containerRef.current;
    if (!hostEl) return;

    setIsReady(false);
    setIsPlaying(false);
    isPlayingRef.current = false;
    loadedVideoIdRef.current = latestVideoIdRef.current;
    initialVideoIdRef.current = latestVideoIdRef.current;

    // Create a fresh child div because YT.Player replaces the target element
    hostEl.innerHTML = '';
    const mountDiv = document.createElement('div');
    mountDiv.style.width = '100%';
    mountDiv.style.height = '100%';
    hostEl.appendChild(mountDiv);

    const triggerTrackEnded = (target: YTPlayerInstance) => {
      const currentId = latestVideoIdRef.current;
      if (latestRef.current.repeatOne) {
        try {
          skippedIdsRef.current.clear();
          endedFiredForIdRef.current = null;
          target.seekTo(0, true);
          target.playVideo();
          setCurrentTime(0);
          isPlayingRef.current = true;
          setIsPlaying(true);
          return;
        } catch {
          // Fall through
        }
      }
      if (endedFiredForIdRef.current === currentId) return;
      endedFiredForIdRef.current = currentId;
      isPlayingRef.current = false;
      setIsPlaying(false);
      if (latestRef.current.autoPlayEnabled) {
        latestRef.current.onVideoEnded?.();
      }
    };

    loadYouTubeIframeAPI().then(() => {
      if (cancelled || !window.YT?.Player) return;

      const player = new window.YT.Player(mountDiv, {
        host: preferences.privacyEmbed
          ? 'https://www.youtube-nocookie.com'
          : 'https://www.youtube.com',
        videoId: initialVideoIdRef.current,
        playerVars: {
          autoplay: 1,
          controls: 1,
          enablejsapi: 1,
          origin: typeof window !== 'undefined' ? window.location.origin : undefined,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          cc_lang_pref: 'pt',
          hl: 'pt-BR',
        } as Record<string, string | number>,
        events: {
          onReady: (e) => {
            if (cancelled) return;
            playerRef.current = e.target;
            setIsReady(true);

            if (loadedVideoIdRef.current !== latestVideoIdRef.current) {
              loadedVideoIdRef.current = latestVideoIdRef.current;
              try {
                e.target.loadVideoById({ videoId: latestVideoIdRef.current, startSeconds: 0 });
              } catch {
                // Ignore
              }
            } else {
              try {
                e.target.playVideo();
              } catch {
                // Ignore autoplay rejection before user gesture
              }
            }

            const dur = e.target.getDuration();
            if (dur > 0) setDuration(dur);
            if (latestRef.current.playbackRate !== 1) {
              try {
                e.target.setPlaybackRate(latestRef.current.playbackRate);
              } catch {
                // Ignore if rate unsupported
              }
            }
          },
          onStateChange: (e) => {
            if (cancelled) return;
            const state = window.YT?.PlayerState;
            if (!state) return;

            if (
              e.data === state.UNSTARTED ||
              e.data === state.BUFFERING ||
              e.data === state.CUED
            ) {
              awaitingNewTrackRef.current = false;
            }

            if (e.data === state.PLAYING) {
              let curT = 0;
              let curDur = 0;
              try {
                curT = e.target.getCurrentTime?.() ?? 0;
                curDur = e.target.getDuration?.() ?? 0;
              } catch {
                // Ignore
              }
              if (awaitingNewTrackRef.current) {
                const elapsed = Date.now() - trackLoadStartedAtRef.current;
                const looksLikeNewTrack =
                  curT < 5 || elapsed > 800 || (curDur > 5 && curT < curDur - 2);
                if (!looksLikeNewTrack) return;
                awaitingNewTrackRef.current = false;
              }
              isPlayingRef.current = true;
              hasStartedCurrentTrackRef.current = true;
              consecutiveErrorsRef.current = 0;
              setIsPlaying(true);
              endedFiredForIdRef.current = null;
              latestRef.current.onPlaybackStart?.();
              if (curDur > 0) setDuration(curDur);
            } else if (e.data === state.PAUSED || e.data === state.BUFFERING) {
              isPlayingRef.current = false;
              setIsPlaying(false);
            } else if (e.data === state.ENDED) {
              if (!awaitingNewTrackRef.current && hasStartedCurrentTrackRef.current) {
                triggerTrackEnded(e.target);
              }
            }
          },
          onError: () => {
            if (cancelled) return;
            const currentId = latestVideoIdRef.current;
            consecutiveErrorsRef.current += 1;
            if (
              consecutiveErrorsRef.current < 3 &&
              errorSkippedIdRef.current !== currentId &&
              latestRef.current.autoPlayEnabled &&
              latestRef.current.hasNext
            ) {
              errorSkippedIdRef.current = currentId;
              window.setTimeout(() => {
                if (!cancelled && latestVideoIdRef.current === currentId) {
                  latestRef.current.onNextVideo?.();
                }
              }, 900);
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
  }, [preferences.privacyEmbed]);

  // Apply playback rate changes dynamically
  useEffect(() => {
    if (!isReady || !playerRef.current) return;
    try {
      playerRef.current.setPlaybackRate(preferences.playbackRate);
    } catch {
      // Ignore
    }
  }, [isReady, preferences.playbackRate]);

  // Real-time segment skipping + end-of-track safety polling loop
  useEffect(() => {
    if (!isReady) return;
    const timer = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      let t = 0;
      let dur = 0;
      let pState = -1;
      try {
        t = p.getCurrentTime();
        dur = p.getDuration();
        pState = p.getPlayerState?.() ?? -1;
      } catch {
        return;
      }
      if (awaitingNewTrackRef.current) {
        const elapsed = Date.now() - trackLoadStartedAtRef.current;
        const confirmedSwitch =
          pState !== 0 &&
          (t < 3 || (dur > 5 && t < dur - 2) || elapsed > 1500);
        if (!confirmedSwitch) return;
        awaitingNewTrackRef.current = false;
      }

      if (Number.isFinite(t)) {
        setCurrentTime((prev) => (Math.abs(t - prev) >= 0.05 ? t : prev));
      }
      if (Number.isFinite(dur) && dur > 0) {
        setDuration((prev) => (Math.abs(dur - prev) >= 0.5 ? dur : prev));
      }

      if (pState === 1) {
        hasStartedCurrentTrackRef.current = true;
        consecutiveErrorsRef.current = 0;
      }

      // Backup end-of-track detection in case YouTube IFrame drops ENDED in throttled tabs
      const reachedEnd =
        hasStartedCurrentTrackRef.current &&
        (pState === 0 || (dur > 3 && t >= dur - 0.3 && isPlayingRef.current));
      if (reachedEnd) {
        const currentId = latestVideoIdRef.current;
        if (latestRef.current.repeatOne) {
          try {
            skippedIdsRef.current.clear();
            endedFiredForIdRef.current = null;
            p.seekTo(0, true);
            p.playVideo();
            setCurrentTime(0);
            return;
          } catch {
            // Fall through
          }
        }
        if (endedFiredForIdRef.current !== currentId) {
          endedFiredForIdRef.current = currentId;
          isPlayingRef.current = false;
          setIsPlaying(false);
          if (latestRef.current.autoPlayEnabled) {
            latestRef.current.onVideoEnded?.();
          }
          return;
        }
      }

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
    }, 120);

    return () => window.clearInterval(timer);
  }, [isReady]);

  const handleTogglePlay = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    if (isPlaying) p.pauseVideo();
    else p.playVideo();
  }, [isPlaying]);

  useImperativeHandle(
    ref,
    () => ({
      pause: () => {
        try {
          playerRef.current?.pauseVideo();
        } catch {
          // Ignore
        }
      },
      play: () => {
        try {
          playerRef.current?.playVideo();
        } catch {
          // Ignore
        }
      },
      togglePlay: () => {
        handleTogglePlay();
      },
      restart: () => {
        try {
          skippedIdsRef.current.clear();
          endedFiredForIdRef.current = null;
          hasStartedCurrentTrackRef.current = false;
          awaitingNewTrackRef.current = false;
          trackLoadStartedAtRef.current = Date.now();
          playerRef.current?.seekTo(0, true);
          playerRef.current?.playVideo();
          setCurrentTime(0);
        } catch {
          // Ignore
        }
      },
    }),
    [handleTogglePlay]
  );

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

  // Keyboard shortcuts (ignored when minimized or typing in inputs/textareas)
  useEffect(() => {
    if (minimized) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape' && dimScreen) {
        setDimScreen(false);
        return;
      }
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
  }, [minimized, handleTogglePlay, handleSeekBy, handleSeekTo, currentOrNextSegment, dimScreen]);

  // Media Session API for mobile lock-screen / Dynamic Island / headphone controls
  useEffect(() => {
    if (!mediaSessionActive) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const hqThumb = `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`;
    const mqThumb = `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`;
    try {
      ms.metadata = new MediaMetadata({
        title: video.title,
        artist: video.channelName,
        album: musicMode ? 'CronosMusic' : 'CronosMusic · Vídeo',
        artwork: [
          { src: mqThumb, sizes: '320x180', type: 'image/jpeg' },
          { src: video.thumbnail || hqThumb, sizes: '480x360', type: 'image/jpeg' },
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
    safeSet('previoustrack', () => {
      const p = playerRef.current;
      const t = p ? p.getCurrentTime() : 0;
      if (t > 3 || !latestRef.current.hasPrev) {
        handleSeekTo(0);
      } else {
        latestRef.current.onPrevVideo?.();
      }
    });
    safeSet('nexttrack', () => {
      if (latestRef.current.onNextVideo) latestRef.current.onNextVideo();
      else latestRef.current.onVideoEnded?.();
    });

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
      safeSet('seekto', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
    };
  }, [
    mediaSessionActive,
    video.videoId,
    video.title,
    video.channelName,
    video.thumbnail,
    musicMode,
    handleSeekBy,
    handleSeekTo,
  ]);

  useEffect(() => {
    if (!mediaSessionActive) return;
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
  }, [mediaSessionActive, isPlaying, currentTime, duration, preferences.playbackRate]);

  // Screen Wake Lock so iPhone / Android keeps playing without auto-locking
  useEffect(() => {
    let disposed = false;
    const nav = navigator as unknown as {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release: () => Promise<void>;
          addEventListener?: (event: 'release', handler: () => void) => void;
        }>;
      };
    };

    const releaseLock = async () => {
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (!disposed) setWakeLockActive(false);
      if (lock) {
        try {
          await lock.release();
        } catch {
          // Ignore
        }
      }
    };

    const shouldHold = keepAwake && (isPlaying || dimScreen);

    const requestLock = async () => {
      if (!shouldHold || document.visibilityState !== 'visible' || !nav.wakeLock) return;
      if (wakeLockRef.current) return;
      try {
        const lock = await nav.wakeLock.request('screen');
        if (disposed) {
          await lock.release();
        } else {
          wakeLockRef.current = lock;
          setWakeLockActive(true);
          lock.addEventListener?.('release', () => {
            if (wakeLockRef.current === lock) {
              wakeLockRef.current = null;
              if (!disposed) setWakeLockActive(false);
            }
          });
        }
      } catch {
        if (!disposed) setWakeLockActive(false);
      }
    };

    if (shouldHold) {
      requestLock();
    } else {
      releaseLock();
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && shouldHold) {
        requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      releaseLock();
    };
  }, [isPlaying, keepAwake, dimScreen]);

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

  const handleCopyDownloadLink = async () => {
    const watchUrl = `https://www.youtube.com/watch?v=${video.videoId}`;
    try {
      await navigator.clipboard.writeText(watchUrl);
      setDownloadLinkCopied(true);
      window.setTimeout(() => setDownloadLinkCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadCover = async () => {
    if (downloadingCover || !isValidVideoId(video.videoId)) return;
    setDownloadingCover(true);
    const safeThumb = sanitizeThumbnailUrl(video.videoId, video.thumbnail);
    const candidates = Array.from(
      new Set(
        [
          `https://i.ytimg.com/vi/${video.videoId}/maxresdefault.jpg`,
          `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
          safeThumb,
        ].filter(Boolean)
      )
    );

    try {
      let blob: Blob | null = null;
      for (const candidate of candidates) {
        try {
          const res = await fetch(candidate, { referrerPolicy: 'no-referrer' });
          if (res.ok) {
            const b = await res.blob();
            if (b.size > 1500 && (!b.type || b.type.startsWith('image/'))) {
              blob = b;
              break;
            }
          }
        } catch {
          // Try next resolution candidate
        }
      }
      if (!blob) return;

      const cleanBase =
        video.title
          .replace(/[\\/:*?"<>|]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 70) || video.videoId;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${cleanBase}-capa.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      setCoverDownloaded(true);
      window.setTimeout(() => setCoverDownloaded(false), 2500);
    } finally {
      setDownloadingCover(false);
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

  const playerShellClass = minimized
    ? hideMiniBar
      ? 'pointer-events-none fixed right-2 bottom-2 h-px w-px overflow-hidden opacity-0'
      : 'mini-player-pos fixed right-2 left-2 z-40 flex items-center gap-2.5 overflow-hidden rounded-xl border border-white/12 bg-[#14171E]/95 p-2 shadow-2xl backdrop-blur-md lg:right-5 lg:left-[calc(15rem+1.25rem)] lg:gap-3 lg:px-3 lg:py-2.5'
    : `relative w-full overflow-hidden rounded-xl ring-1 ring-white/10 ${
        musicMode ? 'bg-[#07080B]' : 'bg-black'
      }`;

  const iframeSlotClass = minimized
    ? 'relative h-10 w-16 shrink-0 overflow-hidden rounded-md bg-black'
    : musicMode
      ? showMiniVideoInMusicMode
        ? 'relative z-10 mx-auto aspect-video w-full max-w-md border-b border-white/10 bg-black'
        : 'pointer-events-none absolute right-2 bottom-2 h-px w-px overflow-hidden opacity-0'
      : 'relative aspect-video w-full';

  return (
    <div className="w-full">
      {/* OLED Battery-Saving Dimmer Overlay (keeps iPhone awake without screen glare) */}
      {!minimized && dimScreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tela escurecida para economia de bateria"
          className="fixed inset-0 z-[70] flex flex-col items-center justify-between bg-[#020203]/98 px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-center"
        >
          <button
            type="button"
            onClick={() => setDimScreen(false)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 text-xs font-medium text-[#969BA8] transition-colors hover:text-white"
          >
            <Sun className="h-3.5 w-3.5" />
            Acender tela
          </button>

          <div className="max-w-xs space-y-4">
            <img
              src={video.thumbnail}
              alt=""
              referrerPolicy="no-referrer"
              className="mx-auto h-28 w-28 rounded-xl object-cover opacity-35"
            />
            <div>
              <p className="line-clamp-2 font-display text-base font-medium text-white/60">
                {video.title}
              </p>
              <p className="mt-1 text-xs text-white/35">{video.channelName}</p>
            </div>
            <p className="font-mono text-xs text-white/40 tabular-nums">
              {formatTime(currentTime)} / {duration > 0 ? formatTime(duration) : video.duration || '--:--'}
            </p>
            <div className="flex items-center justify-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => (hasPrev ? onPrevVideo?.() : handleSeekTo(0))}
                aria-label="Faixa anterior"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.05] text-white/60 hover:bg-white/10 hover:text-white"
              >
                <SkipBack className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                {isPlaying ? <Pause className="h-6 w-6" /> : <Play className="ml-0.5 h-6 w-6" />}
              </button>
              <button
                type="button"
                onClick={() => onNextVideo?.()}
                disabled={!hasNext}
                aria-label="Próxima faixa"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.05] text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-25"
              >
                <SkipForward className="h-5 w-5" />
              </button>
            </div>
          </div>

          <p className="text-[11px] text-white/30">
            {wakeLockActive
              ? 'Tela ativa sem bloquear · economia OLED ligada'
              : 'Mantenha o app em primeiro plano para evitar pausas no iPhone'}
          </p>
        </div>
      )}

      {/* Main Player Surface (YouTube iframe stays mounted at all times for seamless background play) */}
      <div className={playerShellClass}>
        {/* Top thin progress bar when minimized */}
        <div className={minimized ? 'pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-white/10' : 'hidden'}>
          <div
            className="h-full bg-[#E5484D] transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Ambient artwork wash in full Music Mode */}
        <img
          src={video.thumbnail}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className={
            !minimized && musicMode
              ? 'pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-20 blur-3xl'
              : 'hidden'
          }
        />

        {/* Actual YouTube IFrame container — ALWAYS in this exact tree slot so navigation never unmounts it */}
        <div className={iframeSlotClass}>
          <div ref={containerRef} className="h-full w-full" />
          {minimized && musicMode && (
            <img
              src={video.thumbnail}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
          )}
        </div>

        {/* Compact Docked Mini-Player Controls (shown while browsing other tabs) */}
        {minimized && (
          <>
            <button
              type="button"
              onClick={onExpand}
              className="flex min-w-0 flex-1 flex-col justify-center text-left"
              title="Abrir player completo"
            >
              <span className="truncate text-xs font-medium text-[#F4F5F7] sm:text-sm">
                {video.title}
              </span>
              <span className="truncate text-[11px] text-[#969BA8]">
                {video.channelName}
                {activePlaylistInfo
                  ? ` · ${activePlaylistInfo.name} (${activePlaylistInfo.index + 1}/${activePlaylistInfo.total})`
                  : ''}
                {duration > 0 ? ` · ${formatTime(currentTime)}/${formatTime(duration)}` : ''}
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => (currentTime > 3 || !hasPrev ? handleSeekTo(0) : onPrevVideo?.())}
                aria-label="Faixa anterior"
                className="hidden h-9 w-9 items-center justify-center rounded-full text-[#D1D5DB] transition-colors hover:bg-white/10 hover:text-white sm:inline-flex"
              >
                <SkipBack className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F5F7] text-[#0C0D10] transition-transform active:scale-95 hover:bg-white"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4" fill="currentColor" />
                ) : (
                  <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onNextVideo?.()}
                disabled={!hasNext}
                aria-label="Próxima faixa"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#D1D5DB] transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
              >
                <SkipForward className="h-4 w-4" />
              </button>

              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar player"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#969BA8] transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </>
        )}

        {/* Immersive Music Mode UI */}
        {!minimized && musicMode && (
          <div className="relative z-10 flex flex-col items-center px-4 py-5 sm:px-8 sm:py-9">
            <div className="flex w-full flex-wrap items-center justify-between gap-2 pb-4 sm:pb-5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-wide text-[#D1D5DB] uppercase">
                <Headphones className="h-3.5 w-3.5 text-[#E5484D]" />
                Modo música
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowLyrics((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                    showLyrics
                      ? 'bg-[#E5484D] text-white hover:bg-[#EF5A5F]'
                      : 'bg-white/[0.06] text-[#D1D5DB] hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <Music2 className="h-3.5 w-3.5" />
                  Letra
                </button>
                <button
                  type="button"
                  onClick={() => setShowMiniVideoInMusicMode((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white/[0.06] px-2.5 text-[11px] font-medium text-[#D1D5DB] transition-colors hover:bg-white/12 hover:text-white"
                >
                  <Video className="h-3.5 w-3.5" />
                  {showMiniVideoInMusicMode ? 'Ocultar vídeo' : 'Vídeo / PiP'}
                </button>
                <button
                  type="button"
                  onClick={() => setMusicMode(false)}
                  aria-label="Voltar ao modo vídeo"
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-white/[0.06] px-2.5 text-[11px] font-medium text-[#D1D5DB] transition-colors hover:bg-white/12 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  Fechar
                </button>
              </div>
            </div>

            {showLyrics && !showMiniVideoInMusicMode ? (
              <div className="w-full max-w-lg">
                <div className="mb-3 flex items-center gap-3 rounded-xl bg-white/[0.04] p-2.5 ring-1 ring-white/8">
                  <img
                    src={video.thumbnail}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-lg object-cover"
                  />
                  <div className="min-w-0 flex-1 text-left">
                    <h2 className="truncate font-display text-sm font-semibold text-[#F4F5F7]">
                      {video.title}
                    </h2>
                    <p className="truncate text-xs text-[#969BA8]">{video.channelName}</p>
                  </div>
                </div>
                <LyricsPanel
                  videoId={video.videoId}
                  title={video.title}
                  artist={video.channelName}
                  duration={video.durationSeconds || duration}
                  currentTime={currentTime}
                  onSeekTo={handleSeekTo}
                  compact
                />
              </div>
            ) : (
              <>
                {!showMiniVideoInMusicMode && (
                  <div className="relative h-44 w-44 overflow-hidden rounded-2xl bg-[#13151A] shadow-2xl ring-1 ring-white/15 sm:h-56 sm:w-56">
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className={`h-full w-full object-cover transition-transform duration-700 ${
                        isPlaying ? 'scale-[1.03]' : 'scale-100 opacity-85'
                      }`}
                    />
                  </div>
                )}

                <div className="mt-5 w-full max-w-md text-center">
                  <h2 className="line-clamp-2 font-display text-lg font-semibold leading-snug text-[#F4F5F7] sm:text-xl">
                    {video.title}
                  </h2>
                  <p className="mt-1 truncate text-sm text-[#969BA8]">{video.channelName}</p>
                </div>

                {showLyrics && showMiniVideoInMusicMode && (
                  <div className="mt-4 w-full max-w-lg">
                    <LyricsPanel
                      videoId={video.videoId}
                      title={video.title}
                      artist={video.channelName}
                      duration={video.durationSeconds || duration}
                      currentTime={currentTime}
                      onSeekTo={handleSeekTo}
                      compact
                    />
                  </div>
                )}
              </>
            )}

            {/* Oversized thumb-friendly Music Controls */}
            <div className="mt-5 flex w-full max-w-xs items-center justify-between gap-1 sm:mt-6 sm:w-auto sm:max-w-none sm:justify-center sm:gap-4">
              <button
                type="button"
                onClick={() => (currentTime > 3 || !hasPrev ? handleSeekTo(0) : onPrevVideo?.())}
                aria-label="Faixa anterior ou início"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[#F4F5F7] transition-colors hover:bg-white/14 sm:h-12 sm:w-12"
              >
                <SkipBack className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(-10)}
                aria-label="Voltar 10 segundos"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[#969BA8] transition-colors hover:bg-white/12 hover:text-white sm:h-11 sm:w-11"
              >
                <RotateCcw className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pausar música' : 'Reproduzir música'}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#F4F5F7] text-[#0C0D10] shadow-lg transition-transform active:scale-95 hover:bg-white sm:h-16 sm:w-16"
              >
                {isPlaying ? (
                  <Pause className="h-6 w-6 sm:h-7 sm:w-7" fill="currentColor" />
                ) : (
                  <Play className="ml-0.5 h-6 w-6 sm:h-7 sm:w-7" fill="currentColor" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(10)}
                aria-label="Avançar 10 segundos"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[#969BA8] transition-colors hover:bg-white/12 hover:text-white sm:h-11 sm:w-11"
              >
                <RotateCw className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => onNextVideo?.()}
                disabled={!hasNext}
                aria-label="Próxima faixa"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[#F4F5F7] transition-colors hover:bg-white/14 disabled:opacity-30 sm:h-12 sm:w-12"
              >
                <SkipForward className="h-5 w-5" />
              </button>
            </div>

            {/* Secondary Music Immersion Actions (Autoplay, Repeat, Wake Lock, OLED Dim, iOS Guide) */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              {onToggleAutoPlay && (
                <button
                  type="button"
                  onClick={onToggleAutoPlay}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    autoPlayEnabled
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-white/[0.06] text-[#969BA8] hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <Play className="h-3.5 w-3.5" />
                  {autoPlayEnabled ? 'Autoplay ativo' : 'Autoplay desligado'}
                </button>
              )}

              {activePlaylistInfo?.onToggleRepeatPlaylist && (
                <button
                  type="button"
                  onClick={activePlaylistInfo.onToggleRepeatPlaylist}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activePlaylistInfo.repeatPlaylist
                      ? 'bg-[#E5484D]/20 text-[#FF8085]'
                      : 'bg-white/[0.06] text-[#969BA8] hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" />
                  {activePlaylistInfo.repeatPlaylist ? 'Repetindo playlist' : 'Repetir playlist'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setRepeatOne((v) => !v)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  repeatOne
                    ? 'bg-[#E5484D]/20 text-[#FF8085]'
                    : 'bg-white/[0.06] text-[#969BA8] hover:bg-white/12 hover:text-white'
                }`}
              >
                <Repeat1 className="h-3.5 w-3.5" />
                {repeatOne ? 'Repetindo faixa' : 'Repetir faixa'}
              </button>

              {wakeLockSupported && (
                <button
                  type="button"
                  onClick={() => setKeepAwake((v) => !v)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    keepAwake
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-white/[0.06] text-[#969BA8] hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  {keepAwake
                    ? wakeLockActive
                      ? 'Tela ativa'
                      : 'Manter tela ativa'
                    : 'Permitir bloqueio'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setDimScreen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-white/12 hover:text-white whitespace-nowrap shrink-0"
              >
                <Moon className="h-3.5 w-3.5" />
                Escurecer OLED
              </button>

              <button
                type="button"
                onClick={() => setShowDownloadModal(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-white/12 hover:text-white whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar
              </button>

              <button
                type="button"
                onClick={() => setShowIosTips((v) => !v)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-white/12 hover:text-white whitespace-nowrap shrink-0"
              >
                <Info className="h-3.5 w-3.5" />
                Dicas iPhone
              </button>
            </div>

            {showIosTips && (
              <div className="mt-4 w-full max-w-md rounded-lg border border-white/10 bg-[#0C0D10]/90 p-3.5 text-left text-xs leading-relaxed text-[#969BA8]">
                <p className="font-medium text-[#F4F5F7]">
                  Como ouvir sem pausar no iPhone
                </p>
                <ul className="mt-2 list-disc space-y-1.5 pl-4">
                  <li>
                    <span className="text-[#D1D5DB]">Sem interrupções (recomendado):</span> deixe{' '}
                    <span className="text-[#D1D5DB]">Tela ativa</span> ligado e toque em{' '}
                    <span className="text-[#D1D5DB]">Escurecer OLED</span> para economizar bateria enquanto toca sem travar.
                  </li>
                  <li>
                    <span className="text-[#D1D5DB]">Com tela bloqueada (limite do iOS):</span> o Safari pausa iframes do YouTube ao bloquear a tela. Toque em{' '}
                    <span className="text-[#D1D5DB]">Vídeo / PiP</span>, ative tela cheia/PiP se disponível ou retome pelo{' '}
                    <span className="text-[#D1D5DB]">Play</span> na Central de Controle.
                  </li>
                  <li>
                    Os controles de fone Bluetooth e da tela de bloqueio usam a fila{' '}
                    <span className="text-[#D1D5DB]">Anterior / Próxima</span> e a barra de progresso real.
                  </li>
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Transient Skip Confirmation Toast */}
        {!minimized && skipNotice && (
          <div className="pointer-events-none absolute top-4 right-4 z-20 flex items-center gap-2 rounded-lg bg-[#0C0D10]/90 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-sm ring-1 ring-emerald-500/40">
            <FastForward className="h-3.5 w-3.5 text-emerald-400" />
            <span>
              {skipNotice.label} pulado
              {skipNotice.seconds > 0 ? ` · +${skipNotice.seconds}s` : ''}
            </span>
          </div>
        )}
      </div>

      {/* Full Watch-Only Controls (hidden while browsing other screens in minimized mode) */}
      <div className={minimized ? 'hidden' : ''}>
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

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] text-[#969BA8] tabular-nums">
          <span className="shrink-0">
            {formatTime(currentTime)} / {duration > 0 ? formatTime(duration) : video.duration || '--:--'}
          </span>
          <span className="min-w-0 text-right">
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
            onClick={() => setShowLyrics((v) => !v)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-[36px] whitespace-nowrap shrink-0 ${
              showLyrics
                ? 'bg-[#E5484D]/20 text-[#FF8085] hover:bg-[#E5484D]/30'
                : 'bg-[#181B22] text-[#F4F5F7] hover:bg-[#1E222B]'
            }`}
            title="Ver letra da música"
          >
            <Music2 className="h-3.5 w-3.5" />
            Letra
          </button>

          <button
            type="button"
            onClick={() => setMusicMode((v) => !v)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-[36px] whitespace-nowrap shrink-0 ${
              musicMode
                ? 'bg-[#E5484D] text-white hover:bg-[#EF5A5F]'
                : 'bg-[#181B22] text-[#F4F5F7] hover:bg-[#1E222B]'
            }`}
            title="Modo música imersivo para ouvir no celular"
          >
            <Headphones className="h-3.5 w-3.5" />
            {musicMode ? 'Modo música ativo' : 'Modo música'}
          </button>

          <button
            type="button"
            onClick={handleOpenScreenOverlayPiP}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-[36px] whitespace-nowrap shrink-0 ${
              pipActive
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-[#181B22] text-[#F4F5F7] hover:bg-[#1E222B]'
            }`}
            title="Abrir sobreposição de tela flutuante (Picture-in-Picture no Windows/Mac)"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[#E5484D]" />
            {pipActive ? 'PiP Flutuante Ativo' : 'Sobreposição PiP'}
          </button>

          {onToggleAutoPlay && (
            <button
              type="button"
              onClick={onToggleAutoPlay}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-[36px] whitespace-nowrap shrink-0 ${
                autoPlayEnabled
                  ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'bg-[#181B22] text-[#969BA8] hover:bg-[#1E222B] hover:text-white'
              }`}
              title="Reproduzir automaticamente a próxima música da fila"
            >
              <Play className="h-3.5 w-3.5" />
              {autoPlayEnabled ? 'Próxima automática' : 'Autoplay desligado'}
            </button>
          )}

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

      {/* Active Custom Playlist Strip */}
      {activePlaylistInfo && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#E5484D]/25 bg-[#E5484D]/10 px-3 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2 text-[#F4F5F7]">
            <ListMusic className="h-3.5 w-3.5 shrink-0 text-[#E5484D]" />
            <span className="truncate font-medium">{activePlaylistInfo.name}</span>
            <span className="shrink-0 font-mono text-[11px] text-[#D1D5DB] tabular-nums">
              {activePlaylistInfo.index + 1}/{activePlaylistInfo.total}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {activePlaylistInfo.onToggleRepeatPlaylist && (
              <button
                type="button"
                onClick={activePlaylistInfo.onToggleRepeatPlaylist}
                title="Repetir playlist ao terminar"
                className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                  activePlaylistInfo.repeatPlaylist
                    ? 'bg-[#E5484D] text-white'
                    : 'bg-white/10 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                }`}
              >
                <Repeat className="h-3 w-3" />
                {activePlaylistInfo.repeatPlaylist ? 'Loop ativo' : 'Loop'}
              </button>
            )}
            <button
              type="button"
              onClick={activePlaylistInfo.onExit}
              aria-label="Sair da playlist"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#D1D5DB] hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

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

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          {onSaveToPlaylist && (
            <button
              type="button"
              onClick={onSaveToPlaylist}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B] whitespace-nowrap shrink-0"
            >
              <ListPlus className="h-3.5 w-3.5 text-[#E5484D]" />
              Playlist
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowDownloadModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B] whitespace-nowrap shrink-0"
            title="Opções para baixar e salvar offline"
          >
            <Download className="h-3.5 w-3.5" />
            Baixar
          </button>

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

      {/* Video Mode Lyrics Panel */}
      {showLyrics && !musicMode && (
        <div className="mt-5">
          <LyricsPanel
            videoId={video.videoId}
            title={video.title}
            artist={video.channelName}
            duration={video.durationSeconds || duration}
            currentTime={currentTime}
            onSeekTo={handleSeekTo}
          />
        </div>
      )}

      {/* Segments List & Custom Skip Creator */}
      <div className="mt-6 grid gap-6 border-t border-white/10 pt-5 lg:grid-cols-2">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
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
                  <li key={seg.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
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
            O CronosMusic pula automaticamente trechos patrocinados via SponsorBlock e usa o player sem cookies para reduzir rastreamento. Anúncios nativos pré-roll dentro do iframe do YouTube são controlados pelo próprio YouTube no navegador.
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

      {/* Download / Offline Save Modal */}
      {showDownloadModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setShowDownloadModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Baixar música ou vídeo"
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#13151A] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/8 px-4 py-3.5 sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={video.thumbnail}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 shrink-0 rounded-lg object-cover bg-[#181B22]"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
                    Baixar e salvar offline
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-[#969BA8]">{video.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDownloadModal(false)}
                aria-label="Fechar"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#969BA8] hover:bg-white/8 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-4 sm:p-5">
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#D1D5DB]">
                Tanto o <span className="font-medium text-white">TurboScribe</span> quanto o <span className="font-medium text-white">ytsave.to</span> exigem verificação do Cloudflare no navegador e bloqueiam integração automática. Toque abaixo para copiar o link desta faixa e colar lá para baixar o MP3/MP4.
              </div>

              <div className="grid gap-2">
                <a
                  href="https://turboscribe.ai/pt/downloader/youtube/video"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void handleCopyDownloadLink();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl bg-[#E5484D] px-4 py-2.5 text-left text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F]"
                >
                  <span className="flex items-center gap-2.5">
                    <ExternalLink className="h-4 w-4 shrink-0" />
                    <span>
                      {downloadLinkCopied
                        ? 'Link copiado! Cole no TurboScribe'
                        : 'Copiar link e abrir TurboScribe'}
                    </span>
                  </span>
                  <span className="text-[11px] opacity-85">MP3 / MP4</span>
                </a>

                <a
                  href="https://app.ytsave.to/pt2/"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void handleCopyDownloadLink();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-[#181B22] px-4 py-2.5 text-left text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B]"
                >
                  <span className="flex items-center gap-2.5">
                    <ExternalLink className="h-4 w-4 shrink-0 text-[#969BA8]" />
                    <span>
                      {downloadLinkCopied
                        ? 'Link copiado! Cole no ytsave.to'
                        : 'Copiar link e abrir ytsave.to'}
                    </span>
                  </span>
                  <span className="text-[11px] text-[#969BA8]">Alternativo</span>
                </a>

                <button
                  type="button"
                  onClick={handleDownloadCover}
                  disabled={downloadingCover}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-[#181B22] px-4 py-2.5 text-left text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B] disabled:opacity-60"
                >
                  <span className="flex items-center gap-2.5">
                    <ImageDown className="h-4 w-4 text-[#E5484D]" />
                    {coverDownloaded
                      ? 'Capa salva em imagem (.jpg)'
                      : downloadingCover
                        ? 'Baixando capa...'
                        : 'Baixar capa da faixa (.jpg)'}
                  </span>
                  {coverDownloaded && <Check className="h-4 w-4 text-emerald-400" />}
                </button>

                <button
                  type="button"
                  onClick={handleCopyDownloadLink}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-[#181B22] px-4 py-2.5 text-left text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B]"
                >
                  <span className="flex items-center gap-2.5">
                    <Copy className="h-4 w-4 text-[#969BA8]" />
                    {downloadLinkCopied ? 'Link copiado!' : 'Copiar link da música / vídeo'}
                  </span>
                  {downloadLinkCopied && <Check className="h-4 w-4 text-emerald-400" />}
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-white/10 bg-[#181B22] px-4 py-2.5 text-left text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B]"
                >
                  <Share2 className="h-4 w-4 text-[#969BA8]" />
                  <span>Compartilhar ou salvar no celular</span>
                </button>

                {onSaveToPlaylist && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowDownloadModal(false);
                      onSaveToPlaylist();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-white/10 bg-[#181B22] px-4 py-2.5 text-left text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B]"
                  >
                    <ListPlus className="h-4 w-4 text-[#E5484D]" />
                    <span>Guardar em uma playlist</span>
                  </button>
                )}

                {onOpenLocalAudio && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowDownloadModal(false);
                      onOpenLocalAudio();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-white/10 bg-[#181B22] px-4 py-2.5 text-left text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B]"
                  >
                    <Headphones className="h-4 w-4 text-[#E5484D]" />
                    <span>Abrir músicas do aparelho (tela bloqueada)</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
