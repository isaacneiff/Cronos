import type { MusicPreferences } from '../types';

const STORAGE_KEY = 'corto_music_prefs_v1';

export interface GenreOption {
  id: string;
  label: string;
  searchQuery: string;
  tone: string;
}

export const MUSIC_GENRE_OPTIONS: GenreOption[] = [
  { id: 'mpb', label: 'MPB', searchQuery: 'MPB músicas brasileiras', tone: 'from-amber-500/20 to-orange-500/5' },
  { id: 'sertanejo', label: 'Sertanejo', searchQuery: 'sertanejo mais tocadas música', tone: 'from-yellow-500/20 to-amber-500/5' },
  { id: 'pop', label: 'Pop', searchQuery: 'pop hits música', tone: 'from-rose-500/20 to-pink-500/5' },
  { id: 'rock', label: 'Rock', searchQuery: 'rock clássicos e atuais música', tone: 'from-red-500/20 to-rose-500/5' },
  { id: 'rap-trap', label: 'Rap & Trap', searchQuery: 'rap trap nacional música', tone: 'from-zinc-400/20 to-zinc-600/5' },
  { id: 'pagode-samba', label: 'Pagode & Samba', searchQuery: 'pagode samba músicas', tone: 'from-emerald-500/20 to-teal-500/5' },
  { id: 'funk', label: 'Funk', searchQuery: 'funk brasileiro música', tone: 'from-fuchsia-500/20 to-pink-500/5' },
  { id: 'eletronica', label: 'Eletrônica', searchQuery: 'música eletrônica mix', tone: 'from-sky-500/20 to-cyan-500/5' },
  { id: 'lofi', label: 'Lo-fi & Chill', searchQuery: 'lofi chill beats music', tone: 'from-indigo-500/20 to-slate-500/5' },
  { id: 'indie', label: 'Indie', searchQuery: 'indie rock pop music', tone: 'from-teal-500/20 to-emerald-500/5' },
  { id: 'forro', label: 'Forró', searchQuery: 'forró músicas mais tocadas', tone: 'from-orange-500/20 to-amber-500/5' },
  { id: 'gospel', label: 'Gospel', searchQuery: 'louvor gospel músicas', tone: 'from-cyan-500/20 to-blue-500/5' },
  { id: 'jazz-bossa', label: 'Jazz & Bossa', searchQuery: 'bossa nova jazz música', tone: 'from-amber-400/20 to-stone-500/5' },
  { id: 'classica', label: 'Clássica', searchQuery: 'música clássica instrumental', tone: 'from-stone-400/20 to-neutral-500/5' },
];

export const DEFAULT_MUSIC_PREFERENCES: MusicPreferences = {
  genres: [],
  artists: [],
  updatedAtMs: 0,
};

export function loadMusicPreferences(): MusicPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MUSIC_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<MusicPreferences>;
    const validIds = new Set(MUSIC_GENRE_OPTIONS.map((g) => g.id));
    const genres = Array.isArray(parsed.genres)
      ? Array.from(
          new Set(parsed.genres.filter((id): id is string => typeof id === 'string' && validIds.has(id)))
        ).slice(0, 10)
      : [];
    const artists = Array.isArray(parsed.artists)
      ? Array.from(
          new Set(
            parsed.artists
              .filter((a): a is string => typeof a === 'string')
              .map((a) => a.trim().slice(0, 50))
              .filter(Boolean)
          )
        ).slice(0, 12)
      : [];
    return {
      genres,
      artists,
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
    };
  } catch {
    return DEFAULT_MUSIC_PREFERENCES;
  }
}

export function saveMusicPreferences(prefs: MusicPreferences): MusicPreferences {
  const next: MusicPreferences = {
    genres: Array.from(new Set(prefs.genres)).slice(0, 10),
    artists: Array.from(
      new Set(prefs.artists.map((a) => a.trim().slice(0, 50)).filter(Boolean))
    ).slice(0, 12),
    updatedAtMs: Date.now(),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures
  }
  return next;
}

export function getGenreOption(id: string): GenreOption | undefined {
  return MUSIC_GENRE_OPTIONS.find((g) => g.id === id);
}

export function hasMusicPreferences(prefs: MusicPreferences): boolean {
  return prefs.genres.length > 0 || prefs.artists.length > 0;
}

export function buildQueryFromPreferenceChip(chip: { type: 'genre' | 'artist'; value: string }): string {
  if (chip.type === 'artist') {
    return `${chip.value} música`;
  }
  return getGenreOption(chip.value)?.searchQuery || `${chip.value} música`;
}
