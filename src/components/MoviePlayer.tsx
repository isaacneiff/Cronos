import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Folder,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
  Share2,
  Star,
} from 'lucide-react';
import type { MovieDetail, MovieHistoryItem } from '../types';
import { DEFAULT_FOLDERS } from '../types';
import { formatTime } from '../lib/validation';

interface MoviePlayerProps {
  movie: MovieDetail;
  loading: boolean;
  historyEntry?: MovieHistoryItem;
  defaultPlaybackRate: number;
  onBack: () => void;
  onToggleFavorite: () => void;
  onChangeFolder: (folder: string) => void;
  onSaveNote: (note: string) => void;
  onSaveProgress: (seconds: number) => void;
}

export function MoviePlayer({
  movie,
  loading,
  historyEntry,
  defaultPlaybackRate,
  onBack,
  onToggleFavorite,
  onChangeFolder,
  onSaveNote,
  onSaveProgress,
}: MoviePlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const lastSavedProgressRef = useRef<number>(0);

  const [useEmbedFallback, setUseEmbedFallback] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(defaultPlaybackRate || 1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [noteDraft, setNoteDraft] = useState(historyEntry?.note || '');
  const [noteSaved, setNoteSaved] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [resumedBanner, setResumedBanner] = useState<number | null>(null);

  useEffect(() => {
    setUseEmbedFallback(!movie.streamUrl);
    setNoteDraft(historyEntry?.note || '');
    lastSavedProgressRef.current = historyEntry?.progressSeconds || 0;
  }, [movie.id, movie.streamUrl, historyEntry?.note]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
  }, [playbackRate, movie.streamUrl]);

  // Restore saved progress when native HTML5 video metadata loads
  const handleLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
    const saved = historyEntry?.progressSeconds || 0;
    if (saved > 15 && (!el.duration || saved < el.duration - 20)) {
      el.currentTime = saved;
      setResumedBanner(saved);
      window.setTimeout(() => setResumedBanner(null), 4000);
    }
  };

  // Throttled progress persistence (only every >= 15s delta or on pause)
  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    const t = Math.floor(el.currentTime);
    if (Math.abs(t - lastSavedProgressRef.current) >= 15) {
      lastSavedProgressRef.current = t;
      onSaveProgress(t);
    }
  };

  const handlePauseOrEnded = () => {
    setIsPlaying(false);
    const el = videoRef.current;
    if (el && Number.isFinite(el.currentTime) && el.currentTime > 5) {
      lastSavedProgressRef.current = Math.floor(el.currentTime);
      onSaveProgress(Math.floor(el.currentTime));
    }
  };

  // Media Session API for lock-screen controls on mobile
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({
        title: movie.title,
        artist: movie.creator,
        album: 'Corto Filmes',
        artwork: [
          { src: movie.thumbnail, sizes: '480x720', type: 'image/jpeg' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch {
      // Ignore
    }

    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore
      }
    };

    safeSet('play', () => videoRef.current?.play());
    safeSet('pause', () => videoRef.current?.pause());
    safeSet('seekbackward', () => {
      if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 15);
    });
    safeSet('seekforward', () => {
      if (videoRef.current) videoRef.current.currentTime += 15;
    });

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
    };
  }, [movie.id, movie.title, movie.creator, movie.thumbnail]);

  // Wake Lock while actively watching movie on mobile
  useEffect(() => {
    let disposed = false;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    const release = async () => {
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
    if (isPlaying && nav.wakeLock && document.visibilityState === 'visible') {
      nav.wakeLock
        .request('screen')
        .then((lock) => {
          if (disposed) lock.release();
          else wakeLockRef.current = lock;
        })
        .catch(() => {});
    } else {
      release();
    }
    return () => {
      disposed = true;
      release();
    };
  }, [isPlaying]);

  const handleTogglePiP = async () => {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // Ignore if unsupported
    }
  };

  const handleShare = async () => {
    const url = `https://archive.org/details/${encodeURIComponent(movie.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: movie.title, url });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleSaveNote = () => {
    onSaveNote(noteDraft);
    setNoteSaved(true);
    window.setTimeout(() => setNoteSaved(false), 2000);
  };

  return (
    <div className="mx-auto w-full max-w-5xl">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-[#969BA8] transition-colors hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Voltar ao catálogo de filmes
      </button>

      {/* Player Surface */}
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
        {loading ? (
          <div className="flex h-full w-full items-center justify-center text-xs text-[#969BA8]">
            Carregando stream do Internet Archive...
          </div>
        ) : !useEmbedFallback && movie.streamUrl ? (
          <video
            ref={videoRef}
            src={movie.streamUrl}
            poster={movie.thumbnail}
            controls
            playsInline
            autoPlay
            onLoadedMetadata={handleLoadedMetadata}
            onPlay={() => setIsPlaying(true)}
            onPause={handlePauseOrEnded}
            onEnded={handlePauseOrEnded}
            onTimeUpdate={handleTimeUpdate}
            onError={() => setUseEmbedFallback(true)}
            className="h-full w-full bg-black object-contain"
          />
        ) : (
          <iframe
            src={movie.embedUrl}
            title={movie.title}
            allowFullScreen
            className="h-full w-full border-0"
          />
        )}

        {resumedBanner !== null && (
          <div className="pointer-events-none absolute top-4 right-4 rounded-lg bg-[#0C0D10]/90 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm ring-1 ring-white/15 tabular-nums">
            Continuando de {formatTime(resumedBanner)}
          </div>
        )}
      </div>

      {/* Controls Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {!useEmbedFallback && movie.streamUrl && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (videoRef.current) {
                    videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 15);
                  }
                }}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#1E222B] hover:text-white sm:min-h-[36px]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                -15s
              </button>
              <button
                type="button"
                onClick={() => {
                  if (videoRef.current) videoRef.current.currentTime += 15;
                }}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#1E222B] hover:text-white sm:min-h-[36px]"
              >
                <RotateCw className="h-3.5 w-3.5" />
                +15s
              </button>
              <select
                aria-label="Velocidade do filme"
                value={playbackRate}
                onChange={(e) => setPlaybackRate(Number(e.target.value))}
                className="min-h-[44px] rounded-lg bg-[#181B22] px-2.5 font-mono text-xs text-[#F4F5F7] outline-none sm:min-h-[36px] tabular-nums"
              >
                {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <option key={r} value={r} className="bg-[#13151A]">
                    {r}x
                  </option>
                ))}
              </select>
              {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
                <button
                  type="button"
                  onClick={handleTogglePiP}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#1E222B] hover:text-white sm:min-h-[36px]"
                >
                  <PictureInPicture2 className="h-3.5 w-3.5" />
                  PiP
                </button>
              )}
            </>
          )}

          {movie.streamUrl && (
            <button
              type="button"
              onClick={() => setUseEmbedFallback((v) => !v)}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#1E222B] hover:text-white sm:min-h-[36px]"
            >
              {useEmbedFallback ? 'Usar player direto' : 'Player alternativo'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#1E222B] hover:text-white sm:min-h-[36px]"
          >
            <Share2 className="h-3.5 w-3.5" />
            {shareCopied ? 'Copiado' : 'Compartilhar'}
          </button>
          <a
            href={`https://archive.org/details/${encodeURIComponent(movie.id)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#1E222B] hover:text-white sm:min-h-[36px]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Fonte
          </a>
        </div>
      </div>

      {/* Movie Metadata & History Controls */}
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-xl leading-snug font-semibold text-[#F4F5F7] sm:text-2xl">
            {movie.title}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#969BA8]">
            <span className="font-medium text-[#D1D5DB]">{movie.creator}</span>
            {movie.year && (
              <>
                <span aria-hidden="true" className="text-[#666C7A]">·</span>
                <span className="tabular-nums">{movie.year}</span>
              </>
            )}
            {movie.duration && (
              <>
                <span aria-hidden="true" className="text-[#666C7A]">·</span>
                <span className="tabular-nums">{movie.duration}</span>
              </>
            )}
            <span aria-hidden="true" className="text-[#666C7A]">·</span>
            <span className="text-xs text-[#666C7A]">Internet Archive · sem anúncios</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleFavorite}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors sm:min-h-[36px] ${
              historyEntry?.favorite
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-[#181B22] text-[#969BA8] hover:bg-[#1E222B] hover:text-white'
            }`}
          >
            <Star className="h-3.5 w-3.5" fill={historyEntry?.favorite ? 'currentColor' : 'none'} />
            {historyEntry?.favorite ? 'Favorito' : 'Favoritar'}
          </button>

          <div className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#181B22] px-2.5 text-xs text-[#969BA8] sm:min-h-[36px]">
            <Folder className="h-3.5 w-3.5 shrink-0" />
            <select
              aria-label="Organizar filme em pasta"
              value={historyEntry?.folder || 'Filmes'}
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

      {/* Synopsis + Personal Note */}
      <div className="mt-6 grid gap-6 border-t border-white/10 pt-5 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">Sinopse</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#969BA8]">
            {movie.description || 'Nenhuma sinopse detalhada disponível para este título no Internet Archive.'}
          </p>
          {movie.genres.length > 0 && (
            <p className="mt-3 text-xs text-[#666C7A]">
              {movie.genres.join(' · ')}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
              Anotação no histórico
            </h2>
            {noteSaved && <span className="text-xs text-emerald-400">Salvo</span>}
          </div>
          <textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            maxLength={500}
            rows={4}
            placeholder="Registre uma cena favorita, minuto ou impressão sobre este filme..."
            className="mt-2 w-full resize-none rounded-lg border border-white/10 bg-[#13151A] px-3.5 py-2.5 text-sm leading-relaxed text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-[#E5484D]/70"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="font-mono text-[11px] text-[#666C7A] tabular-nums">
              {noteDraft.length}/500
            </span>
            <button
              type="button"
              onClick={handleSaveNote}
              className="rounded-lg bg-[#181B22] px-3.5 py-1.5 text-xs font-medium text-[#F4F5F7] hover:bg-[#1E222B]"
            >
              Salvar anotação
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}