import type {
  MusicPreferences,
  SearchHistoryItem,
  WatchHistoryItem,
} from '../types';
import { extractYouTubeVideoId } from './validation';

const STORAGE_KEY = 'corto_music_prefs_v1';

export interface GenreOption {
  id: string;
  label: string;
  searchQuery: string;
  keywords: string[];
  tone: string;
}

export const MUSIC_GENRE_OPTIONS: GenreOption[] = [
  {
    id: 'mpb',
    label: 'MPB',
    searchQuery: 'MPB músicas brasileiras',
    keywords: ['mpb', 'caetano', 'djavan', 'gilberto gil', 'chico buarque', 'elis regina', 'marisa monte'],
    tone: 'from-amber-500/20 to-orange-500/5',
  },
  {
    id: 'sertanejo',
    label: 'Sertanejo',
    searchQuery: 'sertanejo mais tocadas música',
    keywords: ['sertanejo', 'modão', 'gusttavo', 'henrique e juliano', 'marília', 'jorge e mateus', 'ana castela'],
    tone: 'from-yellow-500/20 to-amber-500/5',
  },
  {
    id: 'pop',
    label: 'Pop',
    searchQuery: 'pop hits música',
    keywords: ['pop', 'taylor swift', 'dua lipa', 'the weeknd', 'billie eilish', 'anitta', 'bruno mars'],
    tone: 'from-rose-500/20 to-pink-500/5',
  },
  {
    id: 'rock',
    label: 'Rock',
    searchQuery: 'rock clássicos e atuais música',
    keywords: ['rock', 'legião urbana', 'charlie brown', 'queen', 'nirvana', 'linkin park', 'metallica', 'pink floyd'],
    tone: 'from-red-500/20 to-rose-500/5',
  },
  {
    id: 'rap-trap',
    label: 'Rap & Trap',
    searchQuery: 'rap trap nacional música',
    keywords: ['rap', 'trap', 'racionais', 'matuê', 'djonga', 'bk', 'emicida', 'kendrick', 'drake', 'hip hop'],
    tone: 'from-zinc-400/20 to-zinc-600/5',
  },
  {
    id: 'pagode-samba',
    label: 'Pagode & Samba',
    searchQuery: 'pagode samba músicas',
    keywords: ['pagode', 'samba', 'exaltasamba', 'ferrugem', 'meninos', 'thiaguinho', 'zeca pagodinho', 'péricles'],
    tone: 'from-emerald-500/20 to-teal-500/5',
  },
  {
    id: 'funk',
    label: 'Funk',
    searchQuery: 'funk brasileiro música',
    keywords: ['funk', 'mc ', 'baile', 'kondzilla', 'gr6', 'ludmilla'],
    tone: 'from-fuchsia-500/20 to-pink-500/5',
  },
  {
    id: 'eletronica',
    label: 'Eletrônica',
    searchQuery: 'música eletrônica mix',
    keywords: ['eletrônica', 'eletronica', 'edm', 'house', 'techno', 'alok', 'vintage culture', 'dj set'],
    tone: 'from-sky-500/20 to-cyan-500/5',
  },
  {
    id: 'lofi',
    label: 'Lo-fi & Chill',
    searchQuery: 'lofi chill beats music',
    keywords: ['lofi', 'lo-fi', 'chill', 'beats', 'study music', 'relax'],
    tone: 'from-indigo-500/20 to-slate-500/5',
  },
  {
    id: 'indie',
    label: 'Indie',
    searchQuery: 'indie rock pop music',
    keywords: ['indie', 'arctic monkeys', 'tame impala', 'strokes', 'alternativo'],
    tone: 'from-teal-500/20 to-emerald-500/5',
  },
  {
    id: 'forro',
    label: 'Forró',
    searchQuery: 'forró músicas mais tocadas',
    keywords: ['forró', 'forro', 'piseiro', 'joão gomes', 'xand avião', 'wesley safadão', 'falamansa'],
    tone: 'from-orange-500/20 to-amber-500/5',
  },
  {
    id: 'gospel',
    label: 'Gospel',
    searchQuery: 'louvor gospel músicas',
    keywords: ['gospel', 'louvor', 'adoração', 'aline barros', 'gabriela rocha', 'fernandinho'],
    tone: 'from-cyan-500/20 to-blue-500/5',
  },
  {
    id: 'jazz-bossa',
    label: 'Jazz & Bossa',
    searchQuery: 'bossa nova jazz música',
    keywords: ['jazz', 'bossa', 'tom jobim', 'joão gilberto', 'miles davis', 'blues'],
    tone: 'from-amber-400/20 to-stone-500/5',
  },
  {
    id: 'classica',
    label: 'Clássica',
    searchQuery: 'música clássica instrumental',
    keywords: ['clássica', 'classica', 'instrumental', 'piano', 'orquestra', 'mozart', 'beethoven', 'chopin'],
    tone: 'from-stone-400/20 to-neutral-500/5',
  },
];

