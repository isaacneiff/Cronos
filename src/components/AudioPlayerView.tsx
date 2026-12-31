import { useState } from 'react';
import {
  ArrowLeft,
  FolderOpen,
  Headphones,
  Pause,
  Play,
  Podcast,
  RotateCcw,
  RotateCw,
  Search,
  SkipBack,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import type { AudioTrack, PodcastEpisode, PodcastShow } from '../types';
import { formatTime } from '../lib/validation';

const PODCAST_TOPICS = [
  { label: 'Destaques BR', query: '' },
  { label: 'Tecnologia', query: 'tecnologia brasil' },
  { label: 'Notícias', query: 'notícias diário brasil' },
  { label: 'História', query: 'história podcast brasil' },
  { label: 'Ciência', query: 'ciência podcast brasil' },
  { label: 'Comédia', query: 'humor podcast brasil' },
  { label: 'Música', query: 'música podcast brasil' },
  { label: 'Cultura', query: 'cultura cinema livros brasil' },
];

const AUDIO_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

interface AudioPlayerViewProps {
  podcasts: PodcastShow[];
  podcastQuery: string;
  isLoadingPodcasts: boolean;
  podcastError: string;
  selectedShow: PodcastShow | null;
  episodes: PodcastEpisode[];
  isLoadingEpisodes: boolean;
  episodesError: string;
  localTracks: AudioTrack[];
  activeTrack: AudioTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  hasPrev: boolean;
  hasNext: boolean;
  onSearchPodcasts: (query: string) => void;
  onSelectShow: (show: PodcastShow) => void;
  onBackToShows: () => void;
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
  podcasts,
  podcastQuery,
  isLoadingPodcasts,
  podcastError,
  selectedShow,
  episodes,
  isLoadingEpisodes,
  episodesError,
  localTracks,
  activeTrack,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  hasPrev,
  hasNext,
  onSearchPodcasts,
  onSelectShow,
  onBackToShows,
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
  const [tab, setTab] = useState<'podcasts' | 'local'>('podcasts');
  const [searchDraft, setSearchDraft] = useState(podcastQuery);

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const episodeTracks: AudioTrack[] = episodes.map((ep) => ({
    id: `pod_${ep.id}`,
    title: ep.title,
    artist: `${ep.showTitle}${ep.author ? ` · ${ep.author}` : ''}`,
    artwork: ep.artwork,
    audioUrl: ep.audioUrl,
    source: 'podcast',
    durationLabel: ep.duration,
  }));

  const handlePodcastSearch = (e: React.FormEvent) => {
    e.preventDefault();
    onBackToShows();
    onSearchPodcasts(searchDraft);
  };

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0">
      {/* Header */}
      <div className="border-b border-white/10 pb-4">
        <h1 className="font-display text-lg font-semibold tracking-tight text-[#F4F5F7] sm:text-xl">
          Áudio em segundo plano
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[#969BA8]">
          Toca com a tela bloqueada ou usando outros apps (no iPhone, não feche o app arrastando para cima — apenas minimize ou bloqueie a tela).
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
                <p className="font-mono text-[10px] tracking-wide text-[#E5484D] uppercase">
                  {activeTrack.source === 'local' ? 'Arquivo local' : 'Podcast aberto'}
                </p>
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
                aria-label="Progresso do áudio"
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

            {/* Controls (stacked neatly on narrow phones so zero buttons clip off-screen) */}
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
                  onClick={() => onSeekBy(-15)}
                  aria-label="Voltar 15 segundos"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[#969BA8] transition-colors hover:bg-white/12 hover:text-white sm:h-11 sm:w-11"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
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
                  onClick={() => onSeekBy(30)}
                  aria-label="Avançar 30 segundos"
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

              <div className="flex w-full items-center justify-end sm:w-auto">
                <select
                  aria-label="Velocidade do áudio"
                  value={playbackRate}
                  onChange={(e) => onChangeRate(Number(e.target.value))}
                  className="min-h-[38px] rounded-lg bg-[#181B22] px-2.5 font-mono text-xs text-[#F4F5F7] outline-none tabular-nums"
                >
                  {AUDIO_SPEEDS.map((r) => (
                    <option key={r} value={r} className="bg-[#13151A]">
                      Velocidade {r}x
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Segmented Switch: Podcasts | Local Audio */}
      <div className="mt-5 flex w-full items-center gap-1 rounded-lg bg-[#13151A] p-1 sm:inline-flex sm:w-auto">
        <button
          type="button"
          onClick={() => setTab('podcasts')}
          className={`inline-flex min-h-[40px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap sm:flex-none sm:px-3.5 sm:text-xs ${
            tab === 'podcasts' ? 'bg-[#222631] text-white' : 'text-[#969BA8] hover:text-white'
          }`}
        >
          <Podcast className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Podcasts abertos</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('local')}
          className={`inline-flex min-h-[40px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap sm:flex-none sm:px-3.5 sm:text-xs ${
            tab === 'local' ? 'bg-[#222631] text-white' : 'text-[#969BA8] hover:text-white'
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Locais ({localTracks.length})</span>
        </button>
      </div>

      {tab === 'local' ? (
        <div className="mt-4 space-y-4">
          <label className="flex min-h-[52px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-[#13151A] px-4 py-4 text-sm font-medium text-[#F4F5F7] transition-colors hover:border-[#E5484D]/70 hover:bg-[#181B22]">
            <FolderOpen className="h-4 w-4 text-[#E5484D]" />
            <span>Selecionar músicas ou áudios do aparelho</span>
            <input
              type="file"
              accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac"
              multiple
              className="hidden"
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
                Nenhum arquivo adicionado
              </p>
              <p className="mt-1 text-xs text-[#666C7A]">
                Escolha arquivos MP3, M4A, AAC ou WAV salvos no iPhone/Android para ouvir com a tela bloqueada.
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
                    <button
                      type="button"
                      onClick={() => onRemoveLocalTrack(track.id)}
                      aria-label={`Remover ${track.title}`}
                      className="rounded-md p-2.5 text-[#666C7A] hover:bg-white/8 hover:text-[#E5484D]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : selectedShow ? (
        <div className="mt-4">
          <button
            type="button"
            onClick={onBackToShows}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-[#969BA8] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar aos podcasts
          </button>

          <div className="mt-3 flex items-center gap-4 border-b border-white/10 pb-4">
            <img
              src={selectedShow.artwork}
              alt={selectedShow.title}
              referrerPolicy="no-referrer"
              className="h-20 w-20 shrink-0 rounded-xl bg-[#181B22] object-cover ring-1 ring-white/10"
            />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold leading-snug text-[#F4F5F7]">
                {selectedShow.title}
              </h2>
              <p className="mt-0.5 text-xs text-[#969BA8]">{selectedShow.author}</p>
            </div>
          </div>

          {episodesError && (
            <div className="mt-6 rounded-lg border border-white/10 bg-[#13151A] p-4 text-center text-xs text-[#D1D5DB]">
              {episodesError}
            </div>
          )}

          {isLoadingEpisodes ? (
            <div className="mt-4 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-lg bg-[#181B22]" />
              ))}
            </div>
          ) : (
            !episodesError && (
              <ul className="mt-2 divide-y divide-white/8">
                {episodes.length === 0 ? (
                  <li className="py-10 text-center text-xs text-[#666C7A]">
                    Nenhum episódio com áudio direto disponível neste feed.
                  </li>
                ) : (
                  episodes.map((ep, idx) => {
                    const track = episodeTracks[idx];
                    const isCurrent = activeTrack?.id === track.id;
                    return (
                      <li key={ep.id} className="py-3.5">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(track, episodeTracks)}
                          className="flex w-full items-start gap-3 text-left"
                        >
                          <div
                            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                              isCurrent
                                ? 'bg-[#E5484D] text-white'
                                : 'bg-[#181B22] text-[#F4F5F7] hover:bg-[#222631]'
                            }`}
                          >
                            {isCurrent && isPlaying ? (
                              <Pause className="h-4 w-4" />
                            ) : (
                              <Play className="ml-0.5 h-4 w-4" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-sm font-medium text-[#F4F5F7]">
                              {ep.title}
                            </p>
                            {ep.description && (
                              <p className="mt-0.5 line-clamp-2 text-xs text-[#666C7A]">
                                {ep.description}
                              </p>
                            )}
                            <p className="mt-1 font-mono text-[11px] text-[#969BA8] tabular-nums">
                              {[ep.publishedAt, ep.duration].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            )
          )}
        </div>
      ) : (
        <div className="mt-4">
          <form onSubmit={handlePodcastSearch} className="flex min-w-0">
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#666C7A]" />
              <input
                type="text"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Buscar podcast aberto..."
                className="h-10 w-full min-w-0 rounded-l-lg border border-r-0 border-white/10 bg-[#13151A] pr-8 pl-9 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-white/25 sm:text-sm"
              />
              {searchDraft && (
                <button
                  type="button"
                  onClick={() => setSearchDraft('')}
                  aria-label="Limpar busca de podcast"
                  className="absolute right-2.5 text-[#666C7A] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="h-10 rounded-r-lg border border-white/10 bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] hover:bg-[#222631] whitespace-nowrap shrink-0 sm:px-4"
            >
              Buscar
            </button>
          </form>

          <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
            {PODCAST_TOPICS.map((topic) => {
              const active = podcastQuery.toLowerCase() === topic.query.toLowerCase();
              return (
                <button
                  key={topic.label}
                  type="button"
                  onClick={() => {
                    setSearchDraft(topic.query);
                    onSearchPodcasts(topic.query);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#F4F5F7] text-[#0C0D10]'
                      : 'bg-[#181B22] text-[#969BA8] hover:bg-[#222631] hover:text-white'
                  }`}
                >
                  {topic.label}
                </button>
              );
            })}
          </div>

          {podcastError && (
            <div className="mt-6 rounded-lg border border-white/10 bg-[#13151A] p-5 text-center">
              <p className="text-xs text-[#D1D5DB]">{podcastError}</p>
              <button
                type="button"
                onClick={() => onSearchPodcasts(podcastQuery)}
                className="mt-3 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-medium text-white hover:bg-[#EF5A5F]"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {isLoadingPodcasts ? (
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="animate-pulse">
                  <div className="aspect-square w-full rounded-xl bg-[#181B22]" />
                  <div className="mt-2 h-3.5 w-5/6 rounded bg-[#181B22]" />
                  <div className="mt-1.5 h-3 w-2/3 rounded bg-[#13151A]" />
                </div>
              ))}
            </div>
          ) : (
            !podcastError && (
              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                {podcasts.map((show) => (
                  <button
                    key={show.id}
                    type="button"
                    onClick={() => onSelectShow(show)}
                    className="group text-left"
                  >
                    <div className="aspect-square w-full overflow-hidden rounded-xl bg-[#181B22] ring-1 ring-white/8">
                      <img
                        src={show.artwork}
                        alt={show.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </div>
                    <p className="mt-2 line-clamp-2 font-display text-xs font-semibold leading-snug text-[#F4F5F7]">
                      {show.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[#666C7A]">{show.author}</p>
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
