import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Globe, Play, Search, X } from 'lucide-react';
import type { RedeCanaisItem } from '../types';

interface RedeCanaisViewProps {
  onPlay: (item: RedeCanaisItem) => void;
}

interface DetailPayload {
  title: string;
  thumbnail: string;
  year: string;
  description: string;
  embedUrl: string;
  pageUrl: string;
}

export function RedeCanaisView({ onPlay }: RedeCanaisViewProps) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<RedeCanaisItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState('');

  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const runSearch = async (rawQuery: string) => {
    const clean = rawQuery.trim();
    if (!clean) return;
    setIsSearching(true);
    setError('');
    setDetail(null);
    try {
      const res = await fetch(`/api/redecanais/search?q=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as { items?: Array<Record<string, unknown>>; error?: string };
      if (!res.ok) throw new Error(data.error || 'Erro na busca.');
      const mapped: RedeCanaisItem[] = (data.items || []).map((it) => ({
        id: String(it.id || ''),
        title: String(it.title || ''),
        thumbnail: String(it.thumbnail || ''),
        year: String(it.year || ''),
        description: String(it.description || ''),
        embedUrl: '',
        pageUrl: `https://redecanais.id/${String(it.id || '')}.html`,
      }));
      setItems(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao buscar no RedeCanais.');
      setItems([]);
    } finally {
      setIsSearching(false);
    }
  };

  const openDetail = async (item: RedeCanaisItem) => {
    setLoadingDetail(true);
    setError('');
    try {
      const res = await fetch(`/api/redecanais/details?id=${encodeURIComponent(item.id)}`);
      const data = (await res.json()) as { detail?: Record<string, unknown>; error?: string };
      if (!res.ok || !data.detail) throw new Error(data.error || 'Detalhe não encontrado.');
      const d = data.detail;
      const payload: DetailPayload = {
        title: String(d.title || item.title),
        thumbnail: String(d.thumbnail || item.thumbnail),
        year: String(d.year || ''),
        description: String(d.description || ''),
        embedUrl: String(d.embedUrl || ''),
        pageUrl: item.pageUrl,
      };
      setDetail(payload);
      // Rola até o painel de detalhe
      window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao abrir detalhe.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(query);
  };

  const handlePlay = () => {
    if (!detail) return;
    onPlay({
      id: detail.pageUrl.split('/').pop()?.replace('.html', '') || '',
      title: detail.title,
      thumbnail: detail.thumbnail,
      year: detail.year,
      description: detail.description,
      embedUrl: detail.embedUrl,
      pageUrl: detail.pageUrl,
    });
  };

  return (
    <section className="mx-auto w-full max-w-[1440px]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 pb-4">
        <div>
          <div className="flex items-center gap-2 text-[#969BA8]">
            <Globe className="h-4 w-4" />
            <span className="text-xs font-medium uppercase tracking-wider">Catálogo externo</span>
          </div>
          <h1 className="mt-1 font-display text-xl font-semibold text-[#F4F5F7]">RedeCanais</h1>
          <p className="mt-1 text-sm text-[#969BA8]">
            Pesquise no catálogo do RedeCanais. A reprodução acontece no site de origem.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#666C7A]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar no RedeCanais..."
            className="h-11 w-full rounded-lg border border-white/10 bg-[#13151A] pl-10 pr-3 text-sm text-[#F4F5F7] outline-none placeholder:text-[#666C7A] focus:border-white/25"
          />
        </div>
        <button
          type="submit"
          disabled={isSearching}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#20242D] px-5 text-sm font-medium text-white hover:bg-[#292F3A] disabled:opacity-50"
        >
          <Search className="h-4 w-4" />
          {isSearching ? 'Buscando...' : 'Pesquisar'}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-red-400/20 bg-red-400/5 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}

      {items.length > 0 && !detail && (
        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openDetail(item)}
              className="group text-left"
            >
              <div className="aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#181B22] ring-1 ring-white/8">
                {item.thumbnail ? (
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#555D6B]">
                    <Globe className="h-8 w-8" />
                  </div>
                )}
              </div>
              <p className="mt-2 line-clamp-2 text-xs font-medium text-[#F4F5F7]">{item.title}</p>
            </button>
          ))}
        </div>
      )}

      {detail && (
        <div ref={detailRef} className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#F4F5F7]">{detail.title}</h2>
                {detail.year && <p className="mt-1 text-xs text-[#777E8C]">{detail.year}</p>}
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#181B22] text-[#969BA8] hover:bg-[#222631] hover:text-white"
                aria-label="Fechar detalhe"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detail.description && (
              <p className="mt-3 text-sm leading-relaxed text-[#969BA8]">{detail.description}</p>
            )}

            <div className="mt-4 aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black">
              {loadingDetail ? (
                <div className="flex h-full items-center justify-center text-xs text-[#969BA8]">
                  Carregando player...
                </div>
              ) : detail.embedUrl ? (
                <iframe
                  src={detail.embedUrl}
                  title={detail.title}
                  allow="fullscreen; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="h-full w-full border-0"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                  <Globe className="h-8 w-8 text-[#555D6B]" />
                  <p className="mt-2 text-xs text-[#969BA8]">
                    O player não pôde ser incorporado. Abra no site de origem.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handlePlay}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#E5484D] px-4 text-xs font-semibold text-white hover:bg-[#EF5A5F]"
              >
                <Play className="h-4 w-4" />
                Assistir no player do Cronos
              </button>
              <a
                href={detail.pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#181B22] px-3 text-xs font-medium text-[#F4F5F7] hover:bg-[#222631]"
              >
                <ExternalLink className="h-4 w-4" />
                Abrir no site de origem
              </a>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#777E8C]">
              A reprodução é feita no site de origem via iframe. Alguns players bloqueiam incorporação
              por CSP/X-Frame-Options; nesse caso use “Abrir no site de origem”.
            </p>
          </div>

          <aside className="min-w-0">
            {detail.thumbnail && (
              <img
                src={detail.thumbnail}
                alt={detail.title}
                referrerPolicy="no-referrer"
                className="w-full rounded-lg ring-1 ring-white/10"
              />
            )}
          </aside>
        </div>
      )}

      {items.length === 0 && !isSearching && !detail && !error && (
        <div className="mt-16 text-center">
          <Globe className="mx-auto h-8 w-8 text-[#666C7A]" />
          <p className="mt-3 text-sm font-medium text-[#D1D5DB]">Busque um título no RedeCanais</p>
          <p className="mt-1 text-xs text-[#666C7A]">
            Digite o nome de um filme ou série para ver os resultados do catálogo externo.
          </p>
        </div>
      )}
    </section>
  );
}