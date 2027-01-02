const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const CHANNEL_ID_REGEX = /^UC[a-zA-Z0-9_-]{20,30}$/;
const CONTINUATION_TOKEN_REGEX = /^[a-zA-Z0-9_=%+/:,-]{16,2048}$/;
const INNERTUBE_KEY_REGEX = /^[a-zA-Z0-9_-]{20,80}$/;
const ALLOWED_CATEGORIES = new Set([
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'outro',
  'preview',
  'music_offtopic',
  'filler',
]);

export interface VideoResult {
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
  category: string;
  label: string;
  source: 'sponsorblock' | 'custom';
}
export type SearchFilter = 'relevant' | 'recent' | 'views' | 'live' | 'long';

const SEARCH_FILTER_SP: Record<SearchFilter, string> = {
  relevant: 'EgIQAQ%3D%3D',
  recent: 'CAISAhAB',
  views: 'CAMSAhAB',
  live: 'EgJAAQ%3D%3D',
  long: 'EgIYAg%3D%3D',
};

interface SearchPagePayload {
  videos: VideoResult[];
  nextToken: string;
  source: string;
}

interface ChannelMeta {
  channelId: string;
  name: string;
  handle: string;
  avatar: string;
  banner: string;
  subscriberCount: string;
}

interface ChannelPagePayload {
  channel: ChannelMeta;
  videos: VideoResult[];
  nextToken: string;
  source: 'uploads' | 'channel' | 'search-filtered';
}

const searchCache = new Map<string, { expires: number; data: SearchPagePayload }>();
const relatedCache = new Map<string, { expires: number; data: VideoResult[] }>();
const channelCache = new Map<string, { expires: number; data: ChannelPagePayload }>();
const suggestCache = new Map<string, { expires: number; data: string[] }>();
const sponsorCache = new Map<string, { expires: number; data: SkipSegment[] }>();

function setBoundedCache<T>(
  cache: Map<string, { expires: number; data: T }>,
  key: string,
  data: T,
  ttlMs: number,
  maxEntries = 250
): void {
  const now = Date.now();
  if (cache.size >= maxEntries) {
    for (const [k, entry] of cache) {
      if (entry.expires <= now) {
        cache.delete(k);
      }
    }
    while (cache.size >= maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (!oldestKey) break;
      cache.delete(oldestKey);
    }
  }
  cache.set(key, { expires: now + ttlMs, data });
}

interface LyricLine {
  time: number | null;
  text: string;
}

interface LyricsPayload {
  found: boolean;
  trackName: string;
  artistName: string;
  synced: boolean;
  source: 'lrclib' | 'lyrics.ovh' | '';
  lines: LyricLine[];
  plainText: string;
  queryUsed: string;
}

const lyricsCache = new Map<string, { expires: number; data: LyricsPayload }>();
let cachedInnerTubeKey: { key: string; expires: number } | null = null;

function jsonResponse(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': cacheControl,
    },
  });
}

