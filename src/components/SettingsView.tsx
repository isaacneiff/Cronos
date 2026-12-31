import { ShieldCheck, Info } from 'lucide-react';
import type { SkipCategory, UserPreferences } from '../types';
import { ALL_SKIP_CATEGORIES, SKIP_CATEGORY_META } from '../types';
import { formatSavedDuration } from '../lib/validation';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  preferences: UserPreferences;
  onUpdate: (next: Partial<UserPreferences>) => void;
}

export function SettingsView({ preferences, onUpdate }: SettingsViewProps) {
  const toggleCategory = (cat: SkipCategory) => {
    const exists = preferences.skipCategories.includes(cat);
    const next = exists
      ? preferences.skipCategories.filter((c) => c !== cat)
      : [...preferences.skipCategories, cat];
    onUpdate({ skipCategories: next });
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F4F5F7]">
          Ajustes de pulos e reprodução
        </h1>
        <p className="mt-1 text-sm text-[#969BA8]">
          Escolha quais tipos de anúncio ou interrupção devem ser pulados automaticamente.
        </p>
      </div>

      {/* Install App outside browser */}
      <div className="mt-6">
        <PWAInstallButton variant="settings" />
      </div>

      {/* Real Stats Summary */}
      <div className="grid grid-cols-2 gap-6 border-b border-white/10 py-6 sm:grid-cols-3">
        <div>
          <p className="text-xs text-[#969BA8]">Tempo economizado</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">
            {formatSavedDuration(preferences.totalSecondsSkipped)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#969BA8]">Trechos pulados</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">
            {preferences.totalSegmentsSkipped}
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <p className="text-xs text-[#969BA8]">Categorias ativas</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">
            {preferences.skipCategories.length}/{ALL_SKIP_CATEGORIES.length}
          </p>
        </div>
      </div>

      {/* Core Toggles */}
      <div className="divide-y divide-white/8 border-b border-white/10">
        <label className="flex cursor-pointer items-center justify-between gap-4 py-5">
          <div>
            <p className="text-sm font-medium text-[#F4F5F7]">Pular trechos automaticamente</p>
            <p className="mt-0.5 text-xs text-[#969BA8]">
              Avança sem clique quando o vídeo entra em um trecho catalogado pelo SponsorBlock ou criado por você.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.autoSkipEnabled}
            onChange={(e) => onUpdate({ autoSkipEnabled: e.target.checked })}
            className="h-4 w-4 accent-[#E5484D]"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-4 py-5">
          <div>
            <p className="text-sm font-medium text-[#F4F5F7]">
              Modo privacidade (youtube-nocookie.com)
            </p>
            <p className="mt-0.5 text-xs text-[#969BA8]">
              Reduz cookies e anúncios personalizados durante a reprodução incorporada.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.privacyEmbed}
            onChange={(e) => onUpdate({ privacyEmbed: e.target.checked })}
            className="h-4 w-4 accent-[#E5484D]"
          />
        </label>

        <div className="flex items-center justify-between gap-4 py-5">
          <div>
            <p className="text-sm font-medium text-[#F4F5F7]">Velocidade padrão</p>
            <p className="mt-0.5 text-xs text-[#969BA8]">
              Aplicada automaticamente ao abrir um novo vídeo.
            </p>
          </div>
          <select
            value={preferences.playbackRate}
            onChange={(e) => onUpdate({ playbackRate: Number(e.target.value) })}
            className="h-9 rounded-lg border border-white/10 bg-[#13151A] px-3 font-mono text-xs text-[#F4F5F7] outline-none tabular-nums"
          >
            {[0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Category Switches */}
      <div className="mt-6">
        <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
          Categorias do SponsorBlock
        </h2>
        <div className="mt-3 divide-y divide-white/8 border-t border-white/8">
          {ALL_SKIP_CATEGORIES.map((cat) => {
            const meta = SKIP_CATEGORY_META[cat];
            const checked = preferences.skipCategories.includes(cat);
            return (
              <label
                key={cat}
                className="flex cursor-pointer items-center justify-between gap-4 py-3.5"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: meta.color }}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-medium text-[#F4F5F7]">{meta.label}</p>
                    <p className="text-xs text-[#969BA8]">{meta.description}</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleCategory(cat)}
                  className="h-4 w-4 accent-[#E5484D]"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* Transparency Note */}
      <div className="mt-8 rounded-lg border border-white/10 bg-[#13151A] p-4">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#969BA8]" />
          <div className="space-y-1.5 text-xs leading-relaxed text-[#969BA8]">
            <p className="font-medium text-[#E5E7EB]">
              Sobre propagandas dentro do player incorporado
            </p>
            <p>
              Este app integra o banco público do SponsorBlock para detectar e pular automaticamente trechos patrocinados, autopromoções, intros, outros e pedidos de like dentro dos vídeos, além de reproduzir via youtube-nocookie.com para reduzir rastreamento.
            </p>
            <p>
              Por limitações de segurança dos navegadores (sandbox de iframe entre domínios), nenhum site consegue interceptar anúncios pré-roll nativos servidos diretamente pelo YouTube sem uma extensão de navegador ou assinatura YouTube Premium.
            </p>
          </div>
        </div>
      </div>

      {/* Keyboard Shortcuts */}
      <div className="mt-8 border-t border-white/10 pt-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#969BA8]" />
          <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
            Atalhos de teclado
          </h2>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['/', 'Focar barra de busca'],
            ['Espaço / K', 'Pausar ou reproduzir'],
            ['J', 'Voltar 10 segundos'],
            ['L', 'Avançar 10 segundos'],
            ['S', 'Pular trecho atual/próximo'],
          ].map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between gap-2 py-1">
              <span className="text-[#969BA8]">{desc}</span>
              <kbd className="rounded border border-white/15 bg-[#181B22] px-1.5 py-0.5 font-mono text-[11px] text-[#F4F5F7]">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