export const DEFAULT_MUSIC_PREFERENCES: MusicPreferences = {
  genres: [],
  artists: [],
  onboardingDone: false,
  updatedAtMs: 0,
};

export type HomeFilterKind =
  | 'mix'
  | 'played'
  | 'yt-related'
  | 'genre'
  | 'artist'
  | 'yt-artist'
  | 'yt-search';

export interface HomeTasteChip {
  type: HomeFilterKind;
  value: string;
  label: string;
  key: string;
  hint?: string;
}

export interface HistoryArtistSuggestion {
  name: string;
  plays: number;
  favorite: boolean;
  sampleTitle: string;
}

export interface YouTubeConsumptionInsights {
  topArtists: HistoryArtistSuggestion[];
  topSearchTopics: string[];
  mostListenedTracks: WatchHistoryItem[];
  suggestedGenreIds: string[];
}

export function cleanArtistOrChannelName(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s+(Oficial|Official)$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);
}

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

export function deriveYouTubeInsights(
  watchHistory: WatchHistoryItem[],
  searchHistory: SearchHistoryItem[]
): YouTubeConsumptionInsights {
  const scoreTrack = (item: WatchHistoryItem): number => {
    const favBoost = item.favorite ? 12 : 0;
    const musicBoost = item.folder === 'Música' ? 5 : 0;
    const playsBoost = Math.min(item.watchCount || 1, 10) * 2.5;
    const ageHours = Math.max(0, (Date.now() - item.watchedAtMs) / (1000 * 60 * 60));
    const recencyBoost = Math.max(0, 6 - ageHours / 24);
    return favBoost + musicBoost + playsBoost + recencyBoost;
  };

  const mostListenedTracks = [...watchHistory].sort((a, b) => scoreTrack(b) - scoreTrack(a));

  const artistMap = new Map<
    string,
    { name: string; score: number; plays: number; favorite: boolean; sampleTitle: string }
  >();

  for (const item of watchHistory) {
    const cleaned = cleanArtistOrChannelName(item.channelName || '');
    if (!cleaned || /^canal do youtube$/i.test(cleaned) || /^youtube$/i.test(cleaned)) continue;
    const key = cleaned.toLowerCase();
    const prev = artistMap.get(key);
    const weight = scoreTrack(item);
    if (prev) {
      prev.score += weight;
      prev.plays += item.watchCount || 1;
      prev.favorite = prev.favorite || Boolean(item.favorite);
    } else {
      artistMap.set(key, {
        name: cleaned,
        score: weight,
        plays: item.watchCount || 1,
        favorite: Boolean(item.favorite),
        sampleTitle: item.title,
      });
    }
  }

  const topArtists = Array.from(artistMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(({ name, plays, favorite, sampleTitle }) => ({
      name,
      plays,
      favorite,
      sampleTitle,
    }));

  const sortedSearches = [...searchHistory].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.searchedAtMs - a.searchedAtMs;
  });

  const seenTopics = new Set<string>();
  const topSearchTopics: string[] = [];
  for (const entry of sortedSearches) {
    const clean = entry.query.trim();
    if (!clean || clean.length < 2) continue;
    if (/^https?:\/\//i.test(clean) || extractYouTubeVideoId(clean)) continue;
    const key = clean.toLowerCase();
    if (seenTopics.has(key)) continue;
    seenTopics.add(key);
    topSearchTopics.push(clean.slice(0, 50));
    if (topSearchTopics.length >= 8) break;
  }

  const corpus = [
    ...watchHistory.slice(0, 40).map((w) => `${w.title} ${w.channelName}`.toLowerCase()),
    ...topSearchTopics.map((t) => t.toLowerCase()),
  ].join(' | ');

  const suggestedGenreIds = MUSIC_GENRE_OPTIONS.filter((g) =>
    g.keywords.some((kw) => corpus.includes(kw))
  )
    .map((g) => g.id)
    .slice(0, 6);

  return {
    topArtists,
    topSearchTopics,
    mostListenedTracks,
    suggestedGenreIds,
  };
}