function parseDurationToSeconds(text: string): number {
  if (!text) return 0;
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function safeThumbnailUrl(videoId: string, candidate?: string): string {
  if (candidate && candidate.startsWith('https://')) {
    try {
      const parsed = new URL(candidate);
      if (
        parsed.hostname === 'i.ytimg.com' ||
        parsed.hostname.endsWith('.ytimg.com') ||
        parsed.hostname.endsWith('.ggpht.com') ||
        parsed.hostname.endsWith('.googleusercontent.com')
      ) {
        return candidate.slice(0, 300);
      }
    } catch {
      // Fallback below
    }
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function extractBalancedJsonObject(source: string, marker: string): string | null {
  const markerIndex = source.indexOf(marker);
  if (markerIndex === -1) return null;
  const startIndex = source.indexOf('{', markerIndex + marker.length);
  if (startIndex === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

function isLikelyMusicTrack(title: string, durationSeconds: number): boolean {
  // Exclude Shorts / ultra-short clips
  if (durationSeconds > 0 && durationSeconds < 55) return false;
  const lower = title.toLowerCase();
  if (
    /(?:^|\b)(shorts?|#shorts?|teaser|trailer|making of|behind the scenes|bastidores|interview|entrevista|podcast|q&a|unboxing|vlog|lptv|epis[oó]dio|episode|ep\.\s*\d+|react(?:ion|ing)?|rea[cç][aã]o|review|cr[ií]tica|tutorial|announcement|an[uú]ncio|comercial|commercial|promo|bts\b|snippet|preview|recap|tour diary|merch)\b/i.test(
      lower
    )
  ) {
    return false;
  }
  return true;
}

function normalizeChannelKey(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s+(Oficial|Official)$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractVideosFromYtInitialData(
  data: unknown,
  options?: {
    freeMoviesOnly?: boolean;
    excludeVideoId?: string;
    maxResults?: number;
    defaultChannelName?: string;
    musicOnly?: boolean;
  }
): { videos: VideoResult[]; nextToken: string } {
  const results: VideoResult[] = [];
  const seen = new Set<string>();
  if (options?.excludeVideoId) {
    seen.add(options.excludeVideoId);
  }
  const freeMoviesOnly = Boolean(options?.freeMoviesOnly);
  const musicOnly = Boolean(options?.musicOnly);
  const maxResults = options?.maxResults || 48;
  const defaultChannelName = options?.defaultChannelName || 'Canal do YouTube';
  let nextToken = '';

  function readRuns(obj: unknown): string {
    if (!obj || typeof obj !== 'object') return '';
    const record = obj as Record<string, unknown>;
    if (typeof record.simpleText === 'string') return record.simpleText;
    if (Array.isArray(record.runs)) {
      return record.runs
        .map((r) =>
          r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string'
            ? (r as { text: string }).text
            : ''
        )
        .join('');
    }
    return '';
  }

  function hasPaidBadgeOrPrice(vr: Record<string, unknown>): boolean {
    const serializedBadges = JSON.stringify({
      badges: vr.badges,
      ownerBadges: vr.ownerBadges,
      bottomStandaloneBadge: vr.bottomStandaloneBadge,
      standaloneBadges: vr.standaloneBadges,
    }).toLowerCase();

    if (
      serializedBadges.includes('comprar ou alugar') ||
      serializedBadges.includes('buy or rent') ||
      serializedBadges.includes('alugar') ||
      serializedBadges.includes('rent') ||
      serializedBadges.includes('paid') ||
      serializedBadges.includes('pago') ||
      serializedBadges.includes('members only') ||
      serializedBadges.includes('exclusivo para membros') ||
      serializedBadges.includes('r$') ||
      serializedBadges.includes('usd')
    ) {
      return true;
    }

    const hasOffer = Boolean(vr.offerInfo || vr.movieOffer || vr.paidContentOverlay);
    if (hasOffer && !serializedBadges.includes('grátis') && !serializedBadges.includes('free with ads')) {
      return true;
    }

    return false;
  }

  function isLikelyTrailerOrClip(title: string, durationSeconds: number): boolean {
    if (durationSeconds > 0 && durationSeconds < 25 * 60) return true;
    const lower = title.toLowerCase();
    if (
      /\b(trailer|teaser|cena |cenas |resumo |review|crítica|react|reação|explicado|final explicado|bastidores|making of|clipe)\b/.test(
        lower
      )
    ) {
      return true;
    }
    return false;
  }

  function pushVideoRenderer(vr: Record<string, unknown>) {
    if (results.length >= maxResults) return;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (!VIDEO_ID_REGEX.test(videoId) || seen.has(videoId)) return;

    const title = readRuns(vr.title).trim();
    if (!title) return;

    const channelName = (
      readRuns(vr.ownerText) ||
      readRuns(vr.longBylineText) ||
      readRuns(vr.shortBylineText) ||
      defaultChannelName
    ).trim();
    let duration = readRuns(vr.lengthText).trim();
    let durationSeconds = parseDurationToSeconds(duration);
    if (durationSeconds === 0 && typeof vr.lengthSeconds === 'string') {
      const parsedSec = Number.parseInt(vr.lengthSeconds, 10);
      if (Number.isFinite(parsedSec) && parsedSec > 0) {
        durationSeconds = parsedSec;
        duration = formatSeconds(parsedSec);
      }
    }
    const views = (
      readRuns(vr.shortViewCountText) ||
      readRuns(vr.viewCountText) ||
      readRuns(vr.videoInfo)
    ).trim();
    const publishedTime = readRuns(vr.publishedTimeText).trim();

    const thumbs =
      vr.thumbnail && typeof vr.thumbnail === 'object'
        ? (vr.thumbnail as { thumbnails?: Array<{ url?: string }> }).thumbnails
        : undefined;
    const bestThumb =
      Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : undefined;

    if (freeMoviesOnly) {
      if (hasPaidBadgeOrPrice(vr)) return;
      if (isLikelyTrailerOrClip(title, durationSeconds)) return;
    }
    if (musicOnly && !isLikelyMusicTrack(title, durationSeconds)) {
      return;
    }
    seen.add(videoId);
    results.push({
      videoId,
      title: title.slice(0, 200),
      channelName: channelName.slice(0, 120),
      thumbnail: safeThumbnailUrl(videoId, bestThumb),
      duration: duration.slice(0, 20) || 'Ao vivo',
      durationSeconds,
      views: views.slice(0, 40),
      publishedTime: publishedTime.slice(0, 40),
    });
  }

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (freeMoviesOnly && (obj.movieRenderer || obj.paidProductOverlayRenderer)) {
      return;
    }

    if (obj.continuationItemRenderer && typeof obj.continuationItemRenderer === 'object') {
      const ci = obj.continuationItemRenderer as {
        continuationEndpoint?: { continuationCommand?: { token?: string } };
      };
      const tok = ci.continuationEndpoint?.continuationCommand?.token;
      if (typeof tok === 'string' && tok && !nextToken) {
        nextToken = tok;
      }
      return;
    }

    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      pushVideoRenderer(obj.videoRenderer as Record<string, unknown>);
      return;
    }

    if (obj.compactVideoRenderer && typeof obj.compactVideoRenderer === 'object') {
      pushVideoRenderer(obj.compactVideoRenderer as Record<string, unknown>);
      return;
    }

    if (obj.gridVideoRenderer && typeof obj.gridVideoRenderer === 'object') {
      pushVideoRenderer(obj.gridVideoRenderer as Record<string, unknown>);
      return;
    }

    if (obj.playlistVideoRenderer && typeof obj.playlistVideoRenderer === 'object') {
      pushVideoRenderer(obj.playlistVideoRenderer as Record<string, unknown>);
      return;
    }

    if (obj.playlistPanelVideoRenderer && typeof obj.playlistPanelVideoRenderer === 'object') {
      pushVideoRenderer(obj.playlistPanelVideoRenderer as Record<string, unknown>);
      return;
    }

    if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object' && results.length < maxResults) {
      const lv = obj.lockupViewModel as Record<string, unknown>;
      const contentType = typeof lv.contentType === 'string' ? lv.contentType : '';
      const contentId = typeof lv.contentId === 'string' ? lv.contentId : '';
      if (
        (contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' || !contentType) &&
        VIDEO_ID_REGEX.test(contentId) &&
        !seen.has(contentId)
      ) {
        const meta = (lv.metadata as { lockupMetadataViewModel?: Record<string, unknown> } | undefined)
          ?.lockupMetadataViewModel;
        const titleObj = meta?.title as { content?: unknown } | undefined;
        const title = typeof titleObj?.content === 'string' ? titleObj.content.trim() : '';
        const metaRows = (
          meta?.metadata as { contentMetadataViewModel?: { metadataRows?: unknown[] } } | undefined
        )?.contentMetadataViewModel?.metadataRows;
        const rowText = (row: unknown): string[] => {
          if (!row || typeof row !== 'object') return [];
          const parts = (row as { metadataParts?: unknown[] }).metadataParts;
          if (!Array.isArray(parts)) return [];
          return parts
            .map((p) => {
              const t = (p as { text?: { content?: unknown } } | undefined)?.text?.content;
              return typeof t === 'string' ? t.trim() : '';
            })
            .filter(Boolean);
        };
        const firstRowParts = Array.isArray(metaRows) && metaRows[0] ? rowText(metaRows[0]) : [];
        const secondRowParts = Array.isArray(metaRows) && metaRows[1] ? rowText(metaRows[1]) : [];
        const channelName = firstRowParts[0] || defaultChannelName;
        const views = secondRowParts[0] || '';
        const publishedTime = secondRowParts[1] || '';

        let duration = '';
        const thumbVm = (
          lv.contentImage as {
            thumbnailViewModel?: {
              overlays?: Array<{
                thumbnailBottomOverlayViewModel?: {
                  badges?: Array<{ thumbnailBadgeViewModel?: { text?: unknown } }>;
                };
              }>;
              image?: { sources?: Array<{ url?: unknown }> };
            };
          } | undefined
        )?.thumbnailViewModel;
        if (Array.isArray(thumbVm?.overlays)) {
          for (const ov of thumbVm.overlays) {
            const badges = ov?.thumbnailBottomOverlayViewModel?.badges;
            if (!Array.isArray(badges)) continue;
            for (const b of badges) {
              const txt = b?.thumbnailBadgeViewModel?.text;
              if (typeof txt === 'string' && /^\d+:\d{2}(:\d{2})?$/.test(txt.trim())) {
                duration = txt.trim();
                break;
              }
            }
            if (duration) break;
          }
        }
        const sources = thumbVm?.image?.sources;
        const bestThumb =
          Array.isArray(sources) && sources.length > 0 && typeof sources[sources.length - 1]?.url === 'string'
            ? (sources[sources.length - 1].url as string)
            : undefined;
        const durationSeconds = parseDurationToSeconds(duration);
        if (
          title &&
          !(freeMoviesOnly && isLikelyTrailerOrClip(title, durationSeconds)) &&
          !(musicOnly && !isLikelyMusicTrack(title, durationSeconds))
        ) {
          seen.add(contentId);
          results.push({
            videoId: contentId,
            title: title.slice(0, 200),
            channelName: channelName.slice(0, 120),
            thumbnail: safeThumbnailUrl(contentId, bestThumb),
            duration: duration.slice(0, 20) || 'Ao vivo',
            durationSeconds,
            views: views.slice(0, 40),
            publishedTime: publishedTime.slice(0, 40),
          });
          return;
        }
      }
    }

    for (const key of Object.keys(obj)) {
      if (
        key === 'contents' ||
        key === 'items' ||
        key === 'results' ||
        key === 'tabs' ||
        key === 'tabRenderer' ||
        key === 'twoColumnSearchResultsRenderer' ||
        key === 'twoColumnBrowseResultsRenderer' ||
        key === 'twoColumnWatchNextResults' ||
        key === 'secondaryResults' ||
        key === 'primaryContents' ||
        key === 'sectionListRenderer' ||
        key === 'itemSectionRenderer' ||
        key === 'shelfRenderer' ||
        key === 'verticalListRenderer' ||
        key === 'horizontalListRenderer' ||
        key === 'gridRenderer' ||
        key === 'richGridRenderer' ||
        key === 'richItemRenderer' ||
        key === 'playlist' ||
        key === 'playlistPanelRenderer' ||
        key === 'playlistVideoListRenderer' ||
        key === 'onResponseReceivedCommands' ||
        key === 'onResponseReceivedActions' ||
        key === 'appendContinuationItemsAction' ||
        key === 'reloadContinuationItemsCommand' ||
        key === 'continuationItems' ||
        key === 'content'
      ) {
        walk(obj[key]);
      }
    }
  }

  walk(data);
  return { videos: results, nextToken };
}

const YT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  Cookie: 'SOCS=CAESHAgBEhJnd3NfMjAyNDAxMTAtMF9SQzIaAmVuIAEaBgiA_LCsBg; PREF=f4=4000000&hl=pt&gl=BR',
};

async function getInnerTubeApiKey(): Promise<string> {
  if (cachedInnerTubeKey && cachedInnerTubeKey.expires > Date.now()) {
    return cachedInnerTubeKey.key;
  }
  const response = await fetch('https://www.youtube.com/?hl=pt&gl=BR', {
    headers: YT_HEADERS,
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`YouTube home HTTP ${response.status}`);
  const html = await response.text();
  const key = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
  if (!key || !INNERTUBE_KEY_REGEX.test(key)) throw new Error('Missing INNERTUBE_API_KEY');
  cachedInnerTubeKey = { key, expires: Date.now() + 60 * 60 * 1000 };
  return key;
}

async function searchYouTubeContinuation(
  continuationToken: string,
  options?: { freeMoviesOnly?: boolean }
): Promise<{ videos: VideoResult[]; nextToken: string }> {
  const apiKey = await getInnerTubeApiKey();
  const response = await fetch(
    `https://www.youtube.com/youtubei/v1/search?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': YT_HEADERS['User-Agent'],
        'Accept-Language': YT_HEADERS['Accept-Language'],
        Origin: 'https://www.youtube.com',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20240726.00.00',
            hl: 'pt',
            gl: 'BR',
          },
        },
        continuation: continuationToken,
      }),
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) {
    throw new Error(`YouTube continuation HTTP ${response.status}`);
  }
  const data = (await response.json()) as unknown;
  return extractVideosFromYtInitialData(data, options);
}

function isCleanSingleSongTrack(video: VideoResult): boolean {
  // Reject Shorts and long compilation/mix/podcast videos (only single songs ~1-10 min)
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

async function fetchYouTubeRelatedVideos(videoId: string): Promise<VideoResult[]> {
  const cached = relatedCache.get(videoId);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const callNext = async (withRadioMix: boolean): Promise<VideoResult[]> => {
    const apiKey = await getInnerTubeApiKey();
    const bodyPayload: Record<string, unknown> = {
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20240726.00.00',
          hl: 'pt',
          gl: 'BR',
        },
      },
      videoId,
    };
    if (withRadioMix) {
      bodyPayload.playlistId = `RD${videoId}`;
    }
    const response = await fetch(
      `https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': YT_HEADERS['User-Agent'],
          'Accept-Language': YT_HEADERS['Accept-Language'],
          Origin: 'https://www.youtube.com',
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(7500),
      }
    );
    if (!response.ok) return [];
    const data = (await response.json()) as unknown;

    // For Radio Mix, extract strictly from playlistPanelRenderer first so we never pull sidebar spam!
    if (withRadioMix && data && typeof data === 'object') {
      const playlistPanel = (
        data as {
          contents?: {
            twoColumnWatchNextResults?: {
              playlist?: { playlist?: unknown };
            };
          };
        }
      )?.contents?.twoColumnWatchNextResults?.playlist?.playlist;
      if (playlistPanel) {
        const extractedPanel = extractVideosFromYtInitialData(playlistPanel, {
          excludeVideoId: videoId,
          maxResults: 40,
        });
        const cleanPanel = extractedPanel.videos.filter(isCleanSingleSongTrack);
        if (cleanPanel.length >= 4) {
          return cleanPanel;
        }
      }
    }

    const extracted = extractVideosFromYtInitialData(data, {
      excludeVideoId: videoId,
      maxResults: 40,
    });
    return extracted.videos.filter(isCleanSingleSongTrack);
  };

  // Primary: YouTube Music Radio Mix (RD{videoId}) returns real peer songs in the exact same genre/language
  try {
    const radioTracks = await callNext(true);
    if (radioTracks.length >= 4) {
      const sliced = radioTracks.slice(0, 24);
      setBoundedCache(relatedCache, videoId, sliced, 10 * 60 * 1000);
      return sliced;
    }
  } catch {
    // Fallback below
  }

  // Secondary: Standard /next watch recommendations filtered to clean single songs
  try {
    const watchTracks = await callNext(false);
    if (watchTracks.length > 0) {
      const sliced = watchTracks.slice(0, 24);
      setBoundedCache(relatedCache, videoId, sliced, 10 * 60 * 1000);
      return sliced;
    }
  } catch {
    // Fallback below
  }

  // Tertiary: Invidious recommendedVideos filtered to clean single songs
  try {
    const response = await fetch(
      `https://inv.nadeko.net/api/v1/videos/${encodeURIComponent(videoId)}?fields=recommendedVideos`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (response.ok) {
      const payload = (await response.json()) as { recommendedVideos?: unknown[] };
      if (Array.isArray(payload.recommendedVideos)) {
        const mapped: VideoResult[] = [];
        for (const item of payload.recommendedVideos.slice(0, 30)) {
          if (!item || typeof item !== 'object') continue;
          const r = item as Record<string, unknown>;
          const id = typeof r.videoId === 'string' ? r.videoId : '';
          if (!VIDEO_ID_REGEX.test(id) || id === videoId) continue;
          const secs = typeof r.lengthSeconds === 'number' ? Math.max(0, Math.floor(r.lengthSeconds)) : 0;
          const candidate: VideoResult = {
            videoId: id,
            title: String(r.title || '').slice(0, 200),
            channelName: String(r.author || 'Canal do YouTube').slice(0, 120),
            thumbnail: safeThumbnailUrl(id),
            duration: secs > 0 ? formatSeconds(secs) : 'Ao vivo',
            durationSeconds: secs,
            views: typeof r.viewCountText === 'string' ? r.viewCountText.slice(0, 40) : '',
            publishedTime: '',
          };
          if (isCleanSingleSongTrack(candidate)) {
            mapped.push(candidate);
          }
        }
        if (mapped.length > 0) {
          setBoundedCache(relatedCache, videoId, mapped.slice(0, 24), 10 * 60 * 1000);
          return mapped.slice(0, 24);
        }
      }
    }
  } catch {
    // Return empty cleanly if upstream unavailable
  }

  setBoundedCache(relatedCache, videoId, [], 2 * 60 * 1000);
  return [];
}

function safeImageUrl(candidate?: string): string {
  if (!candidate || typeof candidate !== 'string') return '';
  const normalized = candidate.startsWith('//') ? `https:${candidate}` : candidate;
  if (!normalized.startsWith('https://')) return '';
  try {
    const parsed = new URL(normalized);
    if (
      parsed.hostname === 'yt3.googleusercontent.com' ||
      parsed.hostname.endsWith('.googleusercontent.com') ||
      parsed.hostname.endsWith('.ggpht.com') ||
      parsed.hostname.endsWith('.ytimg.com')
    ) {
      return normalized.slice(0, 400);
    }
  } catch {
    return '';
  }
  return '';
}

function extractChannelHeaderMeta(data: unknown, channelId: string, fallbackName: string): ChannelMeta {
  const rec = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const header = (rec.header && typeof rec.header === 'object' ? rec.header : {}) as Record<string, unknown>;
  const metadata = (
    (rec.metadata as { channelMetadataRenderer?: Record<string, unknown> } | undefined)?.channelMetadataRenderer ||
    {}
  );

  let name = typeof metadata.title === 'string' ? metadata.title.trim() : '';
  let handle = '';
  let subscriberCount = '';
  let avatar = '';
  let banner = '';

  const c4 = header.c4TabbedHeaderRenderer as Record<string, unknown> | undefined;
  if (c4) {
    if (!name && typeof c4.title === 'string') name = c4.title.trim();
    const subObj = c4.subscriberCountText as { simpleText?: unknown } | undefined;
    if (typeof subObj?.simpleText === 'string') subscriberCount = subObj.simpleText.trim();
    const handleObj = c4.channelHandleText as { runs?: Array<{ text?: string }> } | undefined;
    if (Array.isArray(handleObj?.runs)) handle = handleObj.runs.map((r) => r.text || '').join('').trim();
    const avThumbs = (c4.avatar as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
    if (Array.isArray(avThumbs) && avThumbs.length > 0) avatar = safeImageUrl(avThumbs[avThumbs.length - 1]?.url);
    const bnThumbs = (c4.banner as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
    if (Array.isArray(bnThumbs) && bnThumbs.length > 0) banner = safeImageUrl(bnThumbs[bnThumbs.length - 1]?.url);
  }

  const ph = (header.pageHeaderRenderer as { content?: { pageHeaderViewModel?: Record<string, unknown> } } | undefined)
    ?.content?.pageHeaderViewModel;
  if (ph) {
    const titleContent = (
      ph.title as { dynamicTextViewModel?: { text?: { content?: unknown } } } | undefined
    )?.dynamicTextViewModel?.text?.content;
    if (!name && typeof titleContent === 'string') name = titleContent.trim();

    const metaRows = (
      ph.metadata as { contentMetadataViewModel?: { metadataRows?: Array<{ metadataParts?: Array<{ text?: { content?: string } }> }> } } | undefined
    )?.contentMetadataViewModel?.metadataRows;
    if (Array.isArray(metaRows)) {
      for (const row of metaRows) {
        if (!Array.isArray(row.metadataParts)) continue;
        for (const part of row.metadataParts) {
          const text = typeof part?.text?.content === 'string' ? part.text.content.trim() : '';
          if (!text) continue;
          if (!handle && text.startsWith('@')) handle = text;
          else if (!subscriberCount && /inscrit|subscriber/i.test(text)) subscriberCount = text;
        }
      }
    }

    const avatarSources = (
      ph.image as {
        decoratedAvatarViewModel?: {
          avatar?: { avatarViewModel?: { image?: { sources?: Array<{ url?: string }> } } };
        };
      } | undefined
    )?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources;
    if (!avatar && Array.isArray(avatarSources) && avatarSources.length > 0) {
      avatar = safeImageUrl(avatarSources[avatarSources.length - 1]?.url);
    }

    const bannerSources = (
      ph.banner as { imageBannerViewModel?: { image?: { sources?: Array<{ url?: string }> } } } | undefined
    )?.imageBannerViewModel?.image?.sources;
    if (!banner && Array.isArray(bannerSources) && bannerSources.length > 0) {
      banner = safeImageUrl(bannerSources[bannerSources.length - 1]?.url);
    }
  }

  if (!avatar) {
    const metaAv = (metadata.avatar as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
    if (Array.isArray(metaAv) && metaAv.length > 0) avatar = safeImageUrl(metaAv[metaAv.length - 1]?.url);
  }

  return {
    channelId,
    name: (name || fallbackName).slice(0, 120),
    handle: handle.slice(0, 80),
    avatar,
    banner,
    subscriberCount: subscriberCount.slice(0, 60),
  };
}

async function resolveChannelIdFromVideo(videoId: string): Promise<string | null> {
  try {
    const apiKey = await getInnerTubeApiKey();
    const response = await fetch(
      `https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': YT_HEADERS['User-Agent'],
          'Accept-Language': YT_HEADERS['Accept-Language'],
          Origin: 'https://www.youtube.com',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20240726.00.00',
              hl: 'pt',
              gl: 'BR',
            },
          },
          videoId,
        }),
        signal: AbortSignal.timeout(7000),
      }
    );
    if (response.ok) {
      const text = await response.text();
      const ownerMatch =
        text.match(/"videoOwnerRenderer"[\s\S]{0,1800}?"browseId":"(UC[a-zA-Z0-9_-]{20,30})"/) ||
        text.match(/"channelId":"(UC[a-zA-Z0-9_-]{20,30})"/);
      if (ownerMatch?.[1] && CHANNEL_ID_REGEX.test(ownerMatch[1])) {
        return ownerMatch[1];
      }
    }
  } catch {
    // Fallback below
  }

  try {
    const htmlRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=pt&gl=BR`, {
      headers: YT_HEADERS,
      signal: AbortSignal.timeout(7000),
    });
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const match =
        html.match(/"externalChannelId":"(UC[a-zA-Z0-9_-]{20,30})"/) ||
        html.match(/"channelId":"(UC[a-zA-Z0-9_-]{20,30})"/);
      if (match?.[1] && CHANNEL_ID_REGEX.test(match[1])) {
        return match[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveChannelByName(channelName: string): Promise<ChannelMeta | null> {
  const cleanName = channelName.replace(/\s*-\s*Topic$/i, '').trim();
  if (!cleanName) return null;

  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanName)}&sp=EgIQAg%3D%3D&hl=pt&gl=BR`;
    const response = await fetch(url, {
      headers: YT_HEADERS,
      signal: AbortSignal.timeout(7500),
    });
    if (!response.ok) return null;
    const html = await response.text();
    const jsonText =
      extractBalancedJsonObject(html, 'var ytInitialData =') ||
      extractBalancedJsonObject(html, 'window["ytInitialData"] =') ||
      extractBalancedJsonObject(html, 'ytInitialData =');
    if (!jsonText) return null;
    const parsed = JSON.parse(jsonText) as unknown;

    const candidates: Array<ChannelMeta & { score: number }> = [];
    const targetNorm = normalizeChannelKey(cleanName);

    const readText = (obj: unknown): string => {
      if (!obj || typeof obj !== 'object') return '';
      const r = obj as Record<string, unknown>;
      if (typeof r.simpleText === 'string') return r.simpleText;
      if (Array.isArray(r.runs)) {
        return r.runs.map((it) => (it && typeof it === 'object' && typeof (it as { text?: unknown }).text === 'string' ? (it as { text: string }).text : '')).join('');
      }
      return '';
    };

    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object' || candidates.length >= 12) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const obj = node as Record<string, unknown>;
      if (obj.channelRenderer && typeof obj.channelRenderer === 'object') {
        const cr = obj.channelRenderer as Record<string, unknown>;
        const cid = typeof cr.channelId === 'string' ? cr.channelId : '';
        if (!CHANNEL_ID_REGEX.test(cid)) return;
        const title = readText(cr.title).trim();
        const titleNorm = normalizeChannelKey(title);
        const subText = readText(cr.videoCountText).trim() || readText(cr.subscriberCountText).trim();
        const handleText = readText(cr.subscriberCountText).trim().startsWith('@')
          ? readText(cr.subscriberCountText).trim()
          : '';
        const avThumbs = (cr.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
        const avatar =
          Array.isArray(avThumbs) && avThumbs.length > 0 ? safeImageUrl(avThumbs[avThumbs.length - 1]?.url) : '';
        const isVerified = Array.isArray(cr.ownerBadges) && cr.ownerBadges.length > 0;
        const isExact = titleNorm === targetNorm;
        const includes = titleNorm.includes(targetNorm) || targetNorm.includes(titleNorm);
        const isTopic = /\s*-\s*topic$/i.test(title);
        const score = (isExact ? 60 : includes ? 25 : 0) + (isVerified ? 25 : 0) + (isTopic ? 15 : 0);
        candidates.push({
          channelId: cid,
          name: title || cleanName,
          handle: handleText,
          avatar,
          banner: '',
          subscriberCount: /inscrit|subscriber/i.test(subText) ? subText : '',
          score,
        });
        return;
      }
      for (const k of Object.keys(obj)) {
        if (
          k === 'contents' ||
          k === 'twoColumnSearchResultsRenderer' ||
          k === 'primaryContents' ||
          k === 'sectionListRenderer' ||
          k === 'itemSectionRenderer'
        ) {
          walk(obj[k]);
        }
      }
    };
    walk(parsed);
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    return {
      channelId: best.channelId,
      name: best.name,
      handle: best.handle,
      avatar: best.avatar,
      banner: best.banner,
      subscriberCount: best.subscriberCount,
    };
  } catch {
    return null;
  }
}

async function browseInnerTube(
  body: Record<string, unknown>
): Promise<unknown> {
  const apiKey = await getInnerTubeApiKey();
  const response = await fetch(
    `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': YT_HEADERS['User-Agent'],
        'Accept-Language': YT_HEADERS['Accept-Language'],
        Origin: 'https://www.youtube.com',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20240726.00.00',
            hl: 'pt',
            gl: 'BR',
          },
        },
        ...body,
      }),
      signal: AbortSignal.timeout(8500),
    }
  );
  if (!response.ok) {
    throw new Error(`YouTube browse HTTP ${response.status}`);
  }
  return response.json();
}

async function searchYouTubeHtml(
  query: string,
  options?: { freeMoviesOnly?: boolean; filter?: SearchFilter }
): Promise<{ videos: VideoResult[]; nextToken: string }> {
  const spCode = options?.freeMoviesOnly
    ? SEARCH_FILTER_SP.long
    : SEARCH_FILTER_SP[options?.filter || 'relevant'];
  const spParam = spCode ? `&sp=${spCode}` : '';
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=pt&gl=BR${spParam}`;
  const response = await fetch(url, {
    headers: YT_HEADERS,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`YouTube HTTP ${response.status}`);
  }
  const html = await response.text();
  const keyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
  if (keyMatch && INNERTUBE_KEY_REGEX.test(keyMatch)) {
    cachedInnerTubeKey = { key: keyMatch, expires: Date.now() + 60 * 60 * 1000 };
  }

  const jsonText =
    extractBalancedJsonObject(html, 'var ytInitialData =') ||
    extractBalancedJsonObject(html, 'window["ytInitialData"] =') ||
    extractBalancedJsonObject(html, 'ytInitialData =');

  if (!jsonText) {
    throw new Error('Could not locate ytInitialData');
  }

  const parsed = JSON.parse(jsonText);
  return extractVideosFromYtInitialData(parsed, options);
}

async function searchYouTubeFallback(query: string): Promise<VideoResult[]> {
  const endpoints = [
    {
      url: `https://inv.nadeko.net/api/v1/search?q=${encodeURIComponent(query)}&type=video&hl=pt-BR`,
      kind: 'invidious' as const,
    },
    {
      url: `https://pipedapi.kavin.rocks/search?q=${encodeURIComponent(query)}&filter=videos`,
      kind: 'piped' as const,
    },
  ];

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint.url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) continue;
      const payload = (await response.json()) as unknown;

      if (endpoint.kind === 'invidious' && Array.isArray(payload)) {
        const mapped: VideoResult[] = [];
        for (const item of payload.slice(0, 24)) {
          if (!item || typeof item !== 'object') continue;
          const r = item as Record<string, unknown>;
          const id = typeof r.videoId === 'string' ? r.videoId : '';
          if (!VIDEO_ID_REGEX.test(id)) continue;
          const secs = typeof r.lengthSeconds === 'number' ? Math.max(0, Math.floor(r.lengthSeconds)) : 0;
          const viewCount = typeof r.viewCount === 'number' ? `${r.viewCount.toLocaleString('pt-BR')} visualizações` : '';
          mapped.push({
            videoId: id,
            title: String(r.title || '').slice(0, 200),
            channelName: String(r.author || 'Canal do YouTube').slice(0, 120),
            thumbnail: safeThumbnailUrl(id),
            duration: secs > 0 ? formatSeconds(secs) : 'Ao vivo',
            durationSeconds: secs,
            views: viewCount,
            publishedTime: String(r.publishedText || '').slice(0, 40),
          });
        }
        if (mapped.length > 0) return mapped;
      }

      if (endpoint.kind === 'piped' && payload && typeof payload === 'object') {
        const items = (payload as { items?: unknown[] }).items;
        if (Array.isArray(items)) {
          const mapped: VideoResult[] = [];
          for (const item of items.slice(0, 24)) {
            if (!item || typeof item !== 'object') continue;
            const r = item as Record<string, unknown>;
            const rawUrl = typeof r.url === 'string' ? r.url : '';
            const match = rawUrl.match(/v=([a-zA-Z0-9_-]{11})/);
            const id = match?.[1] || '';
            if (!VIDEO_ID_REGEX.test(id)) continue;
            const secs = typeof r.duration === 'number' ? Math.max(0, Math.floor(r.duration)) : 0;
            const viewsNum = typeof r.views === 'number' ? `${r.views.toLocaleString('pt-BR')} visualizações` : '';
            mapped.push({
              videoId: id,
              title: String(r.title || '').slice(0, 200),
              channelName: String(r.uploaderName || 'Canal do YouTube').slice(0, 120),
              thumbnail: safeThumbnailUrl(id),
              duration: secs > 0 ? formatSeconds(secs) : 'Ao vivo',
              durationSeconds: secs,
              views: viewsNum,
              publishedTime: String(r.uploadedDate || '').slice(0, 40),
            });
          }
          if (mapped.length > 0) return mapped;
        }
      }
    } catch {
      continue;
    }
  }
  return [];
}

