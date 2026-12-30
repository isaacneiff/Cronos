import { useState } from 'react';
import { Film, Search } from 'lucide-react';
import type { MovieItem } from '../types';

const GENRE_SHORTCUTS = [
  { label: 'Em alta', query: '' },
  { label: 'Ficção Científica', query: 'science fiction' },
  { label: 'Terror Clássico', query: 'horror' },
  { label: 'Film Noir', query: 'film noir' },
  { label: 'Comédia', query: 'comedy' },
  { label: 'Animação', query: 'cartoon animation' },
  { label: 'Documentários', query: 'documentary' },
  { label: 'Aventura', query: 'adventure' },
];

interface MoviesViewProps {
  movies: MovieItem[];
  activeQuery: string;
  isLoading: boolean;
  error: string;
  onSearch: (query: string) => void;
  onSelectMovie: (movie: MovieItem) => void;
}

function MoviePosterCard({
  movie,
  onSelect,
}: {
  movie: MovieItem;
  onSelect: (movie: MovieItem) => void;
}) {
  const [imgError, setImgError] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onSelect(movie)}
      className="group flex h-full flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E5484D]"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#181B22]">
        {!imgError ? (
          <img
            src={movie.thumbnail}
            alt={movie.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1C2029] to-[#111318] p-4 text-center">
            <Film className="h-7 w-7 text-[#666C7A]" />
            <span className="line-clamp-2 text-xs text-[#969BA8]">{movie.title}</span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
        {(movie.duration || movie.year) && (
          <span className="absolute right-2 bottom-2 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white tabular-nums">
            {[movie.year, movie.duration].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex flex-1 flex-col">
        <h3 className="line-clamp-2 font-display text-[14px] leading-snug font-semibold text-[#F4F5F7] group-hover:text-white">
          {movie.title}
        </h3>
        <p className="mt-1 truncate text-xs text-[#969BA8]">{movie.creator}</p>
      </div>
    </button>
  );
}

export function MoviesView({
  movies,
  activeQuery,
  isLoading,
  error,
  onSearch,
  onSelectMovie,
}: MoviesViewProps) {
  return (
    <div className="mx-auto w-full max-w-[1400px]">
      {/* Genre filter buttons */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2">
        {GENRE_SHORTCUTS.map((genre) => {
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
            {activeQuery ? `Filmes para "${activeQuery}"` : 'Filmes de domínio público'}
          </h1>
          <p className="mt-0.5 text-xs text-[#666C7A]">
            Catálogo gratuito via Internet Archive · sem propagandas no player direto
          </p>
        </div>
        {!isLoading && movies.length > 0 && (
          <span className="font-mono text-xs text-[#666C7A] tabular-nums">
            {movies.length} títulos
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
        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="animate-pulse">
              <div className="aspect-[2/3] w-full rounded-lg bg-[#181B22]" />
              <div className="mt-2.5 h-3.5 w-4/5 rounded bg-[#181B22]" />
              <div className="mt-1.5 h-3 w-1/2 rounded bg-[#13151A]" />
            </div>
          ))}
        </div>
      )}

      {!isLoading && !error && movies.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {movies.map((movie) => (
            <MoviePosterCard key={movie.id} movie={movie} onSelect={onSelectMovie} />
          ))}
        </div>
      )}

      {!isLoading && !error && movies.length === 0 && (
        <div className="mt-16 text-center">
          <Search className="mx-auto h-8 w-8 text-[#666C7A]" />
          <p className="mt-3 text-sm font-medium text-[#D1D5DB]">
            Nenhum filme encontrado
          </p>
          <p className="mt-1 text-xs text-[#666C7A]">
            Tente pesquisar por títulos em inglês (ex: Night of the Living Dead, Metropolis, Chaplin).
          </p>
        </div>
      )}
    </div>
  );
}
