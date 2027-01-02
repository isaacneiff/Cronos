import type {
  MusicPreferences,
  PlaylistItem,
  SearchHistoryItem,
  VideoItem,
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

export interface TasteRecommendationPlan {
  relatedSeedIds: string[];
  queries: string[];
}

function isGenericChannelName(name: string): boolean {
  const cleaned = cleanArtistOrChannelName(name || '');
  return !cleaned || /^canal do youtube$/i.test(cleaned) || /^youtube$/i.test(cleaned);
}

function pickRotated<T>(items: T[], offset: number, count: number): T[] {
  if (items.length === 0 || count <= 0) return [];
  const start = ((offset % items.length) + items.length) % items.length;
  const out: T[] = [];
  const limit = Math.min(count, items.length);
  for (let i = 0; i < limit; i++) {
    out.push(items[(start + i) % items.length]);
  }
  return out;
}

function pickDiverseSeedVideos(
  candidates: Array<{ videoId: string; channelName: string; title: string }>,
  offset: number,
  maxSeeds: number
): string[] {
  if (candidates.length === 0 || maxSeeds <= 0) return [];

  // Deduplicate by videoId while preserving preference-ranked order
  const uniqueTracks: Array<{ videoId: string; channelKey: string }> = [];
  const seenIds = new Set<string>();
  for (const c of candidates) {
    if (!c.videoId || seenIds.has(c.videoId)) continue;
    seenIds.add(c.videoId);
    const cleaned = cleanArtistOrChannelName(c.channelName || '').toLowerCase();
    uniqueTracks.push({
      videoId: c.videoId,
      channelKey: cleaned && !isGenericChannelName(cleaned) ? cleaned : c.videoId,
    });
  }
  if (uniqueTracks.length === 0) return [];

  // Group into round-robin order across distinct artists so seeds cover variety from user's own taste
  const byArtist = new Map<string, string[]>();
  for (const t of uniqueTracks) {
    const arr = byArtist.get(t.channelKey);
    if (arr) arr.push(t.videoId);
    else byArtist.set(t.channelKey, [t.videoId]);
  }
  const artistBuckets = Array.from(byArtist.values());
  const interleaved: Array<{ videoId: string; bucketIdx: number }> = [];
  const maxDepth = artistBuckets.reduce((m, b) => Math.max(m, b.length), 0);
  for (let depth = 0; depth < maxDepth; depth++) {
    for (let bIdx = 0; bIdx < artistBuckets.length; bIdx++) {
      const id = artistBuckets[bIdx][depth];
      if (id) interleaved.push({ videoId: id, bucketIdx: bIdx });
    }
  }

  const start = ((offset % interleaved.length) + interleaved.length) % interleaved.length;
  const seeds: string[] = [];
  const usedBuckets = new Set<number>();

  // Pass 1: pick seeds from distinct artists the user listens to
  for (let i = 0; i < interleaved.length && seeds.length < maxSeeds; i++) {
    const entry = interleaved[(start + i) % interleaved.length];
    if (usedBuckets.has(entry.bucketIdx)) continue;
    usedBuckets.add(entry.bucketIdx);
    seeds.push(entry.videoId);
  }
  // Pass 2: fill remaining slots if user only has 1 artist so far
  for (let i = 0; i < interleaved.length && seeds.length < maxSeeds; i++) {
    const entry = interleaved[(start + i) % interleaved.length];
    if (seeds.includes(entry.videoId)) continue;
    seeds.push(entry.videoId);
  }
  return seeds;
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
  searchHistory: SearchHistoryItem[],
  playlistItems: PlaylistItem[] = []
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
    if (isGenericChannelName(cleaned)) continue;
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

  // Incorporate artists from user's saved playlists as a strong explicit taste signal
  for (const pItem of playlistItems) {
    const cleaned = cleanArtistOrChannelName(pItem.channelName || '');
    if (isGenericChannelName(cleaned)) continue;
    const key = cleaned.toLowerCase();
    const prev = artistMap.get(key);
    const playlistWeight = 6;
    if (prev) {
      prev.score += playlistWeight;
      prev.favorite = true;
    } else {
      artistMap.set(key, {
        name: cleaned,
        score: playlistWeight,
        plays: 1,
        favorite: false,
        sampleTitle: pItem.title,
      });
    }
  }

  const topArtists = Array.from(artistMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 14)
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
    if (topSearchTopics.length >= 10) break;
  }

  const corpus = [
    ...watchHistory.slice(0, 40).map((w) => `${w.title} ${w.channelName}`.toLowerCase()),
    ...playlistItems.slice(0, 40).map((p) => `${p.title} ${p.channelName}`.toLowerCase()),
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
  searchHistory: SearchHistoryItem[],
  playlistItems: PlaylistItem[] = []
): HomeTasteChip[] {
  const insights = deriveYouTubeInsights(watchHistory, searchHistory, playlistItems);
  const configured = hasMusicPreferences(musicPrefs);
  const hasHistory =
    watchHistory.length > 0 || searchHistory.length > 0 || playlistItems.length > 0;
  if (!configured && !hasHistory) return [];

  const chips: HomeTasteChip[] = [];

  chips.push({
    type: 'mix',
    value: 'mix',
    label: 'Tudo para você',
    key: 'auto:mix',
    hint:
      configured && hasHistory
        ? 'Feito com base nas músicas, playlists, artistas e estilos que você realmente ouve.'
        : configured
          ? 'Seleção montada exclusivamente a partir dos seus estilos e artistas favoritos.'
          : 'Músicas relacionadas diretamente ao que você já escutou e pesquisou aqui.',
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

export function isCleanRecommendationTrack(video: VideoItem): boolean {
  // Block compilation playlists / 1-hour+ mixes / Shorts from appearing in music FY
  if (video.durationSeconds > 10 * 60) return false;
  if (video.durationSeconds > 0 && video.durationSeconds < 55) return false;
  if (video.duration && /^\d{1,2}:\d{2}:\d{2}$/.test(video.duration.trim())) return false;
  const titleLower = (video.title || '').toLowerCase();
  const channelLower = (video.channelName || '').toLowerCase();
  if (
    /\b(mix\s*musica|musica\s*mix|chill\s+lofi|lofi\s+mix|lo-fi\s+mix|chillhop|lofi\s+rain|lofi\s+beats|non[\s-]?stop|megamix|pot[\s-]?pourri|playlist|compilation|colet[aâ]nea|compilado|viejitas|relaxation|relaxing|study\s*music|sleep\s*music|background\s*music|full\s*album|[aá]lbum\s*completo|setlist|dj\s*set|\d+\s*h(?:r|rs|ora|oras|our|ours)?\b|24\/7|podcast|entrevista|interview|react(?:ion|ing)?|rea[cç][aã]o|review|cr[ií]tica|making\s*of|behind\s*the\s*scenes|bastidores|teaser|trailer|shorts?|#shorts?|show\s*completo|top\s*\d+|as\s*\d+\s*melhores|grandes\s*[eé]xitos|best\s*of\s*\d{4})\b/i.test(
      titleLower
    )
  ) {
    return false;
  }
  if (
    /\b(quiet\s*relaxation|relaxation|relaxing\s*music|music\s*mix|hits\s*mix|best\s*songs|nonstop|compilation|viejitas|study\s*beats|sleep\s*music|japanese\s*town)\b/i.test(
      channelLower
    )
  ) {
    return false;
  }
  return true;
}

export function buildTasteRecommendationPlan(
  chip: Pick<HomeTasteChip, 'type' | 'value'>,
  musicPrefs: MusicPreferences,
  watchHistory: WatchHistoryItem[],
  searchHistory: SearchHistoryItem[],
  playlistItems: PlaylistItem[] = [],
  rotationOffset = 0
): TasteRecommendationPlan {
  const insights = deriveYouTubeInsights(watchHistory, searchHistory, playlistItems);
  const allSeedTracks: Array<{ videoId: string; channelName: string; title: string }> = [
    ...insights.mostListenedTracks,
    ...playlistItems,
  ];
  const uniqueArtistList = Array.from(
    new Map(
      [
        ...insights.topArtists.map((a) => a.name),
        ...musicPrefs.artists,
      ]
        .filter((name) => name && !isGenericChannelName(name))
        .map((name) => [cleanArtistOrChannelName(name).toLowerCase(), cleanArtistOrChannelName(name)])
    ).values()
  );

  // NOTE: Never append words like "parecidas" or "mix" to queries — YouTube matches 1-hour spam compilations!
  if (chip.type === 'artist' || chip.type === 'yt-artist') {
    const clean = cleanArtistOrChannelName(chip.value);
    const needle = clean.toLowerCase();
    const matchingSeeds = allSeedTracks.filter(
      (t) =>
        cleanArtistOrChannelName(t.channelName).toLowerCase().includes(needle) ||
        t.title.toLowerCase().includes(needle)
    );
    const relatedSeedIds = pickDiverseSeedVideos(matchingSeeds, rotationOffset, 1);
    const variants = [
      [clean, `${clean} official audio`],
      [clean, `${clean} feat`],
      [`${clean} ao vivo`, `${clean} clipe oficial`],
    ];
    const picked = variants[((rotationOffset % variants.length) + variants.length) % variants.length];
    return {
      relatedSeedIds,
      queries: picked,
    };
  }

  if (chip.type === 'yt-search') {
    const topic = chip.value.trim();
    if (!topic) return { relatedSeedIds: [], queries: [] };
    return {
      relatedSeedIds: [],
      queries: [topic],
    };
  }

  if (chip.type === 'genre') {
    const meta = getGenreOption(chip.value);
    const base = meta?.searchQuery || `${chip.value}`;
    const matchingSeeds = meta
      ? allSeedTracks.filter((t) => {
          const hay = `${t.title} ${t.channelName}`.toLowerCase();
          return meta.keywords.some((kw) => hay.includes(kw));
        })
      : [];
    const relatedSeedIds = pickDiverseSeedVideos(matchingSeeds, rotationOffset, 1);
    return {
      relatedSeedIds,
      queries: relatedSeedIds.length > 0 ? [] : [base],
    };
  }

  if (chip.type === 'played') {
    const relatedSeedIds = pickDiverseSeedVideos(insights.mostListenedTracks, rotationOffset, 2);
    const queries: string[] = [];
    if (relatedSeedIds.length === 0) {
      const rotatedArtists = pickRotated(uniqueArtistList, rotationOffset, 1);
      if (rotatedArtists[0]) queries.push(rotatedArtists[0]);
    } else {
      const rotatedArtist = pickRotated(uniqueArtistList, rotationOffset, 1)[0];
      if (rotatedArtist) queries.push(rotatedArtist);
    }
    return {
      relatedSeedIds,
      queries: Array.from(new Set(queries.filter(Boolean))).slice(0, 1),
    };
  }

  if (chip.type === 'yt-related') {
    const relatedSeedIds = pickDiverseSeedVideos(allSeedTracks, rotationOffset, 2);
    const queries: string[] = [];
    if (relatedSeedIds.length === 0) {
      const rotatedTopic = pickRotated(insights.topSearchTopics, rotationOffset, 1)[0];
      if (rotatedTopic) queries.push(rotatedTopic);
    }
    return {
      relatedSeedIds,
      queries,
    };
  }

  // 'mix' ("Tudo para você"):
  // Strongly driven by YouTube Music Radio Mix (RD{videoId}) of the user's OWN listened songs & playlists!
  // Only adds clean exact artist queries (NO "parecidas"/"mix"/"melhores" compilation triggers).
  const relatedSeedIds = pickDiverseSeedVideos(allSeedTracks, rotationOffset, 3);
  const queries: string[] = [];

  // Only add direct artist search queries when we have few seed tracks or user explicitly saved artists
  if (relatedSeedIds.length < 2 && musicPrefs.artists.length > 0) {
    const savedArtist = pickRotated(musicPrefs.artists, rotationOffset, 1)[0];
    if (savedArtist) queries.push(savedArtist);
  }

  if (relatedSeedIds.length === 0) {
    if (uniqueArtistList.length > 0) {
      const pickedArtists = pickRotated(uniqueArtistList, rotationOffset, 2);
      queries.push(...pickedArtists);
    } else if (musicPrefs.genres.length > 0) {
      const gId = pickRotated(musicPrefs.genres, rotationOffset, 1)[0];
      const g = getGenreOption(gId);
      if (g) queries.push(g.searchQuery);
    } else if (insights.topSearchTopics.length > 0) {
      const topic = pickRotated(insights.topSearchTopics, rotationOffset, 1)[0];
      if (topic) queries.push(topic);
    }
  } else {
    // Supplement with 1 clean query from the user's own top artist (different from primary seed when possible)
    const rotatedArtist = pickRotated(uniqueArtistList, rotationOffset + 1, 1)[0];
    if (rotatedArtist) {
      queries.push(rotatedArtist);
    }
  }

  return {
    relatedSeedIds,
    queries: Array.from(new Set(queries.filter(Boolean))).slice(0, 2),
  };
}

export function buildQueriesForTasteChip(
  chip: Pick<HomeTasteChip, 'type' | 'value'>,
  musicPrefs: MusicPreferences,
  watchHistory: WatchHistoryItem[],
  searchHistory: SearchHistoryItem[],
  playlistItems: PlaylistItem[] = [],
  rotationOffset = 0
): string[] {
  return buildTasteRecommendationPlan(
    chip,
    musicPrefs,
    watchHistory,
    searchHistory,
    playlistItems,
    rotationOffset
  ).queries;
}

export function buildQueryFromPreferenceChip(chip: { type: 'genre' | 'artist'; value: string }): string {
  if (chip.type === 'artist') {
    return `${chip.value} música`;
  }
  return getGenreOption(chip.value)?.searchQuery || `${chip.value} música`;
}
