const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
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

const searchCache = new Map<string, { expires: number; data: SearchPagePayload }>();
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

function extractVideosFromYtInitialData(
  data: unknown,
  options?: { freeMoviesOnly?: boolean }
): { videos: VideoResult[]; nextToken: string } {
  const results: VideoResult[] = [];
  const seen = new Set<string>();
  const freeMoviesOnly = Boolean(options?.freeMoviesOnly);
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
    if (results.length >= 48) return;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (!VIDEO_ID_REGEX.test(videoId) || seen.has(videoId)) return;

    const title = readRuns(vr.title).trim();
    if (!title) return;

    const channelName = (
      readRuns(vr.ownerText) ||
      readRuns(vr.longBylineText) ||
      readRuns(vr.shortBylineText) ||
      'Canal do YouTube'
    ).trim();
    const duration = readRuns(vr.lengthText).trim();
    const durationSeconds = parseDurationToSeconds(duration);
    const views = (readRuns(vr.shortViewCountText) || readRuns(vr.viewCountText)).trim();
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

    for (const key of Object.keys(obj)) {
      if (
        key === 'contents' ||
        key === 'items' ||
        key === 'twoColumnSearchResultsRenderer' ||
        key === 'primaryContents' ||
        key === 'sectionListRenderer' ||
        key === 'itemSectionRenderer' ||
        key === 'shelfRenderer' ||
        key === 'verticalListRenderer' ||
        key === 'horizontalListRenderer' ||
        key === 'gridRenderer' ||
        key === 'richGridRenderer' ||
        key === 'richItemRenderer' ||
        key === 'onResponseReceivedCommands' ||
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
