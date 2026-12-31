import express from 'express';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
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

interface VideoResult {
  videoId: string;
  title: string;
  channelName: string;
  thumbnail: string;
  duration: string;
  durationSeconds: number;
  views: string;
  publishedTime: string;
}

interface SkipSegment {
  id: string;
  startTime: number;
  endTime: number;
  category: string;
  label: string;
  source: 'sponsorblock' | 'custom';
}

const searchCache = new Map<string, { expires: number; data: VideoResult[]; source: string }>();
const sponsorCache = new Map<string, { expires: number; data: SkipSegment[] }>();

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
): VideoResult[] {
  const results: VideoResult[] = [];
  const seen = new Set<string>();
  const freeMoviesOnly = Boolean(options?.freeMoviesOnly);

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
    // Check badges, metadata badges, and bottom/offer text for paid/rent/buy markers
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

    // Explicit free-with-ads movie badge is allowed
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

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object' || results.length >= 24) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    // Explicitly skip dedicated YouTube paid movie shelves / offer renderers
    if (freeMoviesOnly && (obj.movieRenderer || obj.paidProductOverlayRenderer)) {
      return;
    }

    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      const vr = obj.videoRenderer as Record<string, unknown>;
      const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
      if (VIDEO_ID_REGEX.test(videoId) && !seen.has(videoId)) {
        const title = readRuns(vr.title).trim();
        const channelName = (
          readRuns(vr.ownerText) ||
          readRuns(vr.longBylineText) ||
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

        if (title) {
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
      }
      return;
    }

    for (const key of Object.keys(obj)) {
      if (
        key === 'contents' ||
        key === 'twoColumnSearchResultsRenderer' ||
        key === 'primaryContents' ||
        key === 'sectionListRenderer' ||
        key === 'itemSectionRenderer' ||
        key === 'richGridRenderer' ||
        key === 'richItemRenderer' ||
        key === 'content'
      ) {
        walk(obj[key]);
      }
    }
  }

  walk(data);
  return results;
}

