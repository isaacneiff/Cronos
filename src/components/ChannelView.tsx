import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Music, Play, Plus, Radio, Search, Star, Users, X } from 'lucide-react';
import type { VideoItem, WatchHistoryItem } from '../types';

interface ChannelViewProps {
  channelName: string;
  onClose: () => void;
  onPlayVideo: (video: VideoItem, folder?: string) => void;
  onSaveToPlaylist: (video: VideoItem) => void;
  watchHistory: WatchHistoryItem[];
}

export function ChannelView({
  channelName,
  onClose,
  onPlayVideo,
  onSaveToPlaylist,
  watchHistory,
}: ChannelViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [filterText, setFilterText] = useState('');

  const cleanChannel = channelName.replace(/\s*-\s*Topic$/i, '').trim();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    const query = `${cleanChannel} músicas e vídeos oficial`;
    fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`)
      .then(async (res) => {
        const json = (await res.json()) as { videos?: VideoItem[]; error?: string };
        if (cancelled) return;
        if (!res.ok || !Array.isArray(json.videos)) {
          throw new Error(json.error || 'Erro ao carregar canal do artista.');
        }
        setVideos(json.videos);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar o canal.');
        setVideos([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cleanChannel]);

  const filteredVideos = videos.filter((v) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return v.title.toLowerCase().includes(q) || v.channelName.toLowerCase().includes(q);
  });

  const historyPlaysForChannel = watchHistory.filter(
    (w) => w.channelName.toLowerCase().includes(cleanChannel.toLowerCase())
  ).length;

  return (
    <div className="mx-auto w-full max-w-5xl animate-fadeIn">
      {/* Channel Header Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#1C202E] via-[#13151A] to-[#0C0D10] p-6 sm:p-8 shadow-2xl">
        <div className="absolute top-4 right-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar canal"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E5484D] to-[#8C1D21] text-white shadow-xl sm:h-24 sm:w-24">
            <Radio className="h-10 w-10" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#E5484D]/20 px-2.5 py-0.5 text-[11px] font-medium text-[#FF8085]">
              Canal Oficial do Artista / YouTube
            </span>
            <h1 className="mt-2 truncate font-display text-2xl font-bold tracking-tight text-[#F4F5F7] sm:text-3xl">
              {cleanChannel}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#969BA8]">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-[#E5484D]" />
                {videos.length > 0 ? `${videos.length}+ faixas disponíveis` : 'Canal verificado'}
              </span>
              <span>·</span>
              <span>{historyPlaysForChannel > 0 ? `Você já ouviu ${historyPlaysForChannel} faixas aqui` : 'Descoberta musical'}</span>
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {videos.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayVideo(videos[0], 'Música')}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#E5484D] px-5 text-xs font-medium text-white shadow-lg transition-transform active:scale-95 hover:bg-[#EF5A5F]"
            >
              <Play className="h-4 w-4 fill-current" />
              Ouvir principais
            </button>
          )}
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#666C7A]" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filtrar faixas do canal..."
              className="h-10 w-full rounded-xl border border-white/10 bg-[#13151A]/80 pr-3 pl-9 text-xs text-[#F4F5F7] placeholder-[#666C7A] outline-none transition-colors focus:border-white/25"
            />
          </div>
        </div>
      </div>

      {/* Tracks / Videos Grid */}
      <div className="mt-8">
        <h2 className="font-display text-lg font-semibold tracking-tight text-[#F4F5F7]">
          Músicas e Vídeos do Canal ({filteredVideos.length})
        </h2>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-xs text-[#969BA8]">
            <Loader2 className="h-6 w-6 animate-spin text-[#E5484D]" />
            <span>Buscando conteúdos do canal no YouTube...</span>
          </div>
        ) : error ? (
          <div className="mt-6 rounded-xl border border-[#E5484D]/30 bg-[#E5484D]/10 p-6 text-center text-xs text-[#FF8085]">
            {error}
          </div>
        ) : filteredVideos.length === 0 ? (
          <div className="mt-12 text-center text-xs text-[#666C7A]">
            Nenhum vídeo encontrado para este canal.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredVideos.map((video) => (
              <div
                key={video.videoId}
                className="group flex flex-col justify-between overflow-hidden rounded-xl border border-white/8 bg-[#13151A] p-3 transition-all hover:border-white/20 hover:bg-[#181B22]"
              >
                <div>
                  <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black">
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    {video.duration && (
                      <span className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                        {video.duration}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onPlayVideo(video, 'Música')}
                      aria-label="Reproduzir"
                      className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100"
                    >
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E5484D] text-white shadow-xl transition-transform active:scale-95">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </div>
                    </button>
                  </div>
                  <h3 className="mt-3 line-clamp-2 font-display text-sm font-semibold text-[#F4F5F7] group-hover:text-white">
                    {video.title}
                  </h3>
                  <p className="mt-1 truncate text-xs text-[#969BA8]">{video.channelName}</p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/6 pt-3 text-xs text-[#969BA8]">
                  <span className="tabular-nums">{video.views || video.publishedTime || 'Destaque'}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSaveToPlaylist(video)}
                      aria-label="Salvar na playlist"
                      title="Salvar na playlist"
                      className="rounded-lg p-1.5 text-[#969BA8] transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onPlayVideo(video, 'Música')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-[#E5484D]"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Ouvir
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