export function buildHomeTasteChips(
  musicPrefs: MusicPreferences,
  watchHistory: WatchHistoryItem[],
  searchHistory: SearchHistoryItem[]
): HomeTasteChip[] {
  const insights = deriveYouTubeInsights(watchHistory, searchHistory);
  const configured = hasMusicPreferences(musicPrefs);
  const hasHistory = watchHistory.length > 0 || searchHistory.length > 0;
  if (!configured && !hasHistory) return [];

  const chips: HomeTasteChip[] = [];

  chips.push({
    type: 'mix',
    value: 'mix',
    label: 'Tudo para você',
    key: 'auto:mix',
    hint:
      configured && hasHistory
        ? 'Mistura seus gostos salvos, artistas ouvidos e o que você consome no YouTube.'
        : configured
          ? 'Seleção montada a partir dos seus estilos e artistas favoritos.'
          : 'Baseado nos canais, músicas e temas que você consome no YouTube.',
  });

  if (watchHistory.length > 0) {
    chips.push({
      type: 'played',
      value: 'played',
      label: 'Já escutadas',
      key: 'history:played',
      hint: 'Suas faixas favoritas e mais repetidas, com descobertas no mesmo estilo.',
    });
  }

  if (insights.topArtists.length > 0 || insights.topSearchTopics.length > 0) {
    chips.push({
      type: 'yt-related',
      value: 'yt-related',
      label: 'Relacionados ao seu YT',
      key: 'auto:yt-related',
      hint: 'Conteúdos ligados aos canais, buscas e músicas que você mais consome aqui.',
    });
  }

  for (const id of musicPrefs.genres) {
    const meta = getGenreOption(id);
    if (meta) {
      chips.push({
        type: 'genre',
        value: id,
        label: meta.label,
        key: `genre:${id}`,
        hint: `Estilo favorito: ${meta.label}`,
      });
    }
  }

  const savedArtistKeys = new Set(musicPrefs.artists.map((a) => a.toLowerCase()));
  for (const artist of musicPrefs.artists) {
    chips.push({
      type: 'artist',
      value: artist,
      label: artist,
      key: `artist:${artist.toLowerCase()}`,
      hint: `Artista favorito: ${artist}`,
    });
  }

  // Surface top YouTube artists/channels already consumed by the user (without duplicating saved ones)
  let addedYtArtists = 0;
  for (const histArtist of insights.topArtists) {
    if (savedArtistKeys.has(histArtist.name.toLowerCase())) continue;
    chips.push({
      type: 'yt-artist',
      value: histArtist.name,
      label: histArtist.name,
      key: `yt-artist:${histArtist.name.toLowerCase()}`,
      hint: `Do que você já ouve (${histArtist.plays}x)`,
    });
    addedYtArtists++;
    if (addedYtArtists >= 4) break;
  }

  // Surface top non-URL YouTube searches from user's history
  const usedLabels = new Set(chips.map((c) => c.label.toLowerCase()));
  let addedSearches = 0;
  for (const topic of insights.topSearchTopics) {
    if (usedLabels.has(topic.toLowerCase())) continue;
    chips.push({
      type: 'yt-search',
      value: topic,
      label: topic,
      key: `yt-search:${topic.toLowerCase()}`,
      hint: `Do seu histórico de buscas no YouTube`,
    });
    usedLabels.add(topic.toLowerCase());
    addedSearches++;
    if (addedSearches >= 3) break;
  }

  return chips;
}

