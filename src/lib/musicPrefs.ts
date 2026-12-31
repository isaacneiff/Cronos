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
  onboardingDone: false,
  updatedAtMs: 0,
};

export function sanitizeMusicPreferences(input?: {
  genres?: unknown;
  artists?: unknown;
  onboardingDone?: unknown;
  updatedAtMs?: unknown;
}): MusicPreferences {
  const validIds = new Set(MUSIC_GENRE_OPTIONS.map((g) => g.id));
  const genres = Array.isArray(input?.genres)
    ? Array.from(
        new Set(input.genres.filter((id): id is string => typeof id === 'string' && validIds.has(id)))
      ).slice(0, 12)
    : [];
  const artists = Array.isArray(input?.artists)
    ? Array.from(
        new Set(
          input.artists
            .filter((a): a is string => typeof a === 'string')
            .map((a) => a.trim().slice(0, 50))
            .filter(Boolean)
        )
      ).slice(0, 16)
    : [];
  const hasAny = genres.length > 0 || artists.length > 0;
  return {
    genres,
    artists,
    onboardingDone: input?.onboardingDone === true || hasAny,
    updatedAtMs: typeof input?.updatedAtMs === 'number' ? input.updatedAtMs : 0,
  };
}

export function loadMusicPreferences(): MusicPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MUSIC_PREFERENCES;
    return sanitizeMusicPreferences(JSON.parse(raw) as Partial<MusicPreferences>);
  } catch {
    return DEFAULT_MUSIC_PREFERENCES;
  }
}

export function saveMusicPreferences(prefs: MusicPreferences): MusicPreferences {
  const next = sanitizeMusicPreferences({
    genres: prefs.genres,
    artists: prefs.artists,
    onboardingDone: true,
    updatedAtMs: Date.now(),
  });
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