const CATEGORY_LABELS_PT: Record<string, string> = {
  sponsor: 'Patrocínio',
  selfpromo: 'Autopromoção',
  interaction: 'Pedido de like / inscrição',
  intro: 'Introdução',
  outro: 'Encerramento',
  preview: 'Prévia / Recapitulação',
  music_offtopic: 'Trecho não musical',
  filler: 'Enrolação',
};

async function fetchSponsorBlockSegments(videoId: string): Promise<SkipSegment[]> {
  const cached = sponsorCache.get(videoId);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const categories = JSON.stringify(Array.from(ALLOWED_CATEGORIES));
  const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${encodeURIComponent(categories)}`;

  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'CronosMusic/1.0',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 404) {
      setBoundedCache(sponsorCache, videoId, [], 5 * 60 * 1000);
      return [];
    }
    if (!response.ok) {
      return [];
    }

    const raw = (await response.json()) as unknown;
    if (!Array.isArray(raw)) return [];

    const segments: SkipSegment[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const seg = rec.segment;
      const category = typeof rec.category === 'string' ? rec.category : '';
      if (!Array.isArray(seg) || seg.length < 2 || !ALLOWED_CATEGORIES.has(category)) continue;
      const startTime = Number(seg[0]);
      const endTime = Number(seg[1]);
      if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime + 0.4) continue;
      segments.push({
        id: typeof rec.UUID === 'string' ? rec.UUID.slice(0, 64) : `${category}_${startTime}_${endTime}`,
        startTime,
        endTime,
        category,
        label: CATEGORY_LABELS_PT[category] || category,
        source: 'sponsorblock',
      });
    }

    segments.sort((a, b) => a.startTime - b.startTime);
    setBoundedCache(sponsorCache, videoId, segments, 10 * 60 * 1000);
    return segments;
  } catch {
    return [];
  }
}


function cleanMusicText(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|clipe\s*oficial|[áa]udio\s*oficial|v[íi]deo\s*oficial|ao\s*vivo|live|lyrics?|letra|traduzid[oa]|tradu[çc][ãa]o|hd|4k|remaster(?:ed)?(?:\s*\d{4})?|explicit|clean|vers[ãa]o\s+[^)]+|acoustic|ac[úu]stico)[^)]*\)/gi,
      ' '
    )
    .replace(/\((?:feat\.?|ft\.?|part\.?)\s+[^)]+\)/gi, ' ')
    .replace(/\b(?:feat\.?|ft\.?|part\.?)\s+.+$/i, ' ')
    .replace(/\s*\|\s*.+$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanChannelArtist(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/\b(?:official|oficial|canal|channel|music)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistTrack(rawTitle: string, rawArtist: string): { artist: string; track: string } {
  const cleanedTitle = cleanMusicText(rawTitle);
  const cleanedChannel = cleanChannelArtist(rawArtist);
  const sepMatch = cleanedTitle.match(/^(.{2,60}?)\s[-–—]\s(.{2,120})$/);
  if (sepMatch) {
    return {
      artist: sepMatch[1].trim(),
      track: sepMatch[2].trim(),
    };
  }
  return {
    artist: cleanedChannel,
    track: cleanedTitle || rawTitle.trim(),
  };
}

function parseLrcLyrics(lrc: string): LyricLine[] {
  const parsed: LyricLine[] = [];
  let offsetSec = 0;
  const rawLines = lrc.split(/\r?\n/);
  for (const row of rawLines) {
    const offsetMatch = row.trim().match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
    if (offsetMatch) {
      const ms = Number.parseInt(offsetMatch[1], 10);
      if (Number.isFinite(ms) && Math.abs(ms) <= 60000) {
        offsetSec = ms / 1000;
      }
      continue;
    }

    const match = row.match(/^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$/);
    if (!match) continue;
    const tagBlock = match[1];
    const lyricText = match[2].trim();
    const tags = tagBlock.match(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g);
    if (!tags) continue;
    for (const tag of tags) {
      const tMatch = tag.match(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/);
      if (!tMatch) continue;
      const mins = Number.parseInt(tMatch[1], 10);
      const secs = Number.parseInt(tMatch[2], 10);
      const fracRaw = tMatch[3] || '0';
      const frac =
        fracRaw.length === 3
          ? Number.parseInt(fracRaw, 10) / 1000
          : fracRaw.length === 2
            ? Number.parseInt(fracRaw, 10) / 100
            : Number.parseInt(fracRaw, 10) / 10;
      const rawTime = mins * 60 + secs + frac - offsetSec;
      const time = Number(Math.max(0, rawTime).toFixed(2));
      parsed.push({ time, text: lyricText });
    }
  }
  return parsed.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
}

function parsePlainLyrics(plain: string): LyricLine[] {
  return plain.split(/\r?\n/).map((line) => ({ time: null, text: line.trim() }));
}

interface LrcLibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function buildLyricsResult(record: LrcLibRecord, queryUsed: string): LyricsPayload | null {
  if (record.instrumental) return null;
  const syncedRaw = typeof record.syncedLyrics === 'string' ? record.syncedLyrics.trim() : '';
  const plainRaw = typeof record.plainLyrics === 'string' ? record.plainLyrics.trim() : '';

  if (syncedRaw) {
    const lines = parseLrcLyrics(syncedRaw);
    if (lines.some((l) => l.text.length > 0)) {
      const plainText = plainRaw || lines.map((l) => l.text).join('\n');
      return {
        found: true,
        trackName: (record.trackName || '').slice(0, 160),
        artistName: (record.artistName || '').slice(0, 120),
        synced: true,
        source: 'lrclib',
        lines,
        plainText,
        queryUsed,
      };
    }
  }

  if (plainRaw) {
    const lines = parsePlainLyrics(plainRaw);
    if (lines.some((l) => l.text.length > 0)) {
      return {
        found: true,
        trackName: (record.trackName || '').slice(0, 160),
        artistName: (record.artistName || '').slice(0, 120),
        synced: false,
        source: 'lrclib',
        lines,
        plainText: plainRaw,
        queryUsed,
      };
    }
  }

  return null;
}

async function fetchTrackLyrics(
  rawTitle: string,
  rawArtist: string,
  durationSec: number,
  manualQuery: string
): Promise<LyricsPayload> {
  const { artist, track } = splitArtistTrack(rawTitle, rawArtist);
  const queryUsed = manualQuery || [track, artist].filter(Boolean).join(' ').trim() || rawTitle;

  const scoreCandidate = (item: LrcLibRecord): number => {
    if (item.instrumental) return -1000;
    if (!item.syncedLyrics && !item.plainLyrics) return -1000;
    let score = 0;
    if (item.syncedLyrics) score += 40;
    if (item.plainLyrics) score += 10;
    const itemTrack = (item.trackName || '').toLowerCase();
    const itemArtist = (item.artistName || '').toLowerCase();
    const targetTrack = (manualQuery || track).toLowerCase();
    const targetArtist = artist.toLowerCase();
    if (targetTrack && (itemTrack.includes(targetTrack) || targetTrack.includes(itemTrack))) {
      score += 25;
    }
    if (targetArtist && (itemArtist.includes(targetArtist) || targetArtist.includes(itemArtist))) {
      score += 25;
    }
    if (durationSec > 0 && typeof item.duration === 'number' && item.duration > 0) {
      const diff = Math.abs(item.duration - durationSec);
      if (diff <= 2.5) score += 45;
      else if (diff <= 6) score += 30;
      else if (diff <= 14) score += 15;
      else if (diff > 35) score -= 20;
    }
    return score;
  };

  let bestExactFallback: { payload: LyricsPayload; score: number } | null = null;

  if (!manualQuery && artist && track) {
    try {
      const params = new URLSearchParams({
        track_name: track,
        artist_name: artist,
      });
      if (durationSec > 0) params.set('duration', String(Math.round(durationSec)));
      const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        headers: { 'User-Agent': 'CronosMusic/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const item = (await res.json()) as LrcLibRecord;
        const built = buildLyricsResult(item, queryUsed);
        if (built) {
          const closeDuration =
            durationSec <= 0 ||
            (typeof item.duration === 'number' && Math.abs(item.duration - durationSec) <= 3);
          if (built.synced && closeDuration) {
            return built;
          }
          bestExactFallback = { payload: built, score: scoreCandidate(item) };
        }
      }
    } catch {
      // Fall through to LRCLIB search
    }
  }

  const searchQueries = Array.from(
    new Set(
      manualQuery
        ? [manualQuery]
        : [
            [track, artist].filter(Boolean).join(' ').trim(),
            track,
            cleanMusicText(rawTitle),
          ].filter((q) => q.length >= 2)
    )
  );

  for (const q of searchQueries) {
    try {
      const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
        headers: { 'User-Agent': 'CronosMusic/1.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const list = (await res.json()) as unknown;
      if (!Array.isArray(list) || list.length === 0) continue;

      const sorted = (list as LrcLibRecord[])
        .map((item) => ({ item, score: scoreCandidate(item) }))
        .filter((entry) => entry.score > -500)
        .sort((a, b) => b.score - a.score);

      for (const candidate of sorted) {
        if (bestExactFallback && bestExactFallback.score >= candidate.score) {
          return bestExactFallback.payload;
        }
        const built = buildLyricsResult(candidate.item, queryUsed);
        if (built) return built;
      }
    } catch {
      // Try next fallback query
    }
  }

  if (bestExactFallback) {
    return bestExactFallback.payload;
  }

  if (!manualQuery && artist && track) {
    try {
      const res = await fetch(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(track)}`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (res.ok) {
        const json = (await res.json()) as { lyrics?: string };
        const plain = typeof json.lyrics === 'string' ? json.lyrics.trim() : '';
        if (plain) {
          const lines = parsePlainLyrics(plain);
          if (lines.some((l) => l.text.length > 0)) {
            return {
              found: true,
              trackName: track.slice(0, 160),
              artistName: artist.slice(0, 120),
              synced: false,
              source: 'lyrics.ovh',
              lines,
              plainText: plain,
              queryUsed,
            };
          }
        }
      }
    } catch {
      // Fall through to not-found response
    }
  }

  return {
    found: false,
    trackName: track.slice(0, 160),
    artistName: artist.slice(0, 120),
    synced: false,
    source: '',
    lines: [],
    plainText: '',
    queryUsed,
  };
}

