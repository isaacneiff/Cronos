export type SkipCategory =
  | 'sponsor'
  | 'selfpromo'
  | 'interaction'
  | 'intro'
  | 'outro'
  | 'preview'
  | 'music_offtopic'
  | 'filler';

export interface VideoItem {
  videoId: string;
  title: string;
  channelName: string;
  thumbnail: string;
  duration: string;
  durationSeconds: number;
  views: string;
  publishedTime: string;
}

export interface SkipSegment {
  id: string;
  startTime: number;
  endTime: number;
  category: SkipCategory;
  label: string;
  source: 'sponsorblock' | 'custom';
}

export interface UserPreferences {
  autoSkipEnabled: boolean;
  privacyEmbed: boolean;
  skipCategories: SkipCategory[];
  playbackRate: number;
  totalSecondsSkipped: number;
  totalSegmentsSkipped: number;
}

export interface WatchHistoryItem {
  id: string;
  videoId: string;
  title: string;
  channelName: string;
  thumbnail: string;
  duration: string;
  durationSeconds: number;
  folder: string;
  note: string;
  favorite: boolean;
  watchCount: number;
  skippedSeconds: number;
  skippedCount: number;
  watchedAtMs: number;
}

export interface SearchHistoryItem {
  id: string;
  query: string;
  resultCount: number;
  pinned: boolean;
  searchedAtMs: number;
}

export interface MovieItem {
  id: string;
  source: 'archive';
  title: string;
  creator: string;
  year: string;
  description: string;
  thumbnail: string;
  duration: string;
  durationSeconds: number;
  downloads: number;
}

export interface MovieDetail extends MovieItem {
  streamUrl: string | null;
  embedUrl: string;
  streamFormat: 'mp4' | 'webm' | 'embed';
  genres: string[];
  language: string;
}

export interface MovieHistoryItem {
  id: string;
  movieId: string;
  source: 'archive';
  title: string;
  creator: string;
  year: string;
  thumbnail: string;
  duration: string;
  durationSeconds: number;
  progressSeconds: number;
  folder: string;
  note: string;
  favorite: boolean;
  watchCount: number;
  watchedAtMs: number;
}

export type AppView = 'explore' | 'movies' | 'redecanais' | 'watch' | 'watch-movie' | 'history' | 'settings';

export const DEFAULT_FOLDERS = [
  'Assistidos',
  'Assistir Depois',
  'Favoritos',
  'Filmes',
  'Estudos',
  'Entretenimento',
  'Música',
] as const;

export const SKIP_CATEGORY_META: Record<
  SkipCategory,
  { label: string; description: string; color: string }
> = {
  sponsor: {
    label: 'Patrocínio',
    description: 'Anúncios pagos e publis inseridas no vídeo',
    color: '#22c55e',
  },
  selfpromo: {
    label: 'Autopromoção',
    description: 'Divulgação de cursos, loja ou produtos do canal',
    color: '#eab308',
  },
  interaction: {
    label: 'Pedido de like / inscrição',
    description: 'Lembretes para curtir, comentar ou se inscrever',
    color: '#d946ef',
  },
  intro: {
    label: 'Introdução',
    description: 'Vinhetas e aberturas sem conteúdo principal',
    color: '#06b6d4',
  },
  outro: {
    label: 'Encerramento',
    description: 'Créditos finais e telas de cards',
    color: '#6366f1',
  },
  preview: {
    label: 'Prévia / Recap',
    description: 'Resumo de episódios anteriores ou teaser inicial',
    color: '#38bdf8',
  },
  music_offtopic: {
    label: 'Trecho não musical',
    description: 'Conversas e pausas em videoclipes',
    color: '#f97316',
  },
  filler: {
    label: 'Enrolação',
    description: 'Tangentes e piadas fora do assunto do vídeo',
    color: '#a855f7',
  },
};

export const ALL_SKIP_CATEGORIES: SkipCategory[] = [
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'outro',
  'preview',
  'music_offtopic',
  'filler',
];

export const DEFAULT_PREFERENCES: UserPreferences = {
  autoSkipEnabled: true,
  privacyEmbed: true,
  skipCategories: ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro'],
  playbackRate: 1,
  totalSecondsSkipped: 0,
  totalSegmentsSkipped: 0,
};
