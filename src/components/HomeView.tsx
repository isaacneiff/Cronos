import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Film,
  Headphones,
  ListMusic,
  ListPlus,
  Music,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  MusicPreferences,
  Playlist,
  VideoItem,
  WatchHistoryItem,
} from '../types';
import {
  getGenreOption,
  hasMusicPreferences,
  MUSIC_GENRE_OPTIONS,
} from '../lib/musicPrefs';

interface HomeViewProps {
  musicPrefs: MusicPreferences;
  playlists: Playlist[];
  watchHistory: WatchHistoryItem[];
  recommendations: VideoItem[];
  activeTasteKey: string;
  isLoadingRecommendations: boolean;
  recommendationsError: string;
  isMobileOS: boolean;
  activeVideoId?: string;
  onSaveMusicPrefs: (prefs: MusicPreferences) => void;
  onSelectTasteChip: (chip: { type: 'genre' | 'artist'; value: string; key: string }) => void;
  onRefreshRecommendations: () => void;
  onPlayVideo: (video: VideoItem, folder?: string) => void;
  onSaveToPlaylist: (video: VideoItem) => void;
  onOpenPlaylists: () => void;
  onPlayPlaylist: (playlist: Playlist, shuffle: boolean) => void;
  onCreatePlaylistQuick: () => void;
  onNavigate: (view: 'explore' | 'movies' | 'audio') => void;
}

