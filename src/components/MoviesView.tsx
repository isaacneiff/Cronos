import { Loader2, Search } from 'lucide-react';
import type { VideoItem } from '../types';
import { VideoCard } from './VideoCard';

const MOVIE_GENRES = [
  { label: 'Em alta', query: '' },
  { label: 'Ação', query: 'ação' },
  { label: 'Ficção Científica', query: 'ficção científica' },
  { label: 'Terror', query: 'terror' },
  { label: 'Comédia', query: 'comédia' },
  { label: 'Drama', query: 'drama' },
  { label: 'Suspense', query: 'suspense' },
  { label: 'Animação', query: 'animação' },
  { label: 'Clássicos', query: 'filme clássico completo dublado domínio público' },
  { label: 'Documentários', query: 'documentário completo em português' },
];

interface MoviesViewProps {
  movies: VideoItem[];
  activeQuery: string;
  isLoading: boolean;
  isLoadingMore?: boolean;
  hasMore?: boolean;
  error: string;
  onSearch: (query: string) => void;
  onLoadMore?: () => void;
  onSelectMovie: (video: VideoItem) => void;
  onSaveToPlaylist?: (video: VideoItem) => void;
}

export function MoviesView({
  movies,
  activeQuery,
  isLoading,
  isLoadingMore = false,
  hasMore = false,
  error,
  onSearch,
  onLoadMore,
  onSelectMovie,
  onSaveToPlaylist,
}: MoviesViewProps) {
  return (
    <div className="mx-auto w-full max-w-[1400px]">
      {/* Genre filter buttons */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2">
        {MOVIE_GENRES.map((genre) => {
          const isActive = activeQuery.toLowerCase() === genre.query.toLowerCase();
          return (
            <button
              key={genre.label}
              type="button"
              onClick={() => onSearch(genre.query)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[#F4F5F7] text-[#0C0D10]'
                  : 'bg-[#181B22] text-[#969BA8] hover:bg-[#222631] hover:text-white'
              }`}
            >
              {genre.label}
            </button>
          );
        })}
      </div>

      {/* Section Header */}
      <div className="mt-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-white/8 pb-3">
        <div>
          <h1 className="font-display text-lg font-semibold text-[#F4F5F7]">
            {activeQuery ? `Filmes grátis para "${activeQuery}"` : 'Filmes gratuitos no YouTube'}
          </h1>
          <p className="mt-0.5 text-xs text-[#666C7A]">
            Apenas filmes completos e gratuitos (+25 min), excluindo títulos pagos ou para alugar · abre com pulo de trechos
          </p>
        </div>
        {!isLoading && movies.length > 0 && (
          <span className="font-mono text-xs text-[#666C7A] tabular-nums">
            {movies.length} filmes
          </span>
        )}
      </div>

      {error && (
        <div className="mt-8 rounded-lg border border-white/10 bg-[#13151A] p-6 text-center">
          <p className="text-sm text-[#D1D5DB]">{error}</p>
          <button
            type="button"
            onClick={() => onSearch(activeQuery)}
            className="mt-4 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-medium text-white hover:bg-[#EF5A5F]"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {isLoading && (
        <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="animate-pulse">
              <div className="aspect-video w-full rounded-lg bg-[#181B22]" />
              <div className="mt-3 h-4 w-5/6 rounded bg-[#181B22]" />
              <div className="mt-2 h-3 w-2/3 rounded bg-[#13151A]" />
            </div>
          ))}
        </div>
      )}

      {!isLoading && !error && movies.length > 0 && (
        <>
          <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {movies.map((movie) => (
              <VideoCard
                key={movie.videoId}
                video={movie}
                onSelect={onSelectMovie}
                onSaveToPlaylist={onSaveToPlaylist}
              />
            ))}
          </div>

          {hasMore && onLoadMore && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={onLoadMore}
                disabled={isLoadingMore}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-[#181B22] px-5 text-xs font-semibold text-[#F4F5F7] transition-colors hover:bg-[#222631] disabled:opacity-60"
              >
                {isLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {isLoadingMore ? 'Carregando mais filmes...' : 'Carregar mais filmes'}
              </button>
            </div>
          )}
        </>
      )}

      {!isLoading && !error && movies.length === 0 && (
        <div className="mt-16 text-center">
          <Search className="mx-auto h-8 w-8 text-[#666C7A]" />
          <p className="mt-3 text-sm font-medium text-[#D1D5DB]">
            Nenhum filme gratuito encontrado
          </p>
          <p className="mt-1 text-xs text-[#666C7A]">
            Tente outro gênero ou busque pelo título do filme na barra superior.
          </p>
        </div>
      )}
    </div>
  );
}

