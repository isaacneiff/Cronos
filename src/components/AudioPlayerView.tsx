import {
  Download,
  FolderOpen,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Trash2,
} from 'lucide-react';
import type { AudioTrack } from '../types';
import { formatTime } from '../lib/validation';

const AUDIO_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

interface AudioPlayerViewProps {
  localTracks: AudioTrack[];
  activeTrack: AudioTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  hasPrev: boolean;
  hasNext: boolean;
  onPlayTrack: (track: AudioTrack, queue: AudioTrack[]) => void;
  onTogglePlay: () => void;
  onSeekBy: (delta: number) => void;
  onSeekTo: (seconds: number) => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onChangeRate: (rate: number) => void;
  onAddLocalFiles: (files: FileList) => void;
  onRemoveLocalTrack: (id: string) => void;
}

export function AudioPlayerView({
  localTracks,
  activeTrack,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  hasPrev,
  hasNext,
  onPlayTrack,
  onTogglePlay,
  onSeekBy,
  onSeekTo,
  onPrevTrack,
  onNextTrack,
  onChangeRate,
  onAddLocalFiles,
  onRemoveLocalTrack,
}: AudioPlayerViewProps) {
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const handleDownloadTrack = (track: AudioTrack) => {
    const cleanBase =
      track.title
        .replace(/[\\/:*?"<>|]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80) || 'musica-cronosmusic';
    const link = document.createElement('a');
    link.href = track.audioUrl;
    link.download = `${cleanBase}.mp3`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0">
      <div className="border-b border-white/10 pb-4">
        <h1 className="font-display text-lg font-semibold tracking-tight text-[#F4F5F7] sm:text-xl">
          Músicas do aparelho
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[#969BA8]">
          Reproduza seus arquivos MP3, M4A, AAC ou WAV com a tela bloqueada ou em segundo plano, com controles na tela de bloqueio.
        </p>
      </div>

      {/* Active Native Audio Player Card */}
      {activeTrack && (
        <div className="relative mt-5 overflow-hidden rounded-xl border border-white/10 bg-[#101217] p-4 sm:p-5">
          <img
            src={activeTrack.artwork || '/pwa-512x512.png'}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-15 blur-3xl"
          />
          <div className="relative z-10">
            <div className="flex items-center gap-3.5">
              <img
                src={activeTrack.artwork || '/pwa-512x512.png'}
                alt={activeTrack.title}
                referrerPolicy="no-referrer"
                className="h-16 w-16 shrink-0 rounded-lg bg-[#181B22] object-cover ring-1 ring-white/15 sm:h-20 sm:w-20"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-[#E5484D]">Arquivo local</p>
                <h2 className="mt-0.5 line-clamp-2 font-display text-sm font-semibold leading-snug text-[#F4F5F7] sm:text-base">
                  {activeTrack.title}
                </h2>
                <p className="mt-0.5 truncate text-xs text-[#969BA8]">{activeTrack.artist}</p>
              </div>
            </div>

            {/* Scrubber */}
            <div className="mt-4">
              <div
                className="relative h-2 w-full cursor-pointer overflow-hidden rounded-full bg-white/12"
                onClick={(e) => {
                  if (!duration) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                  onSeekTo(ratio * duration);
                }}
                role="slider"
                aria-label="Progresso da música"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(currentTime)}
                tabIndex={0}
              >
                <div
                  className="absolute inset-y-0 left-0 bg-[#E5484D] transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-[#969BA8] tabular-nums">
                <span>{formatTime(currentTime)}</span>
                <span>{duration > 0 ? formatTime(duration) : activeTrack.durationLabel || '--:--'}</span>
              </div>
            </div>

            {/* Controls */}
            <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
              <div className="flex w-full max-w-xs items-center justify-between gap-1 sm:w-auto sm:max-w-none sm:justify-start sm:gap-2.5">
                <button
                  type="button"
                  onClick={onPrevTrack}
                  disabled={!hasPrev && currentTime <= 3}
                  aria-label="Faixa anterior"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#F4F5F7] transition-colors hover:bg-white/12 disabled:opacity-30 sm:h-11 sm:w-11"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onSeekBy(-10)}
                  aria-label="Voltar 10 segundos"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[#969BA8] transition-colors hover:bg-white/12 hover:text-white sm:h-11 sm:w-11"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pausar música' : 'Reproduzir música'}
                  className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[#F4F5F7] text-[#0C0D10] shadow-lg transition-transform active:scale-95 hover:bg-white sm:h-14 sm:w-14"
                >
                  {isPlaying ? (
                    <Pause className="h-6 w-6" fill="currentColor" />
                  ) : (
                    <Play className="ml-0.5 h-6 w-6" fill="currentColor" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onSeekBy(10)}
                  aria-label="Avançar 10 segundos"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[#969BA8] transition-colors hover:bg-white/12 hover:text-white sm:h-11 sm:w-11"
                >
                  <RotateCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onNextTrack}
                  disabled={!hasNext}
                  aria-label="Próxima faixa"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#F4F5F7] transition-colors hover:bg-white/12 disabled:opacity-30 sm:h-11 sm:w-11"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={() => handleDownloadTrack(activeTrack)}
                  aria-label="Baixar música local"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-[#222631] hover:text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar
                </button>
                <select
                  aria-label="Velocidade da música"
                  value={playbackRate}
                  onChange={(e) => onChangeRate(Number(e.target.value))}
                  className="min-h-[38px] rounded-lg bg-[#181B22] px-2.5 font-mono text-xs text-[#F4F5F7] outline-none tabular-nums"
                >
                  {AUDIO_SPEEDS.map((r) => (
                    <option key={r} value={r} className="bg-[#13151A]">
                      {r}x
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-5 space-y-4">
        <label className="flex min-h-[56px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-[#13151A] px-4 py-4 text-sm font-medium text-[#F4F5F7] transition-colors hover:border-[#E5484D]/70 hover:bg-[#181B22]">
          <FolderOpen className="h-4 w-4 text-[#E5484D]" />
          <span>Adicionar músicas do aparelho</span>
          <input
            type="file"
            accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac"
            multiple
            className="sr-only"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </label>

        {localTracks.length === 0 ? (
          <div className="py-10 text-center">
            <Headphones className="mx-auto h-8 w-8 text-[#666C7A]" />
            <p className="mt-3 text-sm font-medium text-[#D1D5DB]">
              Nenhuma música local adicionada
            </p>
            <p className="mt-1 text-xs text-[#666C7A]">
              Escolha arquivos salvos no iPhone ou Android para ouvir em segundo plano com a tela bloqueada.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/8 border-t border-white/8">
            {localTracks.map((track) => {
              const isCurrent = activeTrack?.id === track.id;
              return (
                <li key={track.id} className="flex items-center justify-between gap-3 py-3">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, localTracks)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                        isCurrent ? 'bg-[#E5484D] text-white' : 'bg-[#181B22] text-[#969BA8]'
                      }`}
                    >
                      {isCurrent && isPlaying ? (
                        <Pause className="h-4 w-4" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#F4F5F7]">
                        {track.title}
                      </p>
                      <p className="truncate text-xs text-[#666C7A]">{track.artist}</p>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDownloadTrack(track)}
                      aria-label={`Baixar ${track.title}`}
                      className="rounded-md p-2.5 text-[#969BA8] hover:bg-white/8 hover:text-white"
                      title="Baixar arquivo de áudio"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveLocalTrack(track.id)}
                      aria-label={`Remover ${track.title}`}
                      className="rounded-md p-2.5 text-[#666C7A] hover:bg-white/8 hover:text-[#E5484D]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
