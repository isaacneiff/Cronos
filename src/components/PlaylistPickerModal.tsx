import { useEffect, useState } from 'react';
import { Check, ListPlus, Plus, X } from 'lucide-react';
import type { Playlist, PlaylistItem, VideoItem } from '../types';
import { LIMITS } from '../lib/validation';

interface PlaylistPickerModalProps {
  video: VideoItem | null;
  playlists: Playlist[];
  playlistItemsById: Record<string, PlaylistItem[]>;
  onEnsureItemsLoaded: (playlistId: string) => void;
  onToggleVideo: (playlist: Playlist, video: VideoItem, isInside: boolean) => Promise<void>;
  onCreateAndAdd: (name: string, description: string, video: VideoItem) => Promise<void>;
  onClose: () => void;
}

export function PlaylistPickerModal({
  video,
  playlists,
  playlistItemsById,
  onEnsureItemsLoaded,
  onToggleVideo,
  onCreateAndAdd,
  onClose,
}: PlaylistPickerModalProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!video) return;
    playlists.forEach((p) => {
      if (!playlistItemsById[p.id]) {
        onEnsureItemsLoaded(p.id);
      }
    });
  }, [video, playlists, playlistItemsById, onEnsureItemsLoaded]);

  useEffect(() => {
    if (!video) {
      setCreating(false);
      setName('');
      setDescription('');
      setError('');
    }
  }, [video]);

  if (!video) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('Digite um nome para a playlist.');
      return;
    }
    setError('');
    setBusyId('__create__');
    try {
      await onCreateAndAdd(clean, description.trim(), video);
      setName('');
      setDescription('');
      setCreating(false);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Salvar vídeo em playlist"
    >
      <div
        className="max-h-[85dvh] w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#13151A] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/8 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
              Salvar na playlist
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#969BA8]">{video.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#969BA8] hover:bg-white/8 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Playlist Checkboxes */}
        <div className="flex-1 overflow-y-auto px-4 py-2 sm:px-5">
          {playlists.length === 0 ? (
            <div className="py-8 text-center">
              <ListPlus className="mx-auto h-7 w-7 text-[#666C7A]" />
              <p className="mt-2 text-xs text-[#969BA8]">
                Você ainda não criou nenhuma playlist.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/6">
              {playlists.map((playlist) => {
                const items = playlistItemsById[playlist.id];
                const loading = !items;
                const isInside = Boolean(items?.some((i) => i.videoId === video.videoId));
                const isBusy = busyId === playlist.id;
                return (
                  <li key={playlist.id}>
                    <button
                      type="button"
                      disabled={loading || isBusy}
                      onClick={async () => {
                        setBusyId(playlist.id);
                        try {
                          await onToggleVideo(playlist, video, isInside);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#F4F5F7]">
                          {playlist.name}
                        </p>
                        <p className="font-mono text-[11px] text-[#666C7A] tabular-nums">
                          {playlist.itemCount} vídeo{playlist.itemCount === 1 ? '' : 's'}
                        </p>
                      </div>
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          isInside
                            ? 'border-[#E5484D] bg-[#E5484D] text-white'
                            : 'border-white/20 bg-[#0C0D10] text-transparent'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Inline New Playlist Form */}
        <div className="border-t border-white/8 bg-[#0F1116] px-4 py-3.5 sm:px-5">
          {!creating ? (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#181B22] text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631]"
            >
              <Plus className="h-4 w-4 text-[#E5484D]" />
              Criar nova playlist e salvar
            </button>
          ) : (
            <form onSubmit={handleCreate} className="space-y-2.5">
              <input
                type="text"
                autoFocus
                maxLength={LIMITS.playlistNameMaxLength}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nome da playlist (ex: Treino, Lo-Fi, Estudos)"
                className="h-10 w-full rounded-lg border border-white/12 bg-[#13151A] px-3 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-[#E5484D] sm:text-sm"
              />
              <input
                type="text"
                maxLength={LIMITS.playlistDescMaxLength}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descrição opcional"
                className="h-9 w-full rounded-lg border border-white/10 bg-[#13151A] px-3 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-white/25 sm:text-xs"
              />
              {error && <p className="text-xs text-[#E5484D]">{error}</p>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setError('');
                  }}
                  className="min-h-[38px] rounded-lg px-3 text-xs text-[#969BA8] hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyId === '__create__'}
                  className="min-h-[38px] rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white hover:bg-[#EF5A5F] disabled:opacity-60"
                >
                  Criar e salvar
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
