import type { SkipCategory, WatchHistoryItem } from '../types';
import { ALL_SKIP_CATEGORIES } from '../types';

/**
 * Mirrors constraints in firebase-blueprint.json verbatim.
 */
export const LIMITS = {
  idMaxLength: 128,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  videoIdLength: 11,
  videoIdPattern: /^[a-zA-Z0-9_-]{11}$/,
  titleMinLength: 1,
  titleMaxLength: 200,
  channelMaxLength: 120,
  thumbnailMaxLength: 300,
  thumbnailPattern: /^https:\/\//,
  durationMaxLength: 20,
  folderMinLength: 1,
  folderMaxLength: 40,
  noteMaxLength: 500,
  queryMinLength: 1,
  queryMaxLength: 160,
  labelMaxLength: 80,
  playlistNameMaxLength: 80,
  playlistDescMaxLength: 240,
  maxSeconds: 864000,
} as const;

export function isValidVideoId(id: string): boolean {
  return LIMITS.videoIdPattern.test(id);
}

/**
 * Accepts direct YouTube URLs (watch, youtu.be, shorts, embed, live) or an 11-char video ID.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (isValidVideoId(trimmed)) return trimmed;

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProtocol);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

    if (host === 'youtu.be') {
      const candidate = url.pathname.split('/').filter(Boolean)[0] || '';
      return isValidVideoId(candidate) ? candidate : null;
    }

    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && isValidVideoId(v)) return v;

      const segments = url.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live' || segments[0] === 'v')
      ) {
        return isValidVideoId(segments[1]) ? segments[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function clampString(value: string, maxLength: number, fallback = ''): string {
  const clean = value.trim();
  if (!clean) return fallback;
  return clean.slice(0, maxLength);
}

export function isAllowedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'i.ytimg.com' ||
    host.endsWith('.ytimg.com') ||
    host.endsWith('.ggpht.com') ||
    host.endsWith('.googleusercontent.com')
  );
}

export function sanitizeThumbnailUrl(videoId: string, candidate?: string): string {
  const trimmed = (candidate || '').trim();
  if (trimmed && trimmed.length <= LIMITS.thumbnailMaxLength && LIMITS.thumbnailPattern.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' && isAllowedImageHost(parsed.hostname)) {
        return parsed.toString().slice(0, LIMITS.thumbnailMaxLength);
      }
    } catch {
      // Fall back to canonical YouTube thumbnail
    }
  }
  return isValidVideoId(videoId) ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
}

export function sanitizeSkipCategories(categories: unknown): SkipCategory[] {
  if (!Array.isArray(categories)) return ['sponsor', 'selfpromo'];
  const allowed = new Set<string>(ALL_SKIP_CATEGORIES);
  const unique = Array.from(new Set(categories.filter((c): c is SkipCategory => typeof c === 'string' && allowed.has(c))));
  return unique.slice(0, ALL_SKIP_CATEGORIES.length);
}

export function sanitizeNumber(value: unknown, min: number, max: number, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function formatSavedDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}min`;
  return rem > 0 ? `${m}min ${rem}s` : `${m}min`;
}

export function formatRelativeDate(ms: number): string {
  const diff = Date.now() - ms;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'Agora';
  if (min < 60) return `há ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Ontem';
  if (days < 7) return `há ${days} dias`;
  return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export function makeSafeSearchId(uid: string, query: string): string {
  // Simple deterministic hash so repeated searches update instead of duplicating
  const norm = query.trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(36);
  const prefix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return `${prefix}_${hex}`;
}

export function makeSafeWatchId(uid: string, videoId: string): string {
  const prefix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return `${prefix}_${videoId}`;
}

export function makeSafeCustomSkipId(uid: string, videoId: string, start: number, end: number): string {
  const prefix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return `${prefix}_${videoId}_${Math.floor(start)}_${Math.floor(end)}_${Date.now().toString(36)}`;
}

export function makeSafePlaylistId(uid: string): string {
  const prefix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_pl_${Date.now().toString(36)}_${rand}`;
}

export function parseTimeInput(input: string): number | null {
  const clean = input.trim();
  if (!clean) return null;
  if (/^\d+(\.\d+)?$/.test(clean)) {
    const val = Number.parseFloat(clean);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  const parts = clean.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function exportHistoryToCsv(items: WatchHistoryItem[]): string {
  const escape = (val: string | number | boolean) => {
    const str = String(val ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replaceAll('"', '""')}"`;
  };
  const header = [
    'Título',
    'Canal',
    'Pasta',
    'Favorito',
    'Visualizações',
    'Segundos Pulados',
    'Trechos Pulados',
    'Duração',
    'Link',
    'Anotação',
    'Última Visualização',
  ].join(',');

  const rows = items.map((item) =>
    [
      escape(item.title),
      escape(item.channelName),
      escape(item.folder),
      escape(item.favorite ? 'Sim' : 'Não'),
      escape(item.watchCount),
      escape(Math.round(item.skippedSeconds)),
      escape(item.skippedCount),
      escape(item.duration),
      escape(`https://www.youtube.com/watch?v=${item.videoId}`),
      escape(item.note),
      escape(new Date(item.watchedAtMs).toISOString()),
    ].join(',')
  );

  return [header, ...rows].join('\n');
}
