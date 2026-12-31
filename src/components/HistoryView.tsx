import { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  Film,
  Folder,
  ListMusic,
  ListPlus,
  Pin,
  Play,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { SearchHistoryItem, VideoItem, WatchHistoryItem } from '../types';
import { DEFAULT_FOLDERS } from '../types';
import {
  exportHistoryToCsv,
  formatRelativeDate,
  formatSavedDuration,
} from '../lib/validation';

interface HistoryViewProps {
  watchHistory: WatchHistoryItem[];
  searchHistory: SearchHistoryItem[];
  isSignedIn: boolean;
  onPlayVideo: (item: WatchHistoryItem) => void;
  onRunSearch: (query: string) => void;
  onUpdateWatchEntry: (
    id: string,
    patch: Partial<Pick<WatchHistoryItem, 'folder' | 'note' | 'favorite'>>
  ) => void;
  onDeleteWatchEntry: (id: string) => void;
  onClearWatchHistory: () => void;
  onTogglePinSearch: (id: string, pinned: boolean) => void;
  onDeleteSearchEntry: (id: string) => void;
  onClearSearchHistory: () => void;
  onSignIn: () => void;
  onOpenPlaylists?: () => void;
  playlistCount?: number;
  onSaveToPlaylist?: (video: VideoItem) => void;
}

type HistoryTab = 'all' | 'movies' | 'favorites' | 'searches';
type SortMode = 'recent' | 'skipped' | 'watched' | 'title';

export function HistoryView({
  watchHistory,
  searchHistory,
  isSignedIn,
  onPlayVideo,
  onRunSearch,
  onUpdateWatchEntry,
  onDeleteWatchEntry,
  onClearWatchHistory,
  onTogglePinSearch,
  onDeleteSearchEntry,
  onClearSearchHistory,
  onSignIn,
  onOpenPlaylists,
  playlistCount = 0,
  onSaveToPlaylist,
}: HistoryViewProps) {
  const [tab, setTab] = useState<HistoryTab>('all');
  const [folderFilter, setFolderFilter] = useState<string>('Todas');
  const [filterText, setFilterText] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [confirmClear, setConfirmClear] = useState(false);

  const folders = useMemo(() => {
    const set = new Set<string>(DEFAULT_FOLDERS);
    for (const item of watchHistory) {
      if (item.folder) set.add(item.folder);
    }
    return ['Todas', ...Array.from(set)];
  }, [watchHistory]);

  const filteredVideos = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let list = watchHistory.filter((item) => {
      if (tab === 'movies' && item.folder !== 'Filmes') return false;
      if (tab === 'favorites' && !item.favorite) return false;
      if (tab !== 'movies' && folderFilter !== 'Todas' && item.folder !== folderFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.channelName.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        item.folder.toLowerCase().includes(q)
      );
    });

    list = [...list].sort((a, b) => {
      if (sortMode === 'skipped') return b.skippedSeconds - a.skippedSeconds;
      if (sortMode === 'watched') return b.watchCount - a.watchCount;
      if (sortMode === 'title') return a.title.localeCompare(b.title, 'pt-BR');
      return b.watchedAtMs - a.watchedAtMs;
    });
    return list;
  }, [watchHistory, tab, folderFilter, filterText, sortMode]);

  const filteredSearches = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return searchHistory.filter((s) => !q || s.query.toLowerCase().includes(q));
  }, [searchHistory, filterText]);

  const totalSkippedSeconds = useMemo(
    () => watchHistory.reduce((acc, item) => acc + item.skippedSeconds, 0),
    [watchHistory]
  );

  const moviesCount = useMemo(
    () => watchHistory.filter((i) => i.folder === 'Filmes').length,
    [watchHistory]
  );

  const handleExportCsv = () => {
    const csv = exportHistoryToCsv(filteredVideos);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cronosmusic-historico-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-5xl">
      {/* Header & Metrics Row */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F4F5F7]">
            Histórico organizado
          </h1>
          <p className="mt-1 text-sm text-[#969BA8] tabular-nums">
            {watchHistory.length} vídeo{watchHistory.length === 1 ? '' : 's'} ({moviesCount} filme{moviesCount === 1 ? '' : 's'}) ·{' '}
            {searchHistory.length} pesquisa{searchHistory.length === 1 ? '' : 's'} ·{' '}
            <span className="font-mono text-[#D1D5DB]">
              {formatSavedDuration(totalSkippedSeconds)}
            </span>{' '}
            economizados
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenPlaylists && (
            <button
              type="button"
              onClick={onOpenPlaylists}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E5484D]/15 px-3.5 text-xs font-medium text-[#FF8085] transition-colors hover:bg-[#E5484D]/25 whitespace-nowrap shrink-0"
            >
              <ListMusic className="h-3.5 w-3.5" />
              Playlists{playlistCount > 0 ? ` (${playlistCount})` : ''}
            </button>
          )}
          {tab !== 'searches' && watchHistory.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#1E222B] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar CSV
            </button>
          )}

          {((tab === 'searches' && searchHistory.length > 0) ||
            (tab !== 'searches' && watchHistory.length > 0)) &&
            (!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#181B22] px-3.5 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#E5484D]/15 hover:text-[#EF5A5F] whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpar lista
              </button>
            ) : (
              <div className="flex items-center gap-1.5 rounded-lg border border-[#E5484D]/40 bg-[#181B22] px-2.5 py-1">
                <span className="text-xs text-[#F4F5F7]">Confirmar?</span>
                <button
                  type="button"
                  onClick={() => {
                    if (tab === 'searches') onClearSearchHistory();
                    else onClearWatchHistory();
                    setConfirmClear(false);
                  }}
                  className="rounded px-2 py-1 text-xs font-medium text-[#EF5A5F] hover:bg-[#E5484D]/20"
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded px-2 py-1 text-xs text-[#969BA8] hover:text-white"
                >
                  Não
                </button>
              </div>
            ))}
        </div>
      </div>

      {!isSignedIn && (
        <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-lg border border-white/10 bg-[#13151A] px-4 py-3 sm:flex-row sm:items-center">
          <p className="text-xs text-[#969BA8]">
            Seu histórico está salvo apenas neste navegador. Entre com Google para sincronizar na nuvem.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="rounded-lg bg-[#E5484D] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] whitespace-nowrap shrink-0"
          >
            Entrar com Google
          </button>
        </div>
      )}

      {/* Segmented Tabs + Filter Toolbar */}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#13151A] p-1 sm:inline-flex sm:w-auto">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'movies', label: 'Filmes' },
              { id: 'favorites', label: 'Favoritos' },
              { id: 'searches', label: 'Pesquisas' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setConfirmClear(false);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:px-3.5 ${
                tab === item.id ? 'bg-[#222631] text-white' : 'text-[#969BA8] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-md sm:justify-end">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#666C7A]" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={
                tab === 'searches' ? 'Filtrar pesquisas...' : 'Filtrar por título, canal ou nota...'
              }
              className="h-9 w-full rounded-lg border border-white/10 bg-[#13151A] pr-8 pl-8 text-xs text-[#F4F5F7] placeholder:text-[#666C7A] outline-none transition-colors focus:border-white/25"
            />
            {filterText && (
              <button
                type="button"
                onClick={() => setFilterText('')}
                aria-label="Limpar filtro"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#666C7A] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {tab !== 'searches' && (
            <select
              aria-label="Ordenar histórico"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="h-9 rounded-lg border border-white/10 bg-[#13151A] px-2.5 text-xs text-[#F4F5F7] outline-none"
            >
              <option value="recent">Mais recentes</option>
              <option value="skipped">Mais pulados</option>
              <option value="watched">Mais vistos</option>
              <option value="title">Título A–Z</option>
            </select>
          )}
        </div>
      </div>

      {/* Folder Filters */}
      {tab !== 'searches' && tab !== 'movies' && (
        <div className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1">
          {folders.map((folder) => (
            <button
              key={folder}
              type="button"
              onClick={() => setFolderFilter(folder)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                folderFilter === folder
                  ? 'bg-white/12 text-white'
                  : 'text-[#969BA8] hover:bg-white/6 hover:text-white'
              }`}
            >
              {folder}
            </button>
          ))}
        </div>
      )}

      {/* Content Lists */}
      {tab === 'searches' ? (
        filteredSearches.length === 0 ? (
          <div className="mt-12 text-center">
            <Search className="mx-auto h-8 w-8 text-[#666C7A]" />
            <p className="mt-3 text-sm font-medium text-[#D1D5DB]">
              Nenhuma pesquisa salva encontrada
            </p>
            <p className="mt-1 text-xs text-[#666C7A]">
              Suas buscas no YouTube aparecem aqui para você repetir com um clique.
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-white/8 border-t border-white/8">
            {filteredSearches.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-4 py-3 transition-colors hover:bg-white/[0.02]"
              >
                <button
                  type="button"
                  onClick={() => onRunSearch(item.query)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <Search className="h-4 w-4 shrink-0 text-[#666C7A]" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#F4F5F7] hover:underline">
                      {item.query}
                    </p>
                    <p className="mt-0.5 text-xs text-[#666C7A] tabular-nums">
                      {item.resultCount} resultados · {formatRelativeDate(item.searchedAtMs)}
                    </p>
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onTogglePinSearch(item.id, !item.pinned)}
                    aria-label={item.pinned ? 'Desafixar pesquisa' : 'Fixar pesquisa'}
                    className={`rounded-md p-2 transition-colors ${
                      item.pinned
                        ? 'text-amber-300 hover:bg-amber-500/15'
                        : 'text-[#666C7A] hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" fill={item.pinned ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSearchEntry(item.id)}
                    aria-label="Remover pesquisa"
                    className="rounded-md p-2 text-[#666C7A] transition-colors hover:bg-white/8 hover:text-[#E5484D]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : filteredVideos.length === 0 ? (
        <div className="mt-12 text-center">
          {tab === 'movies' ? (
            <Film className="mx-auto h-8 w-8 text-[#666C7A]" />
          ) : (
            <Play className="mx-auto h-8 w-8 text-[#666C7A]" />
          )}
          <p className="mt-3 text-sm font-medium text-[#D1D5DB]">
            {tab === 'movies' ? 'Nenhum filme assistido ainda' : 'Nenhum vídeo neste filtro'}
          </p>
          <p className="mt-1 text-xs text-[#666C7A]">
            {tab === 'movies'
              ? 'Abra a aba Filmes e escolha um filme gratuito do YouTube para vê-lo organizado aqui.'
              : 'Assista a qualquer vídeo ou filme gratuito do YouTube para salvá-lo aqui.'}
          </p>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-white/8 border-t border-white/8">
          {filteredVideos.map((item) => (
            <li
              key={item.id}
              className="group flex flex-col gap-3 py-4 transition-colors hover:bg-white/[0.015] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3.5">
                <button
                  type="button"
                  onClick={() => onPlayVideo(item)}
                  className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-md bg-[#181B22] sm:w-36"
                >
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  {item.duration && (
                    <span className="absolute right-1 bottom-1 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                      {item.duration}
                    </span>
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayVideo(item)}
                    className="block w-full text-left"
                  >
                    <h3 className="line-clamp-2 font-display text-sm font-semibold text-[#F4F5F7] hover:underline">
                      {item.title}
                    </h3>
                  </button>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#969BA8] tabular-nums">
                    <span>{item.channelName}</span>
                    <span aria-hidden="true" className="text-[#666C7A]">·</span>
                    <span>{formatRelativeDate(item.watchedAtMs)}</span>
                    {item.watchCount > 1 && (
                      <>
                        <span aria-hidden="true" className="text-[#666C7A]">·</span>
                        <span>{item.watchCount}× visto</span>
                      </>
                    )}
                    {item.skippedSeconds > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#666C7A]">·</span>
                        <span className="text-emerald-400">
                          {formatSavedDuration(item.skippedSeconds)} pulados
                        </span>
                      </>
                    )}
                  </div>
                  {item.note && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-[#666C7A]">{item.note}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap shrink-0 items-center justify-end gap-1.5 pl-0 sm:pl-4">
                <div className="inline-flex h-8 items-center gap-1 rounded-md bg-[#181B22] px-2 text-xs text-[#969BA8]">
                  <Folder className="h-3 w-3 shrink-0" />
                  <select
                    aria-label={`Pasta de ${item.title}`}
                    value={item.folder}
                    onChange={(e) => onUpdateWatchEntry(item.id, { folder: e.target.value })}
                    className="bg-transparent text-xs text-[#E5E7EB] outline-none"
                  >
                    {folders
                      .filter((f) => f !== 'Todas')
                      .map((f) => (
                        <option key={f} value={f} className="bg-[#13151A]">
                          {f}
                        </option>
                      ))}
                  </select>
                </div>
                {onSaveToPlaylist && (
                  <button
                    type="button"
                    onClick={() =>
                      onSaveToPlaylist({
                        videoId: item.videoId,
                        title: item.title,
                        channelName: item.channelName,
                        thumbnail: item.thumbnail,
                        duration: item.duration,
                        durationSeconds: item.durationSeconds,
                        views: '',
                        publishedTime: '',
                      })
                    }
                    aria-label="Salvar na playlist"
                    title="Salvar na playlist"
                    className="rounded-md p-2 text-[#666C7A] transition-colors hover:bg-white/8 hover:text-white"
                  >
                    <ListPlus className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onUpdateWatchEntry(item.id, { favorite: !item.favorite })}
                  aria-label={item.favorite ? 'Remover dos favoritos' : 'Favoritar'}
                  className={`rounded-md p-2 transition-colors ${
                    item.favorite
                      ? 'text-amber-300 hover:bg-amber-500/15'
                      : 'text-[#666C7A] hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <Star className="h-3.5 w-3.5" fill={item.favorite ? 'currentColor' : 'none'} />
                </button>
                <a
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir no YouTube"
                  className="rounded-md p-2 text-[#666C7A] transition-colors hover:bg-white/8 hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onDeleteWatchEntry(item.id)}
                  aria-label="Remover do histórico"
                  className="rounded-md p-2 text-[#666C7A] transition-colors hover:bg-white/8 hover:text-[#E5484D]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
