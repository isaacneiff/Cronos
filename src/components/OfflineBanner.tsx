import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 right-4 z-50 flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-[#181B22]/95 px-4 py-2.5 text-xs font-medium text-amber-200 shadow-xl backdrop-blur-md lg:bottom-5 lg:left-5 lg:right-auto"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Modo offline — Histórico e ajustes salvos continuam disponíveis.</span>
    </div>
  );
}
