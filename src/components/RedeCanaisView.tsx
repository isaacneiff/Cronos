import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Globe, Search, Settings2 } from 'lucide-react';

const STORAGE_KEY = 'corto.externalStreaming.settings';

interface StreamingSettings {
  pageUrl: string;
  searchUrlTemplate: string;
}

const EMPTY_SETTINGS: StreamingSettings = {
  pageUrl: '',
  searchUrlTemplate: '',
};

function normalizeHttpUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function RedeCanaisView() {
  const [settings, setSettings] = useState<StreamingSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? { ...EMPTY_SETTINGS, ...JSON.parse(saved) } : EMPTY_SETTINGS;
    } catch {
      return EMPTY_SETTINGS;
    }
  });
  const [query, setQuery] = useState('');
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [urlError, setUrlError] = useState('');

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  }, [settings]);

  const configuredPageUrl = useMemo(
    () => normalizeHttpUrl(settings.pageUrl),
    [settings.pageUrl]
  );

  const handleOpenPage = () => {
    const safeUrl = normalizeHttpUrl(settings.pageUrl);
    if (!safeUrl) {
      setUrlError('Informe uma URL HTTP ou HTTPS válida nas configurações.');
      return;
    }
    setUrlError('');
    setActiveUrl(safeUrl);
  };

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanQuery = query.trim();
    const template = settings.searchUrlTemplate.trim();

    if (!cleanQuery) {
      handleOpenPage();
      return;
    }

    if (!template.includes('{query}')) {
      setUrlError('Configure um modelo de pesquisa contendo {query}.');
      return;
    }

    const generated = template.replaceAll('{query}', encodeURIComponent(cleanQuery));
    const safeUrl = normalizeHttpUrl(generated);
    if (!safeUrl) {
      setUrlError('O modelo de pesquisa não gerou uma URL HTTP ou HTTPS válida.');
      return;
    }

    setUrlError('');
    setActiveUrl(safeUrl);
  };

  const handleSaveSettings = () => {
    const safeUrl = normalizeHttpUrl(settings.pageUrl);
    if (settings.pageUrl.trim() && !safeUrl) {
      setUrlError('A URL da página deve começar com http:// ou https://.');
      return;
    }
    if (settings.searchUrlTemplate.trim() && !settings.searchUrlTemplate.includes('{query}')) {
      setUrlError('O modelo de pesquisa precisa conter o marcador {query}.');
      return;
    }
    setUrlError('');
    setSettingsOpen(false);
    if (safeUrl) setActiveUrl(safeUrl);
  };

  return (
    <section className="mx-auto w-full max-w-[1440px]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 pb-4">
        <div>
          <div className="flex items-center gap-2 text-[#969BA8]">
            <Globe className="h-4 w-4" />
            <span className="text-xs font-medium uppercase tracking-wider">Origem externa</span>
          </div>
          <h1 className="mt-1 font-display text-xl font-semibold text-[#F4F5F7]">
            Streaming
          </h1>
          <p className="mt-1 text-sm text-[#969BA8]">
            Configure manualmente o endereço do serviço que você utiliza.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSettingsOpen((open) => !open)}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#D1D5DB] hover:bg-[#222631]"
        >
          <Settings2 className="h-4 w-4" />
          Configurar origem
        </button>
      </div>

      {settingsOpen && (
        <div className="mt-4 rounded-xl border border-white/10 bg-[#13151A] p-4">
          <label className="block text-xs font-medium text-[#D1D5DB]" htmlFor="stream-page-url">
            URL da página inicial
          </label>
          <input
            id="stream-page-url"
            type="url"
            value={settings.pageUrl}
            onChange={(event) => setSettings((current) => ({ ...current, pageUrl: event.target.value }))}
            placeholder="https://seu-servico.example"
            className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-[#0C0D10] px-3 text-sm text-[#F4F5F7] outline-none placeholder:text-[#666C7A] focus:border-white/25"
            autoComplete="url"
          />
          <label className="mt-4 block text-xs font-medium text-[#D1D5DB]" htmlFor="stream-search-template">
            Modelo de URL de pesquisa (opcional)
          </label>
          <input
            id="stream-search-template"
            type="text"
            value={settings.searchUrlTemplate}
            onChange={(event) => setSettings((current) => ({ ...current, searchUrlTemplate: event.target.value }))}
            placeholder="https://seu-servico.example/search?q={query}"
            className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-[#0C0D10] px-3 text-sm text-[#F4F5F7] outline-none placeholder:text-[#666C7A] focus:border-white/25"
            autoComplete="off"
          />
          <p className="mt-2 text-xs leading-relaxed text-[#777E8C]">
            Use <code className="rounded bg-white/5 px-1 py-0.5">{'{query}'}</code> no ponto em que o termo pesquisado deve entrar. O endereço e o modelo ficam salvos somente neste navegador.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSaveSettings}
              className="min-h-[40px] rounded-lg bg-[#E5484D] px-4 text-xs font-semibold text-white hover:bg-[#EF5A5F]"
            >
              Salvar configuração
            </button>
            <button
              type="button"
              onClick={() => {
                setSettings(EMPTY_SETTINGS);
                setActiveUrl(null);
                setUrlError('');
              }}
              className="min-h-[40px] rounded-lg bg-[#20242D] px-4 text-xs font-medium text-[#D1D5DB] hover:bg-[#292F3A]"
            >
              Limpar
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSearch} className="mt-5 flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#666C7A]" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Pesquisar no serviço configurado..."
            className="h-11 w-full rounded-lg border border-white/10 bg-[#13151A] pl-10 pr-3 text-sm text-[#F4F5F7] outline-none placeholder:text-[#666C7A] focus:border-white/25"
          />
        </div>
        <button
          type="submit"
          disabled={!configuredPageUrl}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#20242D] px-5 text-sm font-medium text-white hover:bg-[#292F3A] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Search className="h-4 w-4" />
          Pesquisar
        </button>
      </form>

      {urlError && (
        <p role="alert" className="mt-3 rounded-lg border border-red-400/20 bg-red-400/5 px-3 py-2 text-xs text-red-300">
          {urlError}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#777E8C]">
          {activeUrl ? 'Página carregada abaixo, se a origem permitir incorporação.' : 'Nenhuma página configurada ou aberta.'}
        </p>
        {activeUrl && (
          <a
            href={activeUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#181B22] px-3 text-xs font-medium text-[#F4F5F7] hover:bg-[#222631]"
          >
            <ExternalLink className="h-4 w-4" />
            Abrir no site de origem
          </a>
        )}
      </div>

      <div className="mt-3 aspect-video min-h-[320px] w-full overflow-hidden rounded-xl border border-white/10 bg-black sm:min-h-[480px]">
        {activeUrl ? (
          <iframe
            key={activeUrl}
            src={activeUrl}
            title="Conteúdo do serviço externo configurado pelo usuário"
            className="h-full min-h-[320px] w-full border-0 sm:min-h-[480px]"
            allow="fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 text-center sm:min-h-[480px]">
            <Globe className="h-9 w-9 text-[#555D6B]" />
            <p className="mt-3 text-sm font-medium text-[#D1D5DB]">Configure a origem para começar</p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-[#777E8C]">
              Nenhum domínio é predefinido. Insira o endereço do serviço e, se desejar, o modelo de URL usado pela pesquisa dele.
            </p>
          </div>
        )}
      </div>

      <p className="mt-3 text-xs leading-relaxed text-[#777E8C]">
        Algumas origens bloqueiam iframe por políticas como CSP ou X-Frame-Options. Nesses casos, use “Abrir no site de origem”; o navegador não permite que esta página contorne essas restrições.
      </p>
    </section>
  );
}
