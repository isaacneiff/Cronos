import { useState } from 'react';
import { ListPlus, Play } from 'lucide-react';
import type { VideoItem } from '../types';

interface VideoCardProps {
  video: VideoItem;
  onSelect: (video: VideoItem) => void;
  onSaveToPlaylist?: (video: VideoItem) => void;
  onOpenChannel?: (channelName: string, videoId?: string) => void;
  compact?: boolean;
}

export function VideoCard({
  video,
  onSelect,
  onSaveToPlaylist,
  onOpenChannel,
  compact = false,
}: VideoCardProps) {
  const [imgError, setImgError] = useState(false);

  if (compact) {
    return (
      <div className="group flex w-full items-start gap-3 rounded-lg p-2 text-left transition-colors hover:bg-[#1E222B]">
        <button
          type="button"
          onClick={() => onSelect(video)}
          aria-label={`Reproduzir ${video.title}`}
          className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-md bg-[#181B22] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5484D]"
        >
          {!imgError ? (
            <img
              src={video.thumbnail}
              alt={video.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgError(true)}
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1B1F27] to-[#111318]">
              <Play className="h-5 w-5 text-[#666C7A]" />
            </div>
          )}
          {video.duration && (
            <span className="absolute right-1.5 bottom-1.5 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white tabular-nums">
              {video.duration}
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onSelect(video)}
            className="w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5484D]"
          >
            <h3 className="line-clamp-2 font-display text-[13px] leading-snug font-semibold text-[#F4F5F7] group-hover:text-white">
              {video.title}
            </h3>
          </button>
          {onOpenChannel && video.channelName ? (
            <button
              type="button"
              onClick={() => onOpenChannel(video.channelName, video.videoId)}
              className="mt-1 block max-w-full truncate text-left text-xs text-[#969BA8] transition-colors hover:text-[#F4F5F7] hover:underline"
              title={`Abrir canal de ${video.channelName}`}
            >
              {video.channelName}
            </button>
          ) : (
            <p className="mt-1 truncate text-xs text-[#969BA8]">{video.channelName}</p>
          )}
          {(video.views || video.publishedTime) && (
            <p className="mt-0.5 truncate text-[11px] text-[#666C7A]">
              {[video.views, video.publishedTime].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="group flex h-full flex-col">
      <button
        type="button"
        onClick={() => onSelect(video)}
        className="flex flex-1 flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E5484D]"
      >
        <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#181B22]">
          {!imgError ? (
            <img
              src={video.thumbnail}
              alt={video.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgError(true)}
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.025]"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1C2029] to-[#111318] p-4">
              <Play className="h-7 w-7 text-[#666C7A]" />
              <span className="line-clamp-1 text-xs text-[#969BA8]">{video.channelName}</span>
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
          {video.duration && (
            <span className="absolute right-2 bottom-2 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white tabular-nums">
              {video.duration}
            </span>
          )}
        </div>

        <div className="mt-3 flex flex-1 flex-col">
          <h3 className="line-clamp-2 font-display text-[15px] leading-snug font-semibold text-[#F4F5F7] transition-colors group-hover:text-white">
            {video.title}
          </h3>
        </div>
      </button>

      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-[#969BA8]">
          {onOpenChannel && video.channelName ? (
            <button
              type="button"
              onClick={() => onOpenChannel(video.channelName, video.videoId)}
              className="truncate text-left transition-colors hover:text-[#F4F5F7] hover:underline"
              title={`Abrir canal de ${video.channelName}`}
            >
              {video.channelName}
            </button>
          ) : (
            <span className="truncate">{video.channelName}</span>
          )}
          {video.views && (
            <>
              <span aria-hidden="true" className="text-[#666C7A]">
                ·
              </span>
              <span className="whitespace-nowrap">{video.views}</span>
            </>
          )}
          {video.publishedTime && (
            <>
              <span aria-hidden="true" className="text-[#666C7A]">
                ·
              </span>
              <span className="whitespace-nowrap">{video.publishedTime}</span>
            </>
          )}
        </div>

        {onSaveToPlaylist && (
          <button
            type="button"
            onClick={() => onSaveToPlaylist(video)}
            title="Adicionar à playlist"
            aria-label={`Adicionar ${video.title} à playlist`}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-[#181B22] px-2 text-[11px] font-medium text-[#969BA8] transition-colors hover:bg-[#222631] hover:text-white"
          >
            <ListPlus className="h-3.5 w-3.5" />
            <span className="sr-only sm:not-sr-only">Playlist</span>
          </button>
        )}
      </div>
    </div>
  );
}

