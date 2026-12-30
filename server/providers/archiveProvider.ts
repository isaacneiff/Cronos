export interface CatalogMovieItem {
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

export interface CatalogMovieDetail extends CatalogMovieItem {
  streamUrl: string | null;
  embedUrl: string;
  streamFormat: 'mp4' | 'webm' | 'embed';
  genres: string[];
  language: string;
}

export interface CatalogProvider {
  readonly id: 'archive';
  readonly name: string;
  search(query: string, limit?: number): Promise<CatalogMovieItem[]>;
  getDetails(id: string): Promise<CatalogMovieDetail>;
}

const ARCHIVE_ID_REGEX = /^[a-zA-Z0-9._-]{3,120}$/;

export function isValidArchiveId(id: string): boolean {
  return ARCHIVE_ID_REGEX.test(id) && !id.includes('..');
}

function parseRuntimeToSeconds(raw: unknown): { label: string; seconds: number } {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const s = Math.floor(raw);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return {
      seconds: s,
      label: h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(rem).padStart(2, '0')}`,
    };
  }
  const str = Array.isArray(raw) ? String(raw[0] || '') : String(raw || '').trim();
  if (!str) return { label: '', seconds: 0 };

  if (/^\d+(\.\d+)?$/.test(str)) {
    const sec = Math.floor(Number.parseFloat(str));
    if (sec > 0) {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return {
        seconds: sec,
        label: h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}min`,
      };
    }
  }

  const colonParts = str.split(':').map((p) => Number.parseInt(p, 10));
  if (colonParts.length >= 2 && colonParts.every((n) => Number.isFinite(n) && n >= 0)) {
    const sec =
      colonParts.length === 3
        ? colonParts[0] * 3600 + colonParts[1] * 60 + colonParts[2]
        : colonParts[0] * 60 + colonParts[1];
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return {
      seconds: sec,
      label: h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}min`,
    };
  }

  const minMatch = str.match(/(\d+)\s*(min|m)/i);
  if (minMatch) {
    const m = Number.parseInt(minMatch[1], 10);
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return {
      seconds: m * 60,
      label: h > 0 ? `${h}h ${String(rem).padStart(2, '0')}m` : `${m}min`,
    };
  }

  return { label: str.slice(0, 20), seconds: 0 };
}

function cleanText(raw: unknown, maxLen: number): string {
  const val = Array.isArray(raw) ? raw.join(', ') : String(raw || '');
  return val
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeArchiveQuery(raw: string): string {
  // Strip Lucene control characters so user queries cannot break or inject search syntax
  return raw
    .replace(/[()[\]{}"\\^~*?:!+\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

const searchCache = new Map<string, { expires: number; data: CatalogMovieItem[] }>();
const detailCache = new Map<string, { expires: number; data: CatalogMovieDetail }>();

/**
 * Official public Internet Archive catalog provider.
 * Uses only documented public JSON endpoints on archive.org.
 */
export const internetArchiveProvider: CatalogProvider = {
  id: 'archive',
  name: 'Internet Archive',

  async search(rawQuery: string, limit = 24): Promise<CatalogMovieItem[]> {
    const safeLimit = Math.min(36, Math.max(1, Math.floor(limit)));
    const cleaned = sanitizeArchiveQuery(rawQuery);
    const cacheKey = `${cleaned.toLowerCase()}::${safeLimit}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return cached.data;
    }

    const baseFilter = 'mediatype:movies AND (collection:feature_films OR collection:classic_cartoons OR collection:moviesandfilms OR collection:sci-fi_horror)';
    const luceneQuery = cleaned
      ? `(${baseFilter}) AND (title:(${cleaned}) OR description:(${cleaned}) OR subject:(${cleaned}))`
      : `(${baseFilter})`;

    const params = new URLSearchParams({
      q: luceneQuery,
      output: 'json',
      rows: String(safeLimit),
      page: '1',
    });
    params.append('fl[]', 'identifier');
    params.append('fl[]', 'title');
    params.append('fl[]', 'creator');
    params.append('fl[]', 'year');
    params.append('fl[]', 'description');
    params.append('fl[]', 'runtime');
    params.append('fl[]', 'downloads');
    params.append('sort[]', 'downloads desc');

    const url = `https://archive.org/advancedsearch.php?${params.toString()}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'CortoWebApp/1.0',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Internet Archive HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      response?: { docs?: Array<Record<string, unknown>> };
    };
    const docs = payload.response?.docs || [];
    const results: CatalogMovieItem[] = [];

    for (const doc of docs) {
      const id = typeof doc.identifier === 'string' ? doc.identifier : '';
      if (!isValidArchiveId(id)) continue;
      const title = cleanText(doc.title, 200);
      if (!title) continue;
      const runtime = parseRuntimeToSeconds(doc.runtime);
      results.push({
        id,
        source: 'archive',
        title,
        creator: cleanText(doc.creator, 120) || 'Domínio Público',
        year: cleanText(doc.year, 12),
        description: cleanText(doc.description, 400),
        thumbnail: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        duration: runtime.label,
        durationSeconds: runtime.seconds,
        downloads: typeof doc.downloads === 'number' ? doc.downloads : 0,
      });
    }

    if (results.length > 0) {
      searchCache.set(cacheKey, { expires: Date.now() + 10 * 60 * 1000, data: results });
    }
    return results;
  },

  async getDetails(id: string): Promise<CatalogMovieDetail> {
    if (!isValidArchiveId(id)) {
      throw new Error('Identificador inválido.');
    }

    const cached = detailCache.get(id);
    if (cached && cached.expires > Date.now()) {
      return cached.data;
    }

    const url = `https://archive.org/metadata/${encodeURIComponent(id)}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'CortoWebApp/1.0',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Internet Archive metadata HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      metadata?: Record<string, unknown>;
      files?: Array<{ name?: string; format?: string; size?: string; length?: string }>;
    };

    const meta = payload.metadata || {};
    const files = Array.isArray(payload.files) ? payload.files : [];

    // Pick best browser-playable MP4/WebM stream (prefer h.264 / MPEG4 / mp4)
    const videoFiles = files
      .filter((f) => typeof f.name === 'string' && !f.name.includes('..'))
      .filter((f) => {
        const lower = (f.name || '').toLowerCase();
        return lower.endsWith('.mp4') || lower.endsWith('.webm');
      })
      .sort((a, b) => {
        const score = (f: { name?: string; format?: string }) => {
          const fmt = (f.format || '').toLowerCase();
          const name = (f.name || '').toLowerCase();
          let s = 0;
          if (name.endsWith('.mp4')) s += 20;
          if (fmt.includes('h.264') || fmt.includes('mpeg4')) s += 15;
          if (name.includes('512kb')) s -= 5;
          if (name.includes('ia')) s += 3;
          return s;
        };
        return score(b) - score(a);
      });

    let streamUrl: string | null = null;
    let streamFormat: 'mp4' | 'webm' | 'embed' = 'embed';
    let runtime = parseRuntimeToSeconds(meta.runtime);

    if (videoFiles.length > 0 && videoFiles[0].name) {
      const encodedName = videoFiles[0].name
        .split('/')
        .map((part) => encodeURIComponent(part))
        .join('/');
      streamUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodedName}`;
      streamFormat = videoFiles[0].name.toLowerCase().endsWith('.webm') ? 'webm' : 'mp4';
      if (!runtime.seconds && videoFiles[0].length) {
        runtime = parseRuntimeToSeconds(videoFiles[0].length);
      }
    }

    const rawSubjects = meta.subject;
    const genres = (Array.isArray(rawSubjects) ? rawSubjects : typeof rawSubjects === 'string' ? rawSubjects.split(/[;,]/) : [])
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 5);

    const detail: CatalogMovieDetail = {
      id,
      source: 'archive',
      title: cleanText(meta.title, 200) || id,
      creator: cleanText(meta.creator, 120) || 'Domínio Público',
      year: cleanText(meta.year || meta.date, 12),
      description: cleanText(meta.description, 1200),
      thumbnail: `https://archive.org/services/img/${encodeURIComponent(id)}`,
      duration: runtime.label,
      durationSeconds: runtime.seconds,
      downloads: typeof meta.downloads === 'number' ? meta.downloads : 0,
      streamUrl,
      embedUrl: `https://archive.org/embed/${encodeURIComponent(id)}`,
      streamFormat,
      genres,
      language: cleanText(meta.language, 40),
    };

    detailCache.set(id, { expires: Date.now() + 20 * 60 * 1000, data: detail });
    return detail;
  },
};