export function buildQueriesForTasteChip(
  chip: Pick<HomeTasteChip, 'type' | 'value'>,
  musicPrefs: MusicPreferences,
  watchHistory: WatchHistoryItem[],
  searchHistory: SearchHistoryItem[]
): string[] {
  const insights = deriveYouTubeInsights(watchHistory, searchHistory);

  if (chip.type === 'artist') {
    return [`${chip.value} música`, `${chip.value} melhores músicas`];
  }

  if (chip.type === 'yt-artist') {
    const clean = cleanArtistOrChannelName(chip.value);
    return [`${clean} músicas e vídeos`, `${clean} parecidas mix`];
  }

  if (chip.type === 'yt-search') {
    return [chip.value];
  }

  if (chip.type === 'genre') {
    const base = getGenreOption(chip.value)?.searchQuery || `${chip.value} música`;
    const firstHistoryArtist = insights.topArtists[0]?.name;
    return firstHistoryArtist ? [base] : [base];
  }

  if (chip.type === 'played') {
    const queries: string[] = [];
    const topTrack = insights.mostListenedTracks[0];
    if (topTrack) {
      const cleanChannel = cleanArtistOrChannelName(topTrack.channelName);
      const shortTitle = topTrack.title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim().slice(0, 45);
      if (cleanChannel && !/^canal do youtube$/i.test(cleanChannel)) {
        queries.push(`${cleanChannel} músicas parecidas mix`);
      } else if (shortTitle) {
        queries.push(`${shortTitle} mix músicas parecidas`);
      }
    }
    if (insights.topArtists[1]) {
      queries.push(`${insights.topArtists[1].name} músicas`);
    } else if (musicPrefs.artists[0]) {
      queries.push(`${musicPrefs.artists[0]} música`);
    } else if (musicPrefs.genres[0]) {
      queries.push(getGenreOption(musicPrefs.genres[0])?.searchQuery || `${musicPrefs.genres[0]} música`);
    }
    return queries.slice(0, 2);
  }

  if (chip.type === 'yt-related') {
    const queries: string[] = [];
    if (insights.topArtists[0]) {
      queries.push(`${insights.topArtists[0].name} músicas e vídeos relacionados`);
    }
    if (insights.topSearchTopics[0]) {
      queries.push(insights.topSearchTopics[0]);
    } else if (insights.topArtists[1]) {
      queries.push(`${insights.topArtists[1].name} mix`);
    } else if (insights.mostListenedTracks[0]) {
      const shortTitle = insights.mostListenedTracks[0].title
        .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
        .trim()
        .slice(0, 45);
      if (shortTitle) queries.push(`${shortTitle} relacionados`);
    }
    return Array.from(new Set(queries.filter(Boolean))).slice(0, 2);
  }

  // 'mix': blend user's saved preferences + consumed YouTube artists & searches + fresh diversity discoveries
  const queries: string[] = [];
  if (musicPrefs.artists.length > 0) {
    queries.push(`${musicPrefs.artists[0]} música`);
  } else if (musicPrefs.genres.length > 0) {
    const g = getGenreOption(musicPrefs.genres[0]);
    queries.push(g?.searchQuery || `${musicPrefs.genres[0]} música`);
  }

  if (insights.topArtists.length > 0) {
    const candidate = insights.topArtists.find(
      (a) => !musicPrefs.artists.some((s) => s.toLowerCase() === a.name.toLowerCase())
    ) || insights.topArtists[0];
    if (candidate) {
      queries.push(`${candidate.name} músicas`);
    }
  } else if (insights.topSearchTopics.length > 0) {
    queries.push(insights.topSearchTopics[0]);
  } else if (musicPrefs.genres.length > 1) {
    const g2 = getGenreOption(musicPrefs.genres[1]);
    if (g2) queries.push(g2.searchQuery);
  } else if (musicPrefs.artists.length > 1) {
    queries.push(`${musicPrefs.artists[1]} música`);
  }

  // Inject fresh diversity discovery queries to prevent repetition
  const discoveryPool = [
    'novas descobertas musicais 2026',
    'lofi chill relax beat',
    'indie rock session live',
    'mpb acustico hits',
    'synthwave retrowave mix',
    'acoustic session live',
    'top global hits radio',
  ];
  const randomDiscovery = discoveryPool[Math.floor(Math.random() * discoveryPool.length)];
  queries.push(randomDiscovery);

  return Array.from(new Set(queries.filter(Boolean))).slice(0, 3);
}

export function buildQueryFromPreferenceChip(chip: { type: 'genre' | 'artist'; value: string }): string {
  if (chip.type === 'artist') {
    return `${chip.value} música`;
  }
  return getGenreOption(chip.value)?.searchQuery || `${chip.value} música`;
}