interface TasteChip {
  type: 'genre' | 'artist';
  value: string;
  label: string;
  key: string;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

function TrackThumbnail({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#1C2029] to-[#12141A] text-[#666C7A] ${className || ''}`}
      >
        <Music className="h-6 w-6" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function HomeView({
  musicPrefs,
  playlists,
  watchHistory,
  recommendations,
  activeTasteKey,
  isLoadingRecommendations,
  recommendationsError,
  isMobileOS,
  activeVideoId,
  onSaveMusicPrefs,
  onSelectTasteChip,
  onRefreshRecommendations,
  onPlayVideo,
  onSaveToPlaylist,
  onOpenPlaylists,
  onPlayPlaylist,
  onCreatePlaylistQuick,
  onNavigate,
}: HomeViewProps) {
  const configured = hasMusicPreferences(musicPrefs);
  const onboardingComplete = musicPrefs.onboardingDone || configured;
  const [editingPrefs, setEditingPrefs] = useState(!onboardingComplete);
  const [draftGenres, setDraftGenres] = useState<string[]>(musicPrefs.genres);
  const [draftArtists, setDraftArtists] = useState<string[]>(musicPrefs.artists);
  const [artistInput, setArtistInput] = useState('');

  useEffect(() => {
    setDraftGenres(musicPrefs.genres);
    setDraftArtists(musicPrefs.artists);
  }, [musicPrefs]);

  useEffect(() => {
    if (onboardingComplete) {
      setEditingPrefs(false);
    }
  }, [onboardingComplete]);

  const tasteChips = useMemo<TasteChip[]>(() => {
    const chips: TasteChip[] = [];
    for (const id of musicPrefs.genres) {
      const meta = getGenreOption(id);
      if (meta) {
        chips.push({ type: 'genre', value: id, label: meta.label, key: `genre:${id}` });
      }
    }
    for (const artist of musicPrefs.artists) {
      chips.push({
        type: 'artist',
        value: artist,
        label: artist,
        key: `artist:${artist.toLowerCase()}`,
      });
    }
    return chips;
  }, [musicPrefs]);

  // Prioritize tracks saved under 'Música' folder, followed by recent history
  const recentTracks = useMemo(() => {
    const musicFirst = watchHistory.filter((w) => w.folder === 'Música');
    const others = watchHistory.filter((w) => w.folder !== 'Música');
    return [...musicFirst, ...others].slice(0, 8);
  }, [watchHistory]);

  const toggleDraftGenre = (id: string) => {
    setDraftGenres((prev) =>
      prev.includes(id) ? prev.filter((g) => g !== id) : prev.length < 10 ? [...prev, id] : prev
    );
  };

  const handleAddArtist = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = artistInput.trim().slice(0, 50);
    if (!clean) return;
    setDraftArtists((prev) => {
      if (prev.some((a) => a.toLowerCase() === clean.toLowerCase())) return prev;
      return [...prev, clean].slice(0, 12);
    });
    setArtistInput('');
  };

  const handleRemoveArtist = (artist: string) => {
    setDraftArtists((prev) => prev.filter((a) => a !== artist));
  };

  const handleSavePreferences = () => {
    // Capture pending artist typed into input even if user forgot to press Adicionar
    const pendingArtist = artistInput.trim().slice(0, 50);
    const nextArtists =
      pendingArtist && !draftArtists.some((a) => a.toLowerCase() === pendingArtist.toLowerCase())
        ? [...draftArtists, pendingArtist].slice(0, 12)
        : draftArtists;

    if (draftGenres.length === 0 && nextArtists.length === 0) return;

    const saved: MusicPreferences = {
      genres: draftGenres,
      artists: nextArtists,
      onboardingDone: true,
      updatedAtMs: Date.now(),
    };
    setArtistInput('');
    setEditingPrefs(false);
    onSaveMusicPrefs(saved);
  };

  const canSaveDraft = draftGenres.length > 0 || draftArtists.length > 0 || artistInput.trim().length > 0;

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-8 pb-4">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-white/8 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F4F5F7] sm:text-3xl">
            {getGreeting()}
          </h1>
          <p className="mt-1 text-sm text-[#969BA8]">
            {configured
              ? 'Músicas escolhidas a partir do seu gosto, sem pesquisa automática.'
              : 'Defina seus estilos e artistas favoritos para montar sua tela inicial.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {configured && (
            <button
              type="button"
              onClick={() => {
                setDraftGenres(musicPrefs.genres);
                setDraftArtists(musicPrefs.artists);
                setEditingPrefs((v) => !v);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#181B22] px-4 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] sm:min-h-[38px] whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#E5484D]" />
              {editingPrefs ? 'Fechar preferências' : 'Ajustar gostos'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPlaylists}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#181B22] px-4 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-[#222631] hover:text-white sm:min-h-[38px] whitespace-nowrap shrink-0"
          >
            <ListMusic className="h-3.5 w-3.5" />
            Playlists ({playlists.length})
          </button>
        </div>
      </div>

      {/* Inline Music Preference Setup / Editor */}
      {editingPrefs && (
        <section
          aria-label="Preferências musicais"
          className="rounded-2xl border border-white/10 bg-[#13151A] p-4 sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F4F5F7] sm:text-lg">
                {configured ? 'Atualize seus gostos musicais' : 'O que você gosta de ouvir?'}
              </h2>
              <p className="mt-0.5 text-xs text-[#969BA8]">
                Escolha seus estilos ou adicione artistas. A tela inicial carrega apenas o que você selecionar.
              </p>
            </div>
            <span className="font-mono text-xs text-[#666C7A] tabular-nums">
              {draftGenres.length} estilo{draftGenres.length === 1 ? '' : 's'}
              {draftArtists.length > 0
                ? ` · ${draftArtists.length} artista${draftArtists.length === 1 ? '' : 's'}`
                : ''}
            </span>
          </div>

          {/* Genre Selection Grid */}
          <div className="mt-5">
            <p className="mb-2.5 text-xs font-medium text-[#D1D5DB]">Estilos musicais</p>
            <div className="flex flex-wrap gap-2">
              {MUSIC_GENRE_OPTIONS.map((genre) => {
                const selected = draftGenres.includes(genre.id);
                return (
                  <button
                    key={genre.id}
                    type="button"
                    onClick={() => toggleDraftGenre(genre.id)}
                    aria-pressed={selected}
                    className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[38px] ${
                      selected
                        ? 'bg-[#E5484D] text-white'
                        : 'bg-[#181B22] text-[#D1D5DB] hover:bg-[#222631] hover:text-white'
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    {genre.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Favorite Artists */}
          <div className="mt-6">
            <p className="mb-2 text-xs font-medium text-[#D1D5DB]">
              Artistas ou bandas favoritas (opcional)
            </p>
            <form onSubmit={handleAddArtist} className="flex max-w-md gap-2">
              <input
                type="text"
                maxLength={50}
                value={artistInput}
                onChange={(e) => setArtistInput(e.target.value)}
                placeholder="Ex: Djavan, Racionais, Coldplay..."
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0C0D10] px-3 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none transition-colors focus:border-[#E5484D] sm:min-h-[38px] sm:text-sm"
              />
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#181B22] px-4 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] whitespace-nowrap shrink-0 sm:min-h-[38px]"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar
              </button>
            </form>

            {draftArtists.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {draftArtists.map((artist) => (
                  <button
                    key={artist}
                    type="button"
                    onClick={() => handleRemoveArtist(artist)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#181B22] px-3 text-xs font-medium text-[#F4F5F7] transition-colors hover:border-[#E5484D]/50 hover:text-[#FF8085] whitespace-nowrap shrink-0"
                    title={`Remover ${artist}`}
                  >
                    <span>{artist}</span>
                    <X className="h-3 w-3 shrink-0 opacity-70" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-white/8 pt-4">
            {configured && (
              <button
                type="button"
                onClick={() => setEditingPrefs(false)}
                className="min-h-[44px] rounded-lg px-4 text-xs font-medium text-[#969BA8] transition-colors hover:text-white sm:min-h-[38px]"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              disabled={!canSaveDraft}
              onClick={handleSavePreferences}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#E5484D] px-5 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-[38px]"
            >
              <Check className="h-3.5 w-3.5" />
              Salvar e carregar músicas
            </button>
          </div>
        </section>
      )}

      {/* Personalized Music Recommendations (strictly driven by user-saved preferences) */}
      {configured && (
        <section aria-label="Músicas para você">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
              Músicas para você
            </h2>
            <button
              type="button"
              onClick={onRefreshRecommendations}
              disabled={isLoadingRecommendations || !activeTasteKey}
              className="inline-flex min-h-[36px] w-fit items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#222631] hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingRecommendations ? 'animate-spin' : ''}`}
              />
              Atualizar
            </button>
          </div>

          {/* Interactive Taste Filter Tabs */}
          <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
            {tasteChips.map((chip) => {
              const isActive = activeTasteKey === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => onSelectTasteChip(chip)}
                  className={`min-h-[40px] rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[34px] ${
                    isActive
                      ? 'bg-[#F4F5F7] text-[#0C0D10]'
                      : 'bg-[#181B22] text-[#969BA8] hover:bg-[#222631] hover:text-white'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Prompt user to tap one if nothing loaded yet */}
          {!isLoadingRecommendations && !recommendationsError && recommendations.length === 0 && (
            <div className="mt-4 rounded-xl border border-white/8 bg-[#13151A] px-4 py-8 text-center">
              <Music className="mx-auto h-7 w-7 text-[#666C7A]" />
              <p className="mt-2.5 text-sm font-medium text-[#D1D5DB]">
                Toque em um estilo ou artista acima
              </p>
              <p className="mt-1 text-xs text-[#666C7A]">
                As faixas serão carregadas somente para a preferência que você escolher.
              </p>
            </div>
          )}

          {/* Error state */}
          {recommendationsError && (
            <div className="mt-4 rounded-xl border border-white/10 bg-[#13151A] p-5 text-center">
              <p className="text-sm text-[#D1D5DB]">{recommendationsError}</p>
              <button
                type="button"
                onClick={onRefreshRecommendations}
                className="mt-3 min-h-[40px] rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white hover:bg-[#EF5A5F]"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {/* Loading Skeletons */}
          {isLoadingRecommendations && (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="animate-pulse rounded-xl bg-[#13151A] p-2.5">
                  <div className="aspect-video w-full rounded-lg bg-[#181B22]" />
                  <div className="mt-3 h-4 w-5/6 rounded bg-[#181B22]" />
                  <div className="mt-2 h-3 w-1/2 rounded bg-[#181B22]/70" />
                </div>
              ))}
            </div>
          )}

          {/* Music Track Grid */}
          {!isLoadingRecommendations && !recommendationsError && recommendations.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {recommendations.map((track) => {
                const isCurrent = activeVideoId === track.videoId;
                return (
                  <article
                    key={track.videoId}
                    className={`group flex flex-col rounded-xl bg-[#13151A] p-2.5 transition-colors hover:bg-[#181B22] ${
                      isCurrent ? 'ring-1 ring-[#E5484D]/60' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayVideo(track, 'Música')}
                      className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#0C0D10] text-left"
                    >
                      <TrackThumbnail
                        src={track.thumbnail}
                        alt={track.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                      <span className="absolute right-2 bottom-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#E5484D] text-white shadow-lg transition-transform duration-200 group-hover:scale-105">
                        <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                      </span>
                      {track.duration && (
                        <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white tabular-nums">
                          {track.duration}
                        </span>
                      )}
                    </button>

                    <div className="mt-2.5 flex items-start justify-between gap-2 px-0.5">
                      <button
                        type="button"
                        onClick={() => onPlayVideo(track, 'Música')}
                        className="min-w-0 flex-1 text-left"
                      >
                        <h3 className="line-clamp-2 text-sm font-medium leading-snug text-[#F4F5F7]">
                          {track.title}
                        </h3>
                        <p className="mt-1 truncate text-xs text-[#969BA8]">
                          {track.channelName}
                          {track.views ? ` · ${track.views}` : ''}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaveToPlaylist(track)}
                        aria-label={`Salvar "${track.title}" na playlist`}
                        title="Salvar na playlist"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#969BA8] transition-colors hover:bg-white/8 hover:text-white"
                      >
                        <ListPlus className="h-4 w-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Your Playlists Section */}
      <section aria-label="Suas playlists">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">Suas playlists</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCreatePlaylistQuick}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 text-[#E5484D]" />
              Nova
            </button>
            {playlists.length > 0 && (
              <button
                type="button"
                onClick={onOpenPlaylists}
                className="text-xs font-medium text-[#969BA8] transition-colors hover:text-white whitespace-nowrap shrink-0"
              >
                Ver todas
              </button>
            )}
          </div>
        </div>

        {playlists.length === 0 ? (
          <div className="mt-3 flex flex-col items-start justify-between gap-3 rounded-xl border border-white/8 bg-[#13151A] p-4 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#F4F5F7]">
                Monte suas filas musicais
              </p>
              <p className="mt-0.5 text-xs text-[#969BA8]">
                Agrupe suas faixas favoritas para ouvir em sequência ou no modo aleatório.
              </p>
            </div>
            <button
              type="button"
              onClick={onCreatePlaylistQuick}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] whitespace-nowrap shrink-0 sm:min-h-[36px]"
            >
              <Plus className="h-3.5 w-3.5" />
              Criar playlist
            </button>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {playlists.slice(0, 4).map((playlist) => (
              <div
                key={playlist.id}
                className="flex items-center gap-3 rounded-xl bg-[#13151A] p-2.5 transition-colors hover:bg-[#181B22]"
              >
                <button
                  type="button"
                  onClick={onOpenPlaylists}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#0C0D10]">
                    <TrackThumbnail
                      src={playlist.customCover || playlist.coverThumbnail}
                      alt={playlist.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#F4F5F7]">{playlist.name}</p>
                    <p className="mt-0.5 text-xs text-[#969BA8] tabular-nums">
                      {playlist.itemCount} {playlist.itemCount === 1 ? 'faixa' : 'faixas'}
                    </p>
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onPlayPlaylist(playlist, false)}
                    disabled={playlist.itemCount === 0}
                    aria-label={`Tocar ${playlist.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E5484D] text-white transition-colors hover:bg-[#EF5A5F] disabled:opacity-30"
                  >
                    <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayPlaylist(playlist, true)}
                    disabled={playlist.itemCount === 0}
                    aria-label={`Aleatório em ${playlist.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-[#969BA8] transition-colors hover:bg-white/8 hover:text-white disabled:opacity-30"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recently Played / Continue Listening */}
      {recentTracks.length > 0 && (
        <section aria-label="Continuar ouvindo">
          <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">Continuar ouvindo</h2>
          <div className="mt-3 divide-y divide-white/6 rounded-xl bg-[#13151A]">
            {recentTracks.map((item) => {
              const video: VideoItem = {
                videoId: item.videoId,
                title: item.title,
                channelName: item.channelName,
                thumbnail: item.thumbnail,
                duration: item.duration,
                durationSeconds: item.durationSeconds,
                views: '',
                publishedTime: '',
              };
              const isCurrent = activeVideoId === item.videoId;
              return (
                <div
                  key={item.id}
                  className={`flex min-h-[64px] items-center gap-3 px-3 py-2 transition-colors hover:bg-white/[0.03] ${
                    isCurrent ? 'bg-[#E5484D]/[0.06]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayVideo(video, item.folder)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="relative h-11 w-16 shrink-0 overflow-hidden rounded-md bg-[#0C0D10]">
                      <TrackThumbnail
                        src={item.thumbnail}
                        alt={item.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#F4F5F7]">{item.title}</p>
                      <p className="truncate text-xs text-[#969BA8]">
                        {item.channelName}
                        {item.folder ? ` · ${item.folder}` : ''}
                        {item.duration ? ` · ${item.duration}` : ''}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveToPlaylist(video)}
                    aria-label={`Salvar "${item.title}" na playlist`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#969BA8] transition-colors hover:bg-white/8 hover:text-white"
                  >
                    <ListPlus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayVideo(video, item.folder)}
                    aria-label={`Ouvir ${item.title}`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#181B22] text-[#F4F5F7] transition-colors hover:bg-[#E5484D] hover:text-white"
                  >
                    <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Secondary Quick Access to Videos, Movies & Mobile Local Audio */}
      <section aria-label="Outras seções" className="border-t border-white/8 pt-6">
        <p className="mb-3 text-xs font-medium text-[#666C7A]">Também no CronosMusic</p>
        <div
          className={`grid grid-cols-1 gap-3 ${
            isMobileOS ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className="flex min-h-[60px] items-center gap-3 rounded-xl bg-[#13151A] px-4 py-3 text-left transition-colors hover:bg-[#181B22]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#181B22] text-[#D1D5DB]">
              <Compass className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#F4F5F7]">Explorar vídeos</p>
              <p className="truncate text-xs text-[#969BA8]">Pesquise qualquer música ou vídeo</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('movies')}
            className="flex min-h-[60px] items-center gap-3 rounded-xl bg-[#13151A] px-4 py-3 text-left transition-colors hover:bg-[#181B22]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#181B22] text-[#D1D5DB]">
              <Film className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#F4F5F7]">Filmes grátis</p>
              <p className="truncate text-xs text-[#969BA8]">Longas completos no YouTube</p>
            </div>
          </button>

          {isMobileOS && (
            <button
              type="button"
              onClick={() => onNavigate('audio')}
              className="flex min-h-[60px] items-center gap-3 rounded-xl bg-[#13151A] px-4 py-3 text-left transition-colors hover:bg-[#181B22]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#181B22] text-[#D1D5DB]">
                <Headphones className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F4F5F7]">Músicas do aparelho</p>
                <p className="truncate text-xs text-[#969BA8]">Arquivos locais com tela bloqueada</p>
              </div>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
