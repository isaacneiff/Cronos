import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  internetArchiveProvider,
  isValidArchiveId,
} from './server/providers/archiveProvider.ts';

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

function extractVideosFromYtInitialData(data: unknown): VideoResult[] {
  const results: VideoResult[] = [];
  const seen = new Set<string>();

  function readRuns(obj: unknown): string {
    if (!obj || typeof obj !== 'object') return '';
    const record = obj as Record<string, unknown>;
    if (typeof record.simpleText === 'string') return record.simpleText;
    if (Array.isArray(record.runs)) {
      return record.runs
        .map((r) => (r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string' ? (r as { text: string }).text : ''))
        .join('');
    }
    return '';
  }

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object' || results.length >= 24) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      const vr = obj.videoRenderer as Record<string, unknown>;
      const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
      if (VIDEO_ID_REGEX.test(videoId) && !seen.has(videoId)) {
        const title = readRuns(vr.title).trim();
        const channelName = (readRuns(vr.ownerText) || readRuns(vr.longBylineText) || 'Canal do YouTube').trim();
        const duration = readRuns(vr.lengthText).trim();
        const views = (readRuns(vr.shortViewCountText) || readRuns(vr.viewCountText)).trim();
        const publishedTime = readRuns(vr.publishedTimeText).trim();

        const thumbs =
          vr.thumbnail && typeof vr.thumbnail === 'object'
            ? (vr.thumbnail as { thumbnails?: Array<{ url?: string }> }).thumbnails
            : undefined;
        const bestThumb = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : undefined;

        if (title) {
          seen.add(videoId);
          results.push({
            videoId,
            title: title.slice(0, 200),
            channelName: channelName.slice(0, 120),
            thumbnail: safeThumbnailUrl(videoId, bestThumb),
            duration: duration.slice(0, 20) || 'Ao vivo',
            durationSeconds: parseDurationToSeconds(duration),
            views: views.slice(0, 40),
            publishedTime: publishedTime.slice(0, 40),
          });
        }
      }
      return;
    }

    for (const key of Object.keys(obj)) {
      if (key === 'contents' || key === 'twoColumnSearchResultsRenderer' || key === 'primaryContents' || key === 'sectionListRenderer' || key === 'itemSectionRenderer' || key === 'richGridRenderer' || key === 'richItemRenderer' || key === 'content') {
        walk(obj[key]);
      }
    }
  }

  walk(data);
  return results;
}

async function searchYouTubeHtml(query: string): Promise<VideoResult[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=pt&gl=BR`;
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
  return extractVideosFromYtInitialData(parsed);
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

  // Modular public-domain movie catalog routes (Internet Archive)
  app.get('/api/movies/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (rawQuery.length > 120) {
      res.status(400).json({ error: 'Termo de busca muito longo (máx. 120 caracteres).' });
      return;
    }
    try {
      const movies = await internetArchiveProvider.search(rawQuery, 24);
      res.json({
        provider: internetArchiveProvider.id,
        providerName: internetArchiveProvider.name,
        query: rawQuery,
        movies,
      });
    } catch {
      res.status(502).json({
        error: 'Não foi possível consultar o catálogo do Internet Archive agora. Tente novamente.',
        movies: [],
      });
    }
  });

  app.get('/api/movies/detail', async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!isValidArchiveId(id)) {
      res.status(400).json({ error: 'Identificador de filme inválido.' });
      return;
    }
    try {
      const movie = await internetArchiveProvider.getDetails(id);
      res.json({ movie });
    } catch {
      res.status(502).json({
        error: 'Não foi possível carregar os detalhes e o stream deste filme agora.',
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
      server: { middlewareMode: true },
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