async function searchYouTubeHtml(
  query: string,
  options?: { freeMoviesOnly?: boolean }
): Promise<VideoResult[]> {
  // Append YouTube's long-video filter (sp=EgIYAg%3D%3D -> >20 minutes) when listing free full movies
  const spParam = options?.freeMoviesOnly ? '&sp=EgIYAg%3D%3D' : '';
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=pt&gl=BR${spParam}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`YouTube HTTP ${response.status}`);
  }
  const html = await response.text();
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
        'User-Agent': 'CortoWebPlayer/1.0',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 404) {
      sponsorCache.set(videoId, { expires: Date.now() + 5 * 60 * 1000, data: [] });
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
    sponsorCache.set(videoId, { expires: Date.now() + 10 * 60 * 1000, data: segments });
    return segments;
  } catch {
    return [];
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Basic security headers appropriate for iframe embedding in AI Studio
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/youtube/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQuery || rawQuery.length > 160) {
      res.status(400).json({ error: 'Digite um termo de pesquisa válido (até 160 caracteres).' });
      return;
    }

    const cacheKey = rawQuery.toLowerCase();
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      res.json({ query: rawQuery, videos: cached.data, source: cached.source });
      return;
    }

    try {
      let videos = await searchYouTubeHtml(rawQuery);
      let source = 'youtube';
      if (videos.length === 0) {
        videos = await searchYouTubeFallback(rawQuery);
        source = 'fallback';
      }
      if (videos.length > 0) {
        searchCache.set(cacheKey, { expires: Date.now() + 5 * 60 * 1000, data: videos, source });
      }
      res.json({ query: rawQuery, videos, source });
    } catch {
      const fallback = await searchYouTubeFallback(rawQuery);
      if (fallback.length > 0) {
        searchCache.set(cacheKey, { expires: Date.now() + 5 * 60 * 1000, data: fallback, source: 'fallback' });
        res.json({ query: rawQuery, videos: fallback, source: 'fallback' });
        return;
      }
      res.status(502).json({
        error: 'Não foi possível buscar no YouTube agora. Tente novamente ou cole o link direto do vídeo.',
        videos: [],
      });
    }
  });

  app.get('/api/youtube/video', async (req, res) => {
    const videoId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: 'ID de vídeo do YouTube inválido.' });
      return;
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

    res.json({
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
    });
  });

  app.get('/api/sponsorblock', async (req, res) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: 'ID de vídeo inválido.' });
      return;
    }
    const segments = await fetchSponsorBlockSegments(videoId);
    res.json({ videoId, segments });
  });

  // Free full-length movies listed strictly on YouTube (paid/rent/buy entries excluded)
  app.get('/api/youtube/movies', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (rawQuery.length > 120) {
      res.status(400).json({ error: 'Termo de busca muito longo (máx. 120 caracteres).' });
      return;
    }

    const effectiveQuery = rawQuery
      ? /filme\s+completo|document[áa]rio\s+completo/i.test(rawQuery)
        ? rawQuery
        : `${rawQuery} filme completo dublado`
      : 'filme completo dublado grátis';

    const cacheKey = `movies::${effectiveQuery.toLowerCase()}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      res.json({ query: rawQuery, effectiveQuery, videos: cached.data, source: cached.source });
      return;
    }

    try {
      let videos = await searchYouTubeHtml(effectiveQuery, { freeMoviesOnly: true });
      let source = 'youtube';
      if (videos.length === 0) {
        const rawFallback = await searchYouTubeFallback(effectiveQuery);
        videos = rawFallback.filter((v) => v.durationSeconds === 0 || v.durationSeconds >= 25 * 60);
        source = 'fallback';
      }
      if (videos.length > 0) {
        searchCache.set(cacheKey, { expires: Date.now() + 5 * 60 * 1000, data: videos, source });
      }
      res.json({ query: rawQuery, effectiveQuery, videos, source });
    } catch {
      const rawFallback = await searchYouTubeFallback(effectiveQuery);
      const filtered = rawFallback.filter(
        (v) => v.durationSeconds === 0 || v.durationSeconds >= 25 * 60
      );
      if (filtered.length > 0) {
        searchCache.set(cacheKey, {
          expires: Date.now() + 5 * 60 * 1000,
          data: filtered,
          source: 'fallback',
        });
        res.json({ query: rawQuery, effectiveQuery, videos: filtered, source: 'fallback' });
        return;
      }
      res.status(502).json({
        error: 'Não foi possível buscar filmes gratuitos no YouTube agora. Tente novamente.',
        videos: [],
      });
    }
  });

  // -------------------------------------------------------------------------
  // Open Podcasts Search & RSS Episode Lookup (Apple iTunes public API)
  // Enables genuine background / lock-screen HTML5 <audio> playback on iOS & Android
  // -------------------------------------------------------------------------
  interface PodcastShowDto {
    id: string;
    title: string;
    author: string;
    artwork: string;
    genre: string;
    episodeCount: number;
  }

  interface PodcastEpisodeDto {
    id: string;
    title: string;
    description: string;
    audioUrl: string;
    duration: string;
    durationSeconds: number;
    publishedAt: string;
    artwork: string;
    showTitle: string;
    author: string;
  }

  interface CachedPodcastMeta {
    feedUrl: string;
    title: string;
    author: string;
    artwork: string;
    expires: number;
  }

  const podcastSearchCache = new Map<string, { expires: number; data: PodcastShowDto[] }>();
  const podcastFeedMetaCache = new Map<string, CachedPodcastMeta>();
  const podcastEpisodesCache = new Map<string, { expires: number; data: PodcastEpisodeDto[] }>();

  function isPrivateOrReservedIp(ip: string): boolean {
    if (net.isIPv4(ip)) {
      const parts = ip.split('.').map(Number);
      if (parts[0] === 10) return true;
      if (parts[0] === 127) return true;
      if (parts[0] === 0) return true;
      if (parts[0] === 169 && parts[1] === 254) return true;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
      if (parts[0] === 192 && parts[1] === 168) return true;
      if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
      if (parts[0] >= 224) return true;
      return false;
    }
    if (net.isIPv6(ip)) {
      const lower = ip.toLowerCase();
      if (lower === '::1' || lower === '::') return true;
      if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
      if (lower.startsWith('::ffff:')) {
        return isPrivateOrReservedIp(lower.slice(7));
      }
      return false;
    }
    return true;
  }

  async function isSafePublicHttpsUrl(rawUrl: string): Promise<boolean> {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
        return false;
      }
      if (net.isIP(host)) return !isPrivateOrReservedIp(host);
      const records = await dns.lookup(host, { all: true });
      if (!records || records.length === 0) return false;
      return records.every((r) => !isPrivateOrReservedIp(r.address));
    } catch {
      return false;
    }
  }

  function decodeXmlEntities(text: string): string {
    return text
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractXmlTag(block: string, tagName: string): string {
    const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
    const match = block.match(regex);
    return match ? decodeXmlEntities(match[1]) : '';
  }

  function parseRssDuration(raw: string): { label: string; seconds: number } {
    const clean = raw.trim();
    if (!clean) return { label: '', seconds: 0 };
    if (/^\d+$/.test(clean)) {
      const seconds = Math.max(0, Number.parseInt(clean, 10));
      return { label: formatSeconds(seconds), seconds };
    }
    const seconds = parseDurationToSeconds(clean);
    return { label: seconds > 0 ? formatSeconds(seconds) : '', seconds };
  }

  function formatShortPubDate(raw: string): string {
    if (!raw) return '';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function parsePodcastRss(xml: string, meta: CachedPodcastMeta): PodcastEpisodeDto[] {
    const episodes: PodcastEpisodeDto[] = [];
    const itemRegex = /<item\b[\s\S]*?<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && episodes.length < 30) {
      const block = match[0];
      const enclosureMatch = block.match(/<enclosure\b([^>]*)\/?>/i);
      if (!enclosureMatch) continue;
      const attrs = enclosureMatch[1];
      const urlMatch = attrs.match(/\burl\s*=\s*["']([^"']+)["']/i);
      const audioUrl = (urlMatch?.[1] || '').replace(/&amp;/g, '&').trim();
      if (!audioUrl.startsWith('https://')) continue;

      const title = extractXmlTag(block, 'title') || 'Episódio';
      const desc = (
        extractXmlTag(block, 'itunes:summary') ||
        extractXmlTag(block, 'description')
      ).slice(0, 220);
      const durInfo = parseRssDuration(extractXmlTag(block, 'itunes:duration'));
      const pubDate = formatShortPubDate(extractXmlTag(block, 'pubDate'));
      const guid = extractXmlTag(block, 'guid') || `${episodes.length}-${audioUrl.slice(-24)}`;
      const epThumbMatch = block.match(/<itunes:image\b[^>]*\bhref\s*=\s*["'](https:\/\/[^"']+)["']/i);

      episodes.push({
        id: `${guid}`.slice(0, 120),
        title: title.slice(0, 180),
        description: desc,
        audioUrl,
        duration: durInfo.label,
        durationSeconds: durInfo.seconds,
        publishedAt: pubDate,
        artwork: epThumbMatch?.[1] || meta.artwork,
        showTitle: meta.title,
        author: meta.author,
      });
    }
    return episodes;
  }

  async function fetchTextWithCap(url: string, maxBytes: number): Promise<string> {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'CortoPodcastClient/1.0',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });

    // Follow at most 1 verified HTTPS redirect
    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) throw new Error('Redirect sem destino');
      const nextUrl = new URL(loc, url).toString();
      if (!(await isSafePublicHttpsUrl(nextUrl))) {
        throw new Error('Destino de redirect bloqueado');
      }
      const second = await fetch(nextUrl, {
        headers: {
          'User-Agent': 'CortoPodcastClient/1.0',
          Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (!second.ok) throw new Error(`HTTP ${second.status}`);
      return (await second.text()).slice(0, maxBytes);
    }

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.text()).slice(0, maxBytes);
  }

  app.get('/api/podcasts/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const effectiveQuery = rawQuery || 'podcast brasil';
    const cacheKey = effectiveQuery.toLowerCase();

    const cached = podcastSearchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      res.json({ query: rawQuery, podcasts: cached.data });
      return;
    }

    try {
      const apiUrl = `https://itunes.apple.com/search?media=podcast&entity=podcast&country=BR&limit=16&term=${encodeURIComponent(effectiveQuery)}`;
      const response = await fetch(apiUrl, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`iTunes HTTP ${response.status}`);
      const json = (await response.json()) as {
        results?: Array<{
          collectionId?: number;
          collectionName?: string;
          artistName?: string;
          artworkUrl600?: string;
          artworkUrl100?: string;
          primaryGenreName?: string;
          trackCount?: number;
          feedUrl?: string;
        }>;
      };

      const podcasts: PodcastShowDto[] = [];
      for (const item of json.results || []) {
        const id = item.collectionId ? String(item.collectionId) : '';
        const feedUrl = typeof item.feedUrl === 'string' ? item.feedUrl.trim() : '';
        const title = (item.collectionName || '').trim().slice(0, 160);
        if (!id || !/^\d+$/.test(id) || !feedUrl.startsWith('https://') || !title) continue;
        const artwork = (item.artworkUrl600 || item.artworkUrl100 || '').startsWith('https://')
          ? (item.artworkUrl600 || item.artworkUrl100 || '').slice(0, 300)
          : '/pwa-512x512.png';
        const author = (item.artistName || 'Podcast').trim().slice(0, 120);
        podcasts.push({
          id,
          title,
          author,
          artwork,
          genre: (item.primaryGenreName || 'Podcast').slice(0, 60),
          episodeCount: Number(item.trackCount) || 0,
        });
        podcastFeedMetaCache.set(id, {
          feedUrl,
          title,
          author,
          artwork,
          expires: Date.now() + 30 * 60 * 1000,
        });
      }

      podcastSearchCache.set(cacheKey, { expires: Date.now() + 10 * 60 * 1000, data: podcasts });
      res.json({ query: rawQuery, podcasts });
    } catch {
      res.status(502).json({
        error: 'Não foi possível buscar podcasts abertos agora. Tente novamente.',
        podcasts: [],
      });
    }
  });

  app.get('/api/podcasts/episodes', async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!/^\d{3,16}$/.test(id)) {
      res.status(400).json({ error: 'ID de podcast inválido.', episodes: [] });
      return;
    }

    const cachedEps = podcastEpisodesCache.get(id);
    if (cachedEps && cachedEps.expires > Date.now()) {
      res.json({ id, episodes: cachedEps.data });
      return;
    }

    try {
      let meta = podcastFeedMetaCache.get(id);
      if (!meta || meta.expires <= Date.now()) {
        const lookupUrl = `https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=podcast`;
        const lookupRes = await fetch(lookupUrl, { signal: AbortSignal.timeout(8000) });
        if (!lookupRes.ok) throw new Error(`Lookup HTTP ${lookupRes.status}`);
        const lookupJson = (await lookupRes.json()) as {
          results?: Array<{
            feedUrl?: string;
            collectionName?: string;
            artistName?: string;
            artworkUrl600?: string;
            artworkUrl100?: string;
          }>;
        };
        const found = lookupJson.results?.[0];
        if (!found?.feedUrl || !found.feedUrl.startsWith('https://')) {
          res.status(404).json({ error: 'Feed RSS não disponível para este podcast.', episodes: [] });
          return;
        }
        meta = {
          feedUrl: found.feedUrl.trim(),
          title: (found.collectionName || 'Podcast').slice(0, 160),
          author: (found.artistName || 'Podcast').slice(0, 120),
          artwork: (found.artworkUrl600 || found.artworkUrl100 || '/pwa-512x512.png').slice(0, 300),
          expires: Date.now() + 30 * 60 * 1000,
        };
        podcastFeedMetaCache.set(id, meta);
      }

      if (!(await isSafePublicHttpsUrl(meta.feedUrl))) {
        res.status(403).json({ error: 'Endereço do feed não permitido.', episodes: [] });
        return;
      }

      const xml = await fetchTextWithCap(meta.feedUrl, 3 * 1024 * 1024);
      const episodes = parsePodcastRss(xml, meta);
      if (episodes.length > 0) {
        podcastEpisodesCache.set(id, { expires: Date.now() + 15 * 60 * 1000, data: episodes });
      }
      res.json({ id, show: { id, title: meta.title, author: meta.author, artwork: meta.artwork }, episodes });
    } catch {
      res.status(502).json({
        error: 'Não foi possível carregar os episódios deste podcast agora.',
        episodes: [],
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Corto server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
