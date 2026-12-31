import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  ListMusic,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type { Playlist, PlaylistItem } from '../types';
import { extractYouTubeVideoId, formatRelativeDate, LIMITS } from '../lib/validation';
import { compressPlaylistCover } from '../lib/imageUpload';

interface PlaylistsViewProps {
  playlists: Playlist[];
  playlistItemsById: Record<string, PlaylistItem[]>;
  isSignedIn: boolean;
  onEnsureItemsLoaded: (playlistId: string) => void;
  onCreatePlaylist: (name: string, description: string, customCover?: string) => Promise<Playlist | null>;
  onUpdatePlaylist: (
    playlistId: string,
    name: string,
    description: string,
    customCover?: string
  ) => Promise<void>;
  onDeletePlaylist: (playlistId: string) => Promise<void>;
  onAddVideoById: (playlist: Playlist, videoId: string) => Promise<boolean>;
  onRemoveVideo: (playlist: Playlist, videoId: string) => Promise<void>;
  onMoveItem: (playlist: Playlist, index: number, direction: -1 | 1) => Promise<void>;
  onPlayPlaylist: (playlist: Playlist, items: PlaylistItem[], startIndex?: number, shuffle?: boolean) => void;
  onSignIn: () => void;
}

export function PlaylistsView({
  playlists,
  playlistItemsById,
  isSignedIn,
  onEnsureItemsLoaded,
  onCreatePlaylist,
  onUpdatePlaylist,
  onDeletePlaylist,
  onAddVideoById,
  onRemoveVideo,
  onMoveItem,
  onPlayPlaylist,
  onSignIn,
}: PlaylistsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCover, setNewCover] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  // Detail state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCover, setEditCover] = useState<string | undefined>(undefined);
  const [coverError, setCoverError] = useState('');
  const [processingCover, setProcessingCover] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addUrlInput, setAddUrlInput] = useState('');
  const [addUrlError, setAddUrlError] = useState('');
  const [addingVideo, setAddingVideo] = useState(false);

  const selectedPlaylist = selectedId
    ? playlists.find((p) => p.id === selectedId) || null
    : null;
  const selectedItems = selectedPlaylist ? playlistItemsById[selectedPlaylist.id] : undefined;

  useEffect(() => {
    if (selectedId && !playlistItemsById[selectedId]) {
      onEnsureItemsLoaded(selectedId);
    }
  }, [selectedId, playlistItemsById, onEnsureItemsLoaded]);

  const handleCoverFileSelect = async (
    file: File | undefined,
    mode: 'create' | 'edit' | 'quick'
  ) => {
    if (!file) return;
    setCoverError('');
    setFormError('');
    setProcessingCover(true);
    try {
      const compressed = await compressPlaylistCover(file);
      if (mode === 'create') {
        setNewCover(compressed);
      } else if (mode === 'edit') {
        setEditCover(compressed);
      } else if (selectedPlaylist) {
        await onUpdatePlaylist(
          selectedPlaylist.id,
          selectedPlaylist.name,
          selectedPlaylist.description,
          compressed
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível processar a imagem.';
      if (mode === 'create') setFormError(msg);
      else setCoverError(msg);
    } finally {
      setProcessingCover(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) {
      setFormError('Digite um nome para a playlist.');
      return;
    }
    setFormError('');
    setBusy(true);
    try {
      const created = await onCreatePlaylist(clean, newDesc.trim(), newCover);
      setNewName('');
      setNewDesc('');
      setNewCover('');
      setShowCreateForm(false);
      if (created) setSelectedId(created.id);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlaylist) return;
    const clean = editName.trim();
    if (!clean) return;
    setBusy(true);
    try {
      await onUpdatePlaylist(selectedPlaylist.id, clean, editDesc.trim(), editCover);
      setEditing(false);
      setEditCover(undefined);
      setCoverError('');
    } finally {
      setBusy(false);
    }
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlaylist) return;
    const videoId = extractYouTubeVideoId(addUrlInput);
    if (!videoId) {
      setAddUrlError('Cole um link válido do YouTube ou ID de 11 caracteres.');
      return;
    }
    setAddUrlError('');
    setAddingVideo(true);
    try {
      const ok = await onAddVideoById(selectedPlaylist, videoId);
      if (ok) setAddUrlInput('');
    } finally {
      setAddingVideo(false);
    }
  };

  // Detail View
  if (selectedPlaylist) {
    const items = selectedItems || [];
    return (
      <div className="mx-auto w-full max-w-4xl min-w-0">
        <button
          type="button"
          onClick={() => {
            setSelectedId(null);
            setEditing(false);
            setConfirmDelete(false);
            setAddUrlError('');
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-[#969BA8] hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar às playlists
        </button>

        {/* Playlist Header */}
        <div className="mt-3 flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-start">
          <div className="flex flex-col items-start gap-2 sm:w-44 sm:shrink-0">
            <div className="group relative aspect-square w-36 overflow-hidden rounded-xl bg-[#181B22] ring-1 ring-white/10 sm:w-44">
              {(editing && editCover !== undefined
                ? editCover || selectedPlaylist.coverThumbnail
                : selectedPlaylist.customCover || selectedPlaylist.coverThumbnail) ? (
                <img
                  src={
                    editing && editCover !== undefined
                      ? editCover || selectedPlaylist.coverThumbnail
                      : selectedPlaylist.customCover || selectedPlaylist.coverThumbnail
                  }
                  alt={selectedPlaylist.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <ListMusic className="h-9 w-9 text-[#666C7A]" />
                </div>
              )}

              <label
                className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-1 bg-black/55 opacity-0 transition-opacity hover:opacity-100 focus-within:opacity-100"
                title="Escolher foto da playlist"
              >
                <Camera className="h-5 w-5 text-white" />
                <span className="text-[11px] font-medium text-white">
                  {processingCover ? 'Salvando...' : 'Trocar foto'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={processingCover}
                  className="sr-only"
                  onChange={(e) => {
                    handleCoverFileSelect(e.target.files?.[0], editing ? 'edit' : 'quick');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-md bg-[#181B22] px-2.5 text-[11px] font-medium text-[#D1D5DB] transition-colors hover:bg-[#222631] hover:text-white whitespace-nowrap">
                <Camera className="h-3.5 w-3.5 text-[#E5484D]" />
                <span>{processingCover ? 'Processando...' : 'Adicionar foto'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={processingCover}
                  className="sr-only"
                  onChange={(e) => {
                    handleCoverFileSelect(e.target.files?.[0], editing ? 'edit' : 'quick');
                    e.target.value = '';
                  }}
                />
              </label>
              {(editing ? Boolean(editCover) : Boolean(selectedPlaylist.customCover)) && (
                <button
                  type="button"
                  onClick={async () => {
                    if (editing) {
                      setEditCover('');
                    } else {
                      await onUpdatePlaylist(
                        selectedPlaylist.id,
                        selectedPlaylist.name,
                        selectedPlaylist.description,
                        ''
                      );
                    }
                  }}
                  className="text-[11px] text-[#969BA8] hover:text-[#EF5A5F]"
                >
                  Remover
                </button>
              )}
            </div>
            {coverError && <p className="text-[11px] text-[#E5484D]">{coverError}</p>}
          </div>

          <div className="min-w-0 flex-1">
            {!editing ? (
              <>
                <h1 className="font-display text-xl font-semibold leading-snug text-[#F4F5F7] sm:text-2xl">
                  {selectedPlaylist.name}
                </h1>
                {selectedPlaylist.description && (
                  <p className="mt-1 text-sm text-[#969BA8]">{selectedPlaylist.description}</p>
                )}
                <p className="mt-1.5 font-mono text-xs text-[#666C7A] tabular-nums">
                  {items.length} faixa{items.length === 1 ? '' : 's'} · Atualizada{' '}
                  {formatRelativeDate(selectedPlaylist.updatedAtMs).toLowerCase()}
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={items.length === 0}
                    onClick={() => onPlayPlaylist(selectedPlaylist, items, 0, false)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" fill="currentColor" />
                    Tocar tudo
                  </button>
                  <button
                    type="button"
                    disabled={items.length < 2}
                    onClick={() => onPlayPlaylist(selectedPlaylist, items, 0, true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Aleatório
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditName(selectedPlaylist.name);
                      setEditDesc(selectedPlaylist.description);
                      setEditCover(selectedPlaylist.customCover || '');
                      setCoverError('');
                      setEditing(true);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#222631] hover:text-white whitespace-nowrap shrink-0"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Editar
                  </button>

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] hover:bg-[#E5484D]/15 hover:text-[#EF5A5F] whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 rounded-lg border border-[#E5484D]/40 bg-[#181B22] px-2.5 py-1">
                      <span className="text-xs text-[#F4F5F7]">Excluir?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeletePlaylist(selectedPlaylist.id);
                          setSelectedId(null);
                          setConfirmDelete(false);
                        }}
                        className="rounded px-2 py-1 text-xs font-medium text-[#EF5A5F] hover:bg-[#E5484D]/20"
                      >
                        Sim
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded px-2 py-1 text-xs text-[#969BA8] hover:text-white"
                      >
                        Não
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <form onSubmit={handleSaveEdit} className="space-y-2.5">
                <input
                  type="text"
                  maxLength={LIMITS.playlistNameMaxLength}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="h-10 w-full rounded-lg border border-white/15 bg-[#13151A] px-3 text-base text-[#F4F5F7] outline-none focus:border-[#E5484D] sm:text-sm"
                />
                <input
                  type="text"
                  maxLength={LIMITS.playlistDescMaxLength}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder="Descrição opcional"
                  className="h-9 w-full rounded-lg border border-white/10 bg-[#13151A] px-3 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-white/25 sm:text-xs"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[38px] rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white hover:bg-[#EF5A5F] disabled:opacity-60"
                  >
                    Salvar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false);
                      setEditCover(undefined);
                      setCoverError('');
                    }}
                    className="min-h-[38px] rounded-lg px-3 text-xs text-[#969BA8] hover:text-white"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Add Video by YouTube URL */}
        <form onSubmit={handleAddUrl} className="mt-4 flex min-w-0 gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              type="text"
              value={addUrlInput}
              onChange={(e) => setAddUrlInput(e.target.value)}
              placeholder="Cole link ou ID do YouTube para adicionar..."
              className="h-10 w-full min-w-0 rounded-lg border border-white/10 bg-[#13151A] pr-8 pl-3 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-white/25 sm:text-sm"
            />
            {addUrlInput && (
              <button
                type="button"
                onClick={() => setAddUrlInput('')}
                aria-label="Limpar link"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#666C7A] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={addingVideo}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] hover:bg-[#222631] disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="h-4 w-4 text-[#E5484D]" />
            Adicionar
          </button>
        </form>
        {addUrlError && <p className="mt-1.5 text-xs text-[#E5484D]">{addUrlError}</p>}

        {/* Tracks List */}
        {!selectedItems ? (
          <div className="mt-5 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-[#181B22]" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="mt-12 text-center">
            <ListMusic className="mx-auto h-8 w-8 text-[#666C7A]" />
            <p className="mt-3 text-sm font-medium text-[#D1D5DB]">Playlist vazia</p>
            <p className="mt-1 text-xs text-[#666C7A]">
              Cole um link do YouTube acima ou toque em &ldquo;Salvar na playlist&rdquo; em qualquer vídeo.
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-white/8 border-t border-white/8">
            {items.map((item, idx) => (
              <li
                key={item.id}
                className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <button
                  type="button"
                  onClick={() => onPlayPlaylist(selectedPlaylist, items, idx, false)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="w-5 shrink-0 text-center font-mono text-xs text-[#666C7A] tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-md bg-[#181B22] sm:w-28">
                    <img
                      src={item.thumbnail}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                    {item.duration && (
                      <span className="absolute right-1 bottom-1 rounded bg-black/85 px-1 py-0.5 font-mono text-[10px] text-white tabular-nums">
                        {item.duration}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 font-display text-sm font-medium text-[#F4F5F7]">
                      {item.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[#969BA8]">{item.channelName}</p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center justify-end gap-1 pl-8 sm:pl-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveItem(selectedPlaylist, idx, -1)}
                    aria-label="Mover para cima"
                    className="rounded-md p-2 text-[#666C7A] hover:bg-white/8 hover:text-white disabled:opacity-25"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => onMoveItem(selectedPlaylist, idx, 1)}
                    aria-label="Mover para baixo"
                    className="rounded-md p-2 text-[#666C7A] hover:bg-white/8 hover:text-white disabled:opacity-25"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveVideo(selectedPlaylist, item.videoId)}
                    aria-label={`Remover ${item.title}`}
                    className="rounded-md p-2 text-[#666C7A] hover:bg-white/8 hover:text-[#E5484D]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // Grid View of All Playlists
  return (
    <div className="mx-auto w-full max-w-5xl min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-[#F4F5F7] sm:text-2xl">
            Minhas playlists
          </h1>
          <p className="mt-1 text-xs text-[#969BA8] sm:text-sm">
            Organize vídeos e músicas em listas personalizadas e toque em sequência sem patrocínios.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreateForm((v) => !v);
            setFormError('');
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nova playlist
        </button>
      </div>

      {!isSignedIn && (
        <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-lg border border-white/10 bg-[#13151A] px-4 py-3 sm:flex-row sm:items-center">
          <p className="text-xs text-[#969BA8]">
            Suas playlists estão salvas neste navegador. Entre com Google para sincronizar na nuvem.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="rounded-lg bg-[#E5484D] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#EF5A5F] whitespace-nowrap shrink-0"
          >
            Entrar com Google
          </button>
        </div>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="mt-4 space-y-4 rounded-xl border border-white/10 bg-[#13151A] p-4"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-start sm:gap-2">
              <div className="relative h-20 w-20 overflow-hidden rounded-xl bg-[#0C0D10] ring-1 ring-white/10">
                {newCover ? (
                  <img
                    src={newCover}
                    alt="Prévia da capa"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#666C7A]">
                    <Camera className="h-6 w-6" />
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-md bg-[#181B22] px-2.5 text-xs font-medium text-[#D1D5DB] hover:bg-[#222631] hover:text-white whitespace-nowrap">
                  <Camera className="h-3.5 w-3.5 text-[#E5484D]" />
                  <span>{processingCover ? 'Salvando...' : newCover ? 'Trocar foto' : 'Escolher foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={processingCover}
                    className="sr-only"
                    onChange={(e) => {
                      handleCoverFileSelect(e.target.files?.[0], 'create');
                      e.target.value = '';
                    }}
                  />
                </label>
                {newCover && (
                  <button
                    type="button"
                    onClick={() => setNewCover('')}
                    className="text-left text-[11px] text-[#969BA8] hover:text-[#EF5A5F]"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>

            <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs text-[#969BA8]">
                Nome da playlist
                <input
                  type="text"
                  autoFocus
                  maxLength={LIMITS.playlistNameMaxLength}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ex: Treino, Lo-Fi para estudar..."
                  className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#0C0D10] px-3 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-[#E5484D] sm:text-sm"
                />
              </label>
              <label className="block text-xs text-[#969BA8]">
                Descrição (opcional)
                <input
                  type="text"
                  maxLength={LIMITS.playlistDescMaxLength}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Sobre o que é esta lista..."
                  className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#0C0D10] px-3 text-base text-[#F4F5F7] placeholder:text-[#666C7A] outline-none focus:border-white/25 sm:text-sm"
                />
              </label>
            </div>
          </div>
          {formError && <p className="text-xs text-[#E5484D]">{formError}</p>}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setNewCover('');
                setFormError('');
              }}
              className="min-h-[38px] rounded-lg px-3 text-xs text-[#969BA8] hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || processingCover}
              className="min-h-[38px] rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white hover:bg-[#EF5A5F] disabled:opacity-60"
            >
              Criar playlist
            </button>
          </div>
        </form>
      )}

      {playlists.length === 0 ? (
        <div className="mt-14 text-center">
          <ListMusic className="mx-auto h-9 w-9 text-[#666C7A]" />
          <p className="mt-3 text-sm font-medium text-[#D1D5DB]">Nenhuma playlist criada ainda</p>
          <p className="mt-1 text-xs text-[#666C7A]">
            Toque em &ldquo;Nova playlist&rdquo; acima ou salve qualquer vídeo direto pelo player.
          </p>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              onClick={() => setSelectedId(playlist.id)}
              className="group overflow-hidden rounded-xl border border-white/8 bg-[#13151A] text-left transition-colors hover:border-white/18 hover:bg-[#161921]"
            >
              <div className="relative aspect-square w-full overflow-hidden bg-[#181B22]">
                {playlist.customCover || playlist.coverThumbnail ? (
                  <img
                    src={playlist.customCover || playlist.coverThumbnail}
                    alt={playlist.name}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <ListMusic className="h-8 w-8 text-[#666C7A]" />
                  </div>
                )}
                <span className="absolute right-2 bottom-2 rounded bg-black/80 px-2 py-0.5 font-mono text-[11px] font-medium text-white tabular-nums">
                  {playlist.itemCount} faixa{playlist.itemCount === 1 ? '' : 's'}
                </span>
              </div>
              <div className="p-3.5">
                <h2 className="truncate font-display text-sm font-semibold text-[#F4F5F7]">
                  {playlist.name}
                </h2>
                {playlist.description && (
                  <p className="mt-0.5 line-clamp-2 text-xs text-[#969BA8]">
                    {playlist.description}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
