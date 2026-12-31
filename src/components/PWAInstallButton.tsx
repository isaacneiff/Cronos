import { useState } from 'react';
import { Download, Share2, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'compact' | 'settings';
}

export function PWAInstallButton({ variant = 'sidebar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'settings') {
      return (
        <div className="flex items-center gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>O CronosMusic já está aberto como aplicativo instalado neste dispositivo.</span>
        </div>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const renderModal = () => {
    if (!showGuide) return null;
    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center"
        onClick={() => setShowGuide(false)}
      >
        <div
          className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-white/10 bg-[#13151A] p-5 shadow-2xl sm:p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-[#F4F5F7]">
                Instalar o CronosMusic no dispositivo
              </h3>
              <p className="mt-1 text-xs text-[#969BA8]">
                Abra o player em tela própria, fora do navegador, com acesso direto na tela inicial.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              aria-label="Fechar instruções"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#969BA8] hover:bg-white/8 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {isIOS ? (
            <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-[#D1D5DB]">
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">1.</span>
                <span>
                  Toque no botão <Share2 className="mx-0.5 inline h-3.5 w-3.5 text-white" />{' '}
                  <strong>Compartilhar</strong> na barra do Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">2.</span>
                <span>
                  Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">3.</span>
                <span>Confirme em <strong>Adicionar</strong> e abra o ícone CronosMusic fora do Safari.</span>
              </li>
            </ol>
          ) : isAndroid ? (
            <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-[#D1D5DB]">
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">1.</span>
                <span>Toque no menu <strong>⋮</strong> do Chrome no canto superior direito.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">2.</span>
                <span>
                  Selecione <strong>Instalar aplicativo</strong> ou{' '}
                  <strong>Adicionar à tela inicial</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">3.</span>
                <span>
                  Depois você também pode compartilhar qualquer link direto do YouTube para abrir no CronosMusic.
                </span>
              </li>
            </ol>
          ) : (
            <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-[#D1D5DB]">
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">1.</span>
                <span>
                  Clique no ícone de instalação na barra de endereços do Chrome/Edge ou no menu do navegador.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[#E5484D]">2.</span>
                <span>
                  No celular, abra este link pelo Chrome (Android) ou Safari (iPhone) para instalar na tela inicial.
                </span>
              </li>
            </ol>
          )}

          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="mt-5 h-11 w-full rounded-xl bg-[#1E222B] text-xs font-medium text-white transition-colors hover:bg-[#272C37]"
          >
            Entendi
          </button>
        </div>
      </div>
    );
  };

  if (variant === 'compact') {
    if (!isInstallable && !isIOS && !isAndroid) return null;
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          aria-label="Instalar aplicativo"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#181B22] text-[#F4F5F7] transition-colors hover:bg-[#222631] lg:hidden shrink-0"
        >
          <Download className="h-4 w-4" />
        </button>
        {renderModal()}
      </>
    );
  }

  if (variant === 'settings') {
    return (
      <>
        <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#13151A] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#E5484D]" />
            <div>
              <p className="text-sm font-medium text-[#F4F5F7]">
                Usar o CronosMusic fora do navegador
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#969BA8]">
                Instale na tela inicial do celular ou computador. No Android, você também pode compartilhar vídeos direto do app do YouTube para abrir aqui.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {isInstallable ? 'Instalar app' : 'Como instalar'}
          </button>
        </div>
        {renderModal()}
      </>
    );
  }

  // Sidebar variant (only renders prominently if installable or on mobile browsers)
  if (!isInstallable && !isIOS && !isAndroid) return null;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#181B22] px-3 py-2.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5 text-[#E5484D]" />
        {isInstallable ? 'Instalar app' : 'Adicionar à tela inicial'}
      </button>
      {renderModal()}
    </>
  );
}
