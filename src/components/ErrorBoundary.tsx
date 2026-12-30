import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = 'Ocorreu um erro inesperado na aplicação.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed.error && parsed.error.includes('Quota exceeded')) {
        message = 'Limite diário de gravações/leituras do banco de dados atingido. Ele será renovado amanhã.';
      } else if (parsed.error && parsed.error.includes('permissions')) {
        message = 'Permissão recusada ao acessar os dados. Tente sair e entrar novamente com sua conta Google.';
      }
    } catch {
      if (error.message && error.message.length < 180) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught error:', error, info);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#0C0D10] p-6 text-[#F4F5F7]">
          <div className="w-full max-w-md border border-white/10 bg-[#13151A] p-8 text-center">
            <AlertTriangle className="mx-auto mb-4 h-9 w-9 text-[#E5484D]" />
            <h1 className="font-display text-xl font-semibold">Algo saiu do esperado</h1>
            <p className="mt-2 text-sm leading-relaxed text-[#969BA8]">{this.state.message}</p>
            <button
              onClick={this.handleReload}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#E5484D] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#EF5A5F]"
            >
              <RotateCcw className="h-4 w-4" />
              Recarregar página
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
