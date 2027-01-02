import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Loader2,
  Music2,
  Play,
  Plus,
  Radio,
  Search,
  Shuffle,
  Users,
} from 'lucide-react';
import type { VideoItem, WatchHistoryItem } from '../types';

interface ChannelMeta {
  channelId: string;
  name: string;
  handle: string;
  avatar: string;
  banner: string;
  subscriberCount: string;
}

interface ChannelViewProps {
  channelName: string;
  seedVideoId?: string;
  onClose: () => void;
  onPlayVideo: (video: VideoItem, folder?: string, queue?: VideoItem[]) => void;
  onSaveToPlaylist: (video: VideoItem) => void;
  watchHistory: WatchHistoryItem[];
}

export function ChannelView({
  channelName,
  seedVideoId,
  onClose,
  onPlayVideo,
  onSaveToPlaylist,
  watchHistory,
}: ChannelViewProps) {
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [channelMeta, setChannelMeta] = useState<ChannelMeta | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [nextToken, setNextToken] = useState('');
  const [filterText, setFilterText] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const cleanChannel = channelName.replace(/\s*-\s*Topic$/i, '').trim();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadingMore(false);
    setError('');
    setVideos([]);
    setNextToken('');
    setChannelMeta(null);
    setFilterText('');
    setAvatarFailed(false);
    setBannerFailed(false);
    seenIdsRef.current = new Set();

    const params = new URLSearchParams({
      name: cleanChannel,
      mode: 'music',
    });
    if (seedVideoId) {
      params.set('videoId', seedVideoId);
    }

    fetch(`/api/youtube/channel?${params.toString()}`)
      .then(async (res) => {
        const json = (await res.json()) as {
          channel?: ChannelMeta;
          videos?: VideoItem[];
          nextToken?: string;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok) {
          throw new Error(json.error || 'Erro ao carregar canal do artista.');
        }
        const incoming = Array.isArray(json.videos) ? json.videos : [];
        const unique: VideoItem[] = [];
        for (const v of incoming) {
          if (!v?.videoId || seenIdsRef.current.has(v.videoId)) continue;
          seenIdsRef.current.add(v.videoId);
          unique.push(v);
        }
        setChannelMeta(json.channel || null);
        setVideos(unique);
        setNextToken(typeof json.nextToken === 'string' ? json.nextToken : '');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar o canal.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cleanChannel, seedVideoId]);

  const handleLoadMore = useCallback(async () => {
    if (!nextToken || loadingMore || loading) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        token: nextToken,
        name: channelMeta?.name || cleanChannel,
        mode: 'music',
      });
      const res = await fetch(`/api/youtube/channel?${params.toString()}`);
      const json = (await res.json()) as {
        videos?: VideoItem[];
        nextToken?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Erro ao carregar mais músicas.');
      }
      const incoming = Array.isArray(json.videos) ? json.videos : [];
      const fresh: VideoItem[] = [];
      for (const v of incoming) {
        if (!v?.videoId || seenIdsRef.current.has(v.videoId)) continue;
        seenIdsRef.current.add(v.videoId);
        fresh.push(v);
      }
      if (fresh.length > 0) {
        setVideos((prev) => [...prev, ...fresh]);
      }
      setNextToken(typeof json.nextToken === 'string' ? json.nextToken : '');
    } catch {
      // Keep already loaded tracks; allow retry by clicking the button
    } finally {
      setLoadingMore(false);
    }
  }, [nextToken, loadingMore, loading, channelMeta?.name, cleanChannel]);

  // Automatically load more tracks as the user scrolls near the bottom (no 20-song cap)
  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !nextToken || loading || loadingMore || filterText.trim()) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          handleLoadMore();
        }
      },
      { rootMargin: '360px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [nextToken, loading, loadingMore, filterText, handleLoadMore]);

  const filteredVideos = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter((v) => v.title.toLowerCase().includes(q));
  }, [videos, filterText]);

  const displayName = channelMeta?.name || cleanChannel;
  const historyPlaysForChannel = useMemo(() => {
    const needle = cleanChannel.toLowerCase();
    const displayNeedle = displayName.toLowerCase();
    return watchHistory.filter((w) => {
      const wn = (w.channelName || '').toLowerCase();
      return wn.includes(needle) || wn.includes(displayNeedle);
    }).length;
  }, [watchHistory, cleanChannel, displayName]);

  const handleShufflePlay = () => {
    const pool = filteredVideos.length > 0 ? filteredVideos : videos;
    if (pool.length === 0) return;
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    onPlayVideo(shuffled[0], 'Música', shuffled);
  };

  return (
    <div className="mx-auto w-full max-w-6xl animate-fadeIn pb-6">
      {/* Artist / Creator Channel Header */}
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#13151A] shadow-2xl">
        {channelMeta?.banner && !bannerFailed && (
          <div className="relative h-28 w-full overflow-hidden sm:h-40">
            <img
              src={channelMeta.banner}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="h-full w-full object-cover opacity-80"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#13151A] via-[#13151A]/40 to-black/30" />
          </div>
        )}

        <div className={`relative p-5 sm:p-7 ${channelMeta?.banner && !bannerFailed ? '-mt-10 sm:-mt-12' : ''}`}>
          <div className="mb-4 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-medium text-[#F4F5F7] backdrop-blur-sm transition-colors hover:bg-white/20"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar
            </button>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#13151A] bg-gradient-to-br from-[#E5484D] to-[#7A1B1F] text-white shadow-xl sm:h-24 sm:w-24">
              {channelMeta?.avatar && !avatarFailed ? (
                <img
                  src={channelMeta.avatar}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Radio className="h-9 w-9" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-2xl font-bold tracking-tight text-[#F4F5F7] sm:text-3xl">
                  {displayName}
                </h1>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#969BA8]">
                {channelMeta?.handle && (
                  <span className="text-[#D1D5DB]">{channelMeta.handle}</span>
                )}
                {channelMeta?.subscriberCount && (
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-[#E5484D]" />
                    {channelMeta.subscriberCount}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Music2 className="h-3.5 w-3.5 text-[#969BA8]" />
                  {videos.length} {videos.length === 1 ? 'música carregada' : 'músicas carregadas'}
                  {nextToken ? '+' : ''}
                </span>
                {historyPlaysForChannel > 0 && (
                  <span>· {historyPlaysForChannel} já ouvidas por você</span>
                )}
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {videos.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => onPlayVideo(filteredVideos[0] || videos[0], 'Música', filteredVideos.length > 0 ? filteredVideos : videos)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#E5484D] px-5 text-xs font-medium text-white shadow-lg transition-colors hover:bg-[#EF5A5F] active:scale-[0.98]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Ouvir músicas
                </button>
                <button
                  type="button"
                  onClick={handleShufflePlay}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1C2029] px-4 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#252A36]"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  Aleatório
                </button>
              </>
            )}

            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#666C7A]" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar músicas deste canal..."
                className="h-10 w-full rounded-xl border border-white/10 bg-[#0C0D10]/80 pr-3 pl-9 text-xs text-[#F4F5F7] placeholder-[#666C7A] outline-none transition-colors focus:border-[#E5484D]/70"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Music-only catalog grid (unlimited continuation loading) */}
      <section className="mt-7" aria-label="Músicas do canal">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-semibold tracking-tight text-[#F4F5F7] sm:text-lg">
            Músicas de {displayName}
          </h2>
          {!loading && videos.length > 0 && (
            <span className="font-mono text-[11px] text-[#666C7A] tabular-nums">
              {filterText.trim()
                ? `${filteredVideos.length} de ${videos.length}`
                : `${videos.length}${nextToken ? '+' : ''} faixas`}
            </span>
          )}
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-xs text-[#969BA8]">
            <Loader2 className="h-6 w-6 animate-spin text-[#E5484D]" />
            <span>Carregando o catálogo oficial de músicas de {cleanChannel}...</span>
          </div>
        ) : error ? (
          <div className="mt-5 rounded-xl border border-[#E5484D]/30 bg-[#E5484D]/10 p-6 text-center text-xs text-[#FF8085]">
            {error}
          </div>
        ) : filteredVideos.length === 0 ? (
          <div className="mt-10 rounded-xl border border-white/8 bg-[#13151A] px-4 py-12 text-center text-xs text-[#969BA8]">
            {filterText.trim()
              ? 'Nenhuma música encontrada com esse filtro neste canal.'
              : 'Nenhuma música encontrada neste canal.'}
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredVideos.map((video) => (
                <article
                  key={video.videoId}
                  className="group flex flex-col justify-between overflow-hidden rounded-xl border border-white/6 bg-[#13151A] p-2.5 transition-colors hover:border-white/15 hover:bg-[#181B22]"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onPlayVideo(video, 'Música', filteredVideos)}
                      aria-label={`Ouvir ${video.title}`}
                      className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#0C0D10] text-left"
                    >
                      <img
                        src={video.thumbnail}
                        alt={video.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
                      {video.duration && (
                        <span className="absolute bottom-2 left-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                          {video.duration}
                        </span>
                      )}
                      <span className="absolute right-2 bottom-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#E5484D] text-white shadow-lg transition-transform duration-200 group-hover:scale-105">
                        <Play className="ml-0.5 h-4 w-4 fill-current" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayVideo(video, 'Música', filteredVideos)}
                      className="mt-2.5 w-full text-left"
                    >
                      <h3 className="line-clamp-2 text-sm font-medium leading-snug text-[#F4F5F7] group-hover:text-white">
                        {video.title}
                      </h3>
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/6 pt-2.5 text-[11px] text-[#969BA8]">
                    <span className="truncate tabular-nums">
                      {video.views || video.publishedTime || displayName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSaveToPlaylist(video)}
                      aria-label={`Salvar "${video.title}" na playlist`}
                      title="Salvar na playlist"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#969BA8] transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {/* Sentinel + Load More Button for full unlimited channel catalog */}
            {nextToken && (
              <div ref={loadMoreRef} className="mt-8 flex flex-col items-center gap-3">
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-[#181B22] px-6 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] disabled:opacity-60"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#E5484D]" />
                      Carregando mais músicas...
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-4 w-4" />
                      Carregar mais músicas do canal
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
