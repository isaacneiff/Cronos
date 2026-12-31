// server/providers/redecanais.ts
import type {
  CatalogMovieItem,
  CatalogMovieDetail,
  CatalogProvider,
} from './archive';

const RC_BASE = 'https://redecanais.id';
const RC_ID_REGEX = /^[a-z0-9-]{3,120}$/;

export function isValidRcId(id: string): boolean {
  return RC_ID_REGEX.test(id);
}

function cleanText(raw: unknown, maxLen: number): string {
  const val = Array.isArray(raw) ? raw.join(', ') : String(raw || '');
  return val.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeRcQuery(raw: string): string {
  return raw.replace(/[()[\]{}"\\^~*?:!+\-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

const searchCache = new Map<string, { expires: number; data: CatalogMovieItem[] }>();
const detailCache = new Map<string, { expires: number; data: CatalogMovieDetail }>();

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'pt-BR,pt;q=0.9',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`RedeCanais HTTP ${res.status}`);
  return res.text();
}

export const redecanaisProvider: CatalogProvider = {
  id: 'redecanais' as CatalogProvider['id'],
  name: 'RedeCanais',

  async search(rawQuery: string, limit = 24): Promise<CatalogMovieItem[]> {
    const cleaned = sanitizeRcQuery(rawQuery);
    if (!cleaned) return [];

    const cacheKey = `${cleaned.toLowerCase()}::${limit}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) return cached.data;

    // Página de busca do RedeCanais
    const url = `${RC_BASE}/?s=${encodeURIComponent(cleaned)}`;
    const html = await fetchHtml(url);

    // Extração simples via regex (evita dependência de cheerio)
    const items: CatalogMovieItem[] = [];
    const cardRegex = /<a[^>]+href="([^"]+)"[^>]*>[\s\S]*?<img[^>]+src="([^"]+)"[^>]*>[\s\S]*?<h\d[^>]*>([^<]+)<\/h\d>/gi;
    let match;
    while ((match = cardRegex.exec(html)) !== null && items.length < limit) {
      const href = match[1];
      const poster = match[2];
      const title = cleanText(match[3], 200);
      if (!title || !href.includes('/')) continue;

      // id = slug da URL (ex: /filme/nome-do-filme-2024.html → nome-do-filme-2024)
      const slugMatch = href.match(/\/([a-z0-9-]+)\.html/i);
      const id = slugMatch ? slugMatch[1] : '';
      if (!isValidRcId(id)) continue;

      items.push({
        id,
        source: 'redecanais' as CatalogMovieItem['source'],
        title,
        creator: 'RedeCanais',
        year: '',
        description: '',
        thumbnail: poster.startsWith('http') ? poster : `${RC_BASE}${poster}`,
        duration: '',
        durationSeconds: 0,
        downloads: 0,
      });
    }

    if (items.length > 0) {
      searchCache.set(cacheKey, { expires: Date.now() + 10 * 60 * 1000, data: items });
    }
    return items;
  },

  async getDetails(id: string): Promise<CatalogMovieDetail> {
    if (!isValidRcId(id)) throw new Error('ID RedeCanais inválido');

    const cached = detailCache.get(id);
    if (cached && cached.expires > Date.now()) return cached.data;

    const url = `${RC_BASE}/${id}.html`;
    const html = await fetchHtml(url);

    // Título
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    const title = cleanText(titleMatch?.[1]?.replace(/\s*-\s*RedeCanais.*/i, ''), 200) || id;

    // Poster (og:image)
    const posterMatch = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
    const thumbnail = posterMatch?.[1] || '';

    // Descrição (og:description ou meta description)
    const descMatch = html.match(/<meta[^>]+(?:property="og:description"|name="description")[^>]+content="([^"]+)"/i);
    const description = cleanText(descMatch?.[1], 1200);

    // Ano (procura padrão 20xx no título ou descrição)
    const yearMatch = (title + ' ' + description).match(/\b(19|20)\d{2}\b/);
    const year = yearMatch?.[0] || '';

    // iframe do player: RedeCanais usa <iframe name="Player" src="...">
    const iframeMatch = html.match(/<iframe[^>]+name="Player"[^>]+src="([^"]+)"/i)
      || html.match(/<iframe[^>]+src="([^"]*player[^"]*)"/i);
    let embedUrl = iframeMatch?.[1] || '';
    if (embedUrl && !embedUrl.startsWith('http')) {
      embedUrl = `${RC_BASE}${embedUrl}`;
    }

    const detail: CatalogMovieDetail = {
      id,
      source: 'redecanais' as CatalogMovieItem['source'],
      title,
      creator: 'RedeCanais',
      year,
      description,
      thumbnail,
      duration: '',
      durationSeconds: 0,
      downloads: 0,
      streamUrl: null,          // não extrai link direto
      embedUrl,                 // iframe do player no site de origem
      streamFormat: 'embed',
      genres: [],
      language: 'pt-BR',
    };

    detailCache.set(id, { expires: Date.now() + 20 * 60 * 1000, data: detail });
    return detail;
  },
};