/**
 * Shared Web Request/Response handler for all `/api/*` endpoints.
 * Used identically by Express (`server.ts`) and Netlify Functions v2 (`netlify/functions/api.ts`).
 */
export async function handleApiRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  if (pathname === '/api/health') {
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/lyrics') {
    const rawTitle = (url.searchParams.get('title') || '').trim().slice(0, 200);
    const rawArtist = (url.searchParams.get('artist') || '').trim().slice(0, 120);
    const manualQuery = (url.searchParams.get('q') || '').trim().slice(0, 140);
    const rawDur = Number.parseFloat(url.searchParams.get('duration') || '0');
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 && rawDur <= 36000 ? rawDur : 0;

    if (!rawTitle && !manualQuery) {
      return jsonResponse({ error: 'Informe o título da música.' }, 400);
    }

    const cacheKey = `${manualQuery.toLowerCase()}::${rawTitle.toLowerCase()}::${rawArtist.toLowerCase()}::${Math.round(durationSec / 5)}`;
    const cached = lyricsCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return jsonResponse(cached.data, 200, 'public, max-age=600, s-maxage=1800');
    }

    const result = await fetchTrackLyrics(rawTitle, rawArtist, durationSec, manualQuery);
    setBoundedCache(lyricsCache, cacheKey, result, (result.found ? 30 : 5) * 60 * 1000, 200);

    return jsonResponse(result, 200, 'public, max-age=600, s-maxage=1800');
  }

  if (pathname === '/api/youtube/suggest') {
    const rawQuery = (url.searchParams.get('q') || '').trim().slice(0, 100);
    if (rawQuery.length < 2) {
      return jsonResponse({ query: rawQuery, suggestions: [] }, 200, 'public, max-age=120');
    }
    const cacheKey = rawQuery.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return jsonResponse({ query: rawQuery, suggestions: cached.data }, 200, 'public, max-age=300');
    }
    try {
      const suggestUrl = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=pt&gl=BR&q=${encodeURIComponent(rawQuery)}`;
      const res = await fetch(suggestUrl, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) throw new Error(`Suggest HTTP ${res.status}`);
      const payload = (await res.json()) as unknown;
      const list =
        Array.isArray(payload) && Array.isArray(payload[1])
          ? payload[1]
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              .map((s) => s.trim().slice(0, 100))
              .slice(0, 8)
          : [];
      setBoundedCache(suggestCache, cacheKey, list, 5 * 60 * 1000);
      return jsonResponse({ query: rawQuery, suggestions: list }, 200, 'public, max-age=300');
    } catch {
      return jsonResponse({ query: rawQuery, suggestions: [] }, 200);
    }
  }

  if (pathname === '/api/youtube/search') {
    const token = (url.searchParams.get('token') || '').trim();
    const rawFilter = (url.searchParams.get('filter') || 'relevant').trim();
    const filter: SearchFilter =
      rawFilter === 'recent' || rawFilter === 'views' || rawFilter === 'live' || rawFilter === 'long'
        ? rawFilter
        : 'relevant';

    if (token) {
      if (!CONTINUATION_TOKEN_REGEX.test(token)) {
        return jsonResponse({ error: 'Token de paginação inválido.', videos: [], nextToken: '' }, 400);
      }
      const tokenCacheKey = `tok::${token}`;
      const cachedPage = searchCache.get(tokenCacheKey);
      if (cachedPage && cachedPage.expires > Date.now()) {
        return jsonResponse(cachedPage.data, 200, 'public, max-age=120, s-maxage=300');
      }
      try {
        const page = await searchYouTubeContinuation(token);
        const payload: SearchPagePayload = {
          videos: page.videos,
          nextToken: page.nextToken,
          source: 'youtube',
        };
        if (payload.videos.length > 0) {
          setBoundedCache(searchCache, tokenCacheKey, payload, 5 * 60 * 1000);
        }
        return jsonResponse(payload, 200, 'public, max-age=120, s-maxage=300');
      } catch {
        return jsonResponse(
          { error: 'Não foi possível carregar mais resultados agora.', videos: [], nextToken: '' },
          502
        );
      }
    }

    const rawQuery = (url.searchParams.get('q') || '').trim();
    if (!rawQuery || rawQuery.length > 160) {
      return jsonResponse(
        { error: 'Digite um termo de pesquisa válido (até 160 caracteres).' },
        400
      );
    }

    const cacheKey = `${filter}::${rawQuery.toLowerCase()}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return jsonResponse(
        {
          query: rawQuery,
          filter,
          videos: cached.data.videos,
          nextToken: cached.data.nextToken,
          source: cached.data.source,
        },
        200,
        'public, max-age=120, s-maxage=300'
      );
    }

    try {
      const page1 = await searchYouTubeHtml(rawQuery, { filter });
      let videos = page1.videos;
      let nextToken = page1.nextToken;
      let source = 'youtube';

      // If page 1 returned fewer than 16 results and continuation exists, pull page 2 immediately
      if (videos.length > 0 && videos.length < 16 && nextToken) {
        try {
          const page2 = await searchYouTubeContinuation(nextToken);
          const seen = new Set(videos.map((v) => v.videoId));
          for (const v of page2.videos) {
            if (!seen.has(v.videoId)) {
              seen.add(v.videoId);
              videos.push(v);
            }
          }
          nextToken = page2.nextToken;
        } catch {
          // Keep page 1 results if continuation fails
        }
      }

      if (videos.length === 0) {
        videos = await searchYouTubeFallback(rawQuery);
        nextToken = '';
        source = 'fallback';
      }
      if (videos.length > 0) {
        setBoundedCache(searchCache, cacheKey, { videos, nextToken, source }, 5 * 60 * 1000);
      }
      return jsonResponse(
        { query: rawQuery, filter, videos, nextToken, source },
        200,
        'public, max-age=120, s-maxage=300'
      );
    } catch {
      const fallback = await searchYouTubeFallback(rawQuery);
      if (fallback.length > 0) {
        setBoundedCache(
          searchCache,
          cacheKey,
          { videos: fallback, nextToken: '', source: 'fallback' },
          5 * 60 * 1000
        );
        return jsonResponse(
          { query: rawQuery, filter, videos: fallback, nextToken: '', source: 'fallback' },
          200,
          'public, max-age=120, s-maxage=300'
        );
      }
      return jsonResponse(
        {
          error:
            'Não foi possível buscar no YouTube agora. Tente novamente ou cole o link direto do vídeo.',
          videos: [],
          nextToken: '',
        },
        502
      );
    }
  }

  if (pathname === '/api/youtube/video') {
    const videoId = (url.searchParams.get('id') || '').trim();
    if (!VIDEO_ID_REGEX.test(videoId)) {
      return jsonResponse({ error: 'ID de vídeo do YouTube inválido.' }, 400);
    }

    let title = `Vídeo ${videoId}`;
    let channelName = 'Canal do YouTube';
    const thumbnail = safeThumbnailUrl(videoId);

    const [oembedResult, segments] = await Promise.allSettled([
      fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        { signal: AbortSignal.timeout(5000) }
      ),
      fetchSponsorBlockSegments(videoId),
    ]);

    if (oembedResult.status === 'fulfilled' && oembedResult.value.ok) {
      try {
        const meta = (await oembedResult.value.json()) as { title?: string; author_name?: string };
        if (meta.title) title = String(meta.title).slice(0, 200);
        if (meta.author_name) channelName = String(meta.author_name).slice(0, 120);
      } catch {
        // Keep defaults
      }
    }

    return jsonResponse(
      {
        video: {
          videoId,
          title,
          channelName,
          thumbnail,
          duration: '',
          durationSeconds: 0,
          views: '',
          publishedTime: '',
        },
        segments: segments.status === 'fulfilled' ? segments.value : [],
      },
      200,
      'public, max-age=120, s-maxage=300'
    );
  }

  if (pathname === '/api/youtube/related') {
    const videoId = (url.searchParams.get('id') || '').trim();
    if (!VIDEO_ID_REGEX.test(videoId)) {
      return jsonResponse({ error: 'ID de vídeo do YouTube inválido.', videos: [] }, 400);
    }
    const videos = await fetchYouTubeRelatedVideos(videoId);
    return jsonResponse({ videoId, videos }, 200, 'public, max-age=300, s-maxage=600');
  }

  if (pathname === '/api/youtube/channel') {
    const rawToken = (url.searchParams.get('token') || '').trim();
    const rawName = (url.searchParams.get('name') || '').trim().slice(0, 120);
    const rawVideoId = (url.searchParams.get('videoId') || '').trim();
    const rawChannelId = (url.searchParams.get('channelId') || '').trim();
    const mode = url.searchParams.get('mode') === 'all' ? 'all' : 'music';
    const musicOnly = mode === 'music';

    // Continuation page: unlimited catalog pagination strictly from the same channel/uploads list
    if (rawToken) {
      if (!CONTINUATION_TOKEN_REGEX.test(rawToken)) {
        return jsonResponse({ error: 'Token de paginação inválido.', videos: [], nextToken: '' }, 400);
      }
      try {
        const contData = await browseInnerTube({ continuation: rawToken });
        const page = extractVideosFromYtInitialData(contData, {
          maxResults: 120,
          defaultChannelName: rawName || 'Artista',
          musicOnly,
        });
        return jsonResponse(
          { videos: page.videos, nextToken: page.nextToken, source: 'uploads' },
          200,
          'public, max-age=180, s-maxage=300'
        );
      } catch {
        return jsonResponse(
          { error: 'Não foi possível carregar mais músicas do canal agora.', videos: [], nextToken: '' },
          502
        );
      }
    }

    if (!rawName && !CHANNEL_ID_REGEX.test(rawChannelId) && !VIDEO_ID_REGEX.test(rawVideoId)) {
      return jsonResponse({ error: 'Informe o nome ou ID do canal.' }, 400);
    }

    const cacheKey = `channel::${rawChannelId}::${rawVideoId}::${rawName.toLowerCase()}::${mode}`;
    const cached = channelCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return jsonResponse(cached.data, 200, 'public, max-age=180, s-maxage=300');
    }

    // Step 1: Resolve exact YouTube channelId (videoId -> channel search fallback)
    let resolvedChannelId = CHANNEL_ID_REGEX.test(rawChannelId) ? rawChannelId : '';
    let resolvedMeta: ChannelMeta | null = null;

    if (!resolvedChannelId && VIDEO_ID_REGEX.test(rawVideoId)) {
      resolvedChannelId = (await resolveChannelIdFromVideo(rawVideoId)) || '';
    }
    if (!resolvedChannelId && rawName) {
      resolvedMeta = await resolveChannelByName(rawName);
      if (resolvedMeta) {
        resolvedChannelId = resolvedMeta.channelId;
      }
    }

    // Step 2: Fetch rich channel metadata + REAL uploads catalog (VL + UU...) up to 100 items/page!
    if (resolvedChannelId && CHANNEL_ID_REGEX.test(resolvedChannelId)) {
      const uploadsPlaylistBrowseId = `VL${`UU${resolvedChannelId.slice(2)}`}`;

      const [headerResult, uploadsResult] = await Promise.allSettled([
        browseInnerTube({ browseId: resolvedChannelId, params: 'EgZ2aWRlb3PyBgQKAjoA' }),
        browseInnerTube({ browseId: uploadsPlaylistBrowseId }),
      ]);

      let channelMeta: ChannelMeta = resolvedMeta || {
        channelId: resolvedChannelId,
        name: rawName || 'Canal Oficial',
        handle: '',
        avatar: '',
        banner: '',
        subscriberCount: '',
      };

      if (headerResult.status === 'fulfilled') {
        const extractedMeta = extractChannelHeaderMeta(headerResult.value, resolvedChannelId, channelMeta.name);
        channelMeta = {
          channelId: resolvedChannelId,
          name: extractedMeta.name || channelMeta.name,
          handle: extractedMeta.handle || channelMeta.handle,
          avatar: extractedMeta.avatar || channelMeta.avatar,
          banner: extractedMeta.banner || channelMeta.banner,
          subscriberCount: extractedMeta.subscriberCount || channelMeta.subscriberCount,
        };
      }

      let videos: VideoResult[] = [];
      let nextToken = '';
      let source: ChannelPagePayload['source'] = 'uploads';

      // Prefer the channel's Uploads playlist (up to 100 real items per page, strictly from this channel)
      if (uploadsResult.status === 'fulfilled') {
        const parsedUploads = extractVideosFromYtInitialData(uploadsResult.value, {
          maxResults: 120,
          defaultChannelName: channelMeta.name,
          musicOnly,
        });
        videos = parsedUploads.videos;
        nextToken = parsedUploads.nextToken;
        source = 'uploads';
      }

      // If Uploads playlist returned nothing, fall back to the channel's Videos tab
      if (videos.length === 0 && headerResult.status === 'fulfilled') {
        const parsedTab = extractVideosFromYtInitialData(headerResult.value, {
          maxResults: 120,
          defaultChannelName: channelMeta.name,
          musicOnly,
        });
        videos = parsedTab.videos;
        nextToken = parsedTab.nextToken;
        source = 'channel';
      }

      // Auto-fetch 1 additional page when music filtering trimmed page 1 below 36 tracks
      if (videos.length < 36 && nextToken) {
        const seenIds = new Set(videos.map((v) => v.videoId));
        for (let extra = 0; extra < 2 && videos.length < 48 && nextToken; extra++) {
          try {
            const extraData = await browseInnerTube({ continuation: nextToken });
            const extraPage = extractVideosFromYtInitialData(extraData, {
              maxResults: 120,
              defaultChannelName: channelMeta.name,
              musicOnly,
            });
            for (const v of extraPage.videos) {
              if (!seenIds.has(v.videoId)) {
                seenIds.add(v.videoId);
                videos.push(v);
              }
            }
            nextToken = extraPage.nextToken;
          } catch {
            break;
          }
        }
      }

      if (videos.length > 0 || headerResult.status === 'fulfilled') {
        const payload: ChannelPagePayload = {
          channel: channelMeta,
          videos,
          nextToken,
          source,
        };
        setBoundedCache(channelCache, cacheKey, payload, 5 * 60 * 1000);
        return jsonResponse(payload, 200, 'public, max-age=180, s-maxage=300');
      }
    }

    // Step 3: Strict same-channel fallback only if channelId resolution was unavailable
    const cleanFallbackName = rawName.replace(/\s*-\s*Topic$/i, '').trim();
    const targetNorm = normalizeChannelKey(cleanFallbackName);
    try {
      const searchPage = await searchYouTubeHtml(cleanFallbackName, { filter: 'relevant' });
      const strictSameChannel = searchPage.videos.filter((v) => {
        const vn = normalizeChannelKey(v.channelName);
        const matchesArtist = vn === targetNorm || vn.includes(targetNorm) || targetNorm.includes(vn);
        return matchesArtist && (!musicOnly || isLikelyMusicTrack(v.title, v.durationSeconds));
      });
      const payload: ChannelPagePayload = {
        channel: resolvedMeta || {
          channelId: resolvedChannelId,
          name: cleanFallbackName,
          handle: '',
          avatar: '',
          banner: '',
          subscriberCount: '',
        },
        videos: strictSameChannel,
        nextToken: '',
        source: 'search-filtered',
      };
      setBoundedCache(channelCache, cacheKey, payload, 3 * 60 * 1000);
      return jsonResponse(payload, 200, 'public, max-age=120, s-maxage=300');
    } catch {
      return jsonResponse(
        { error: 'Não foi possível carregar este canal agora. Tente novamente.' },
        502
      );
    }
  }

  if (pathname === '/api/sponsorblock') {
    const videoId = (url.searchParams.get('videoId') || '').trim();
    if (!VIDEO_ID_REGEX.test(videoId)) {
      return jsonResponse({ error: 'ID de vídeo inválido.' }, 400);
    }
    const segments = await fetchSponsorBlockSegments(videoId);
    return jsonResponse({ videoId, segments }, 200, 'public, max-age=300, s-maxage=600');
  }

  if (pathname === '/api/youtube/movies') {
    const token = (url.searchParams.get('token') || '').trim();
    if (token) {
      if (!CONTINUATION_TOKEN_REGEX.test(token)) {
        return jsonResponse({ error: 'Token inválido.', videos: [], nextToken: '' }, 400);
      }
      try {
        const page = await searchYouTubeContinuation(token, { freeMoviesOnly: true });
        return jsonResponse(
          { videos: page.videos, nextToken: page.nextToken, source: 'youtube' },
          200,
          'public, max-age=180, s-maxage=300'
        );
      } catch {
        return jsonResponse(
          { error: 'Não foi possível carregar mais filmes agora.', videos: [], nextToken: '' },
          502
        );
      }
    }

    const rawQuery = (url.searchParams.get('q') || '').trim();
    if (rawQuery.length > 120) {
      return jsonResponse({ error: 'Termo de busca muito longo (máx. 120 caracteres).' }, 400);
    }

    const effectiveQuery = rawQuery
      ? /filme\s+completo|document[áa]rio\s+completo/i.test(rawQuery)
        ? rawQuery
        : `${rawQuery} filme completo dublado`
      : 'filme completo dublado grátis';

    const cacheKey = `movies::${effectiveQuery.toLowerCase()}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return jsonResponse(
        {
          query: rawQuery,
          effectiveQuery,
          videos: cached.data.videos,
          nextToken: cached.data.nextToken,
          source: cached.data.source,
        },
        200,
        'public, max-age=180, s-maxage=300'
      );
    }

    try {
      const page1 = await searchYouTubeHtml(effectiveQuery, { freeMoviesOnly: true });
      let videos = page1.videos;
      let nextToken = page1.nextToken;
      let source = 'youtube';

      if (videos.length < 10 && nextToken) {
        try {
          const page2 = await searchYouTubeContinuation(nextToken, { freeMoviesOnly: true });
          const seen = new Set(videos.map((v) => v.videoId));
          for (const v of page2.videos) {
            if (!seen.has(v.videoId)) {
              seen.add(v.videoId);
              videos.push(v);
            }
          }
          nextToken = page2.nextToken;
        } catch {
          // Keep page 1 movies
        }
      }

      if (videos.length === 0) {
        const rawFallback = await searchYouTubeFallback(effectiveQuery);
        videos = rawFallback.filter((v) => v.durationSeconds === 0 || v.durationSeconds >= 25 * 60);
        nextToken = '';
        source = 'fallback';
      }
      if (videos.length > 0) {
        setBoundedCache(searchCache, cacheKey, { videos, nextToken, source }, 5 * 60 * 1000);
      }
      return jsonResponse(
        { query: rawQuery, effectiveQuery, videos, nextToken, source },
        200,
        'public, max-age=180, s-maxage=300'
      );
    } catch {
      const rawFallback = await searchYouTubeFallback(effectiveQuery);
      const filtered = rawFallback.filter(
        (v) => v.durationSeconds === 0 || v.durationSeconds >= 25 * 60
      );
      if (filtered.length > 0) {
        setBoundedCache(
          searchCache,
          cacheKey,
          { videos: filtered, nextToken: '', source: 'fallback' },
          5 * 60 * 1000
        );
        return jsonResponse(
          { query: rawQuery, effectiveQuery, videos: filtered, nextToken: '', source: 'fallback' },
          200,
          'public, max-age=180, s-maxage=300'
        );
      }
      return jsonResponse(
        {
          error: 'Não foi possível buscar filmes gratuitos no YouTube agora. Tente novamente.',
          videos: [],
          nextToken: '',
        },
        502
      );
    }
  }
  return jsonResponse({ error: 'Rota não encontrada.' }, 404);
}
