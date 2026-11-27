import { Component, ErrorInfo, ReactNode } from 'react';
import { Translation } from 'react-i18next';

interface Props {
    children: ReactNode;
    fallback?: ReactNode;
}

interface State {
    hasError: boolean;
    error?: Error;
}

/**
 * React Error Boundary — catches render-time errors and logs them to the console.
 * Shows a friendly "Something went wrong" UI instead of a white crash screen,
 * in the app's theme (token classes, so it is readable in light and in dark).
 */
export class ErrorBoundary extends Component<Props, State> {
    public state: State = { hasError: false };

    public static getDerivedStateFromError(error: Error): State {
        return { hasError: true, error };
    }

    public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error('[FinCalix] ErrorBoundary caught:', error, errorInfo.componentStack);
    }

    private handleRestart = () => {
        // Clear state to try re-mounting
        this.setState({ hasError: false, error: undefined });
    };

    public render() {
        if (this.state.hasError) {
            if (this.props.fallback) return this.props.fallback;

            return (
                <Translation>
                    {(t) => (
                        <div className="bg-background text-foreground flex items-center justify-center p-6" style={{ minHeight: '100dvh' }}>
                            <div className="bg-card border border-border rounded-2xl w-full text-center" style={{ padding: '32px 24px', maxWidth: '360px' }}>
                                <div style={{ fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
                                <h2 className="text-foreground font-bold" style={{ fontSize: '18px', marginBottom: '8px' }}>
                                    {t('error.title')}
                                </h2>
                                <p className="text-muted-foreground" style={{ fontSize: '14px', lineHeight: '1.6', marginBottom: '24px' }}>
                                    {t('error.description')}
                                </p>
                                <button
                                    type="button"
                                    onClick={this.handleRestart}
                                    className="w-full rounded-xl bg-success text-success-foreground font-semibold"
                                    style={{ padding: '14px', fontSize: '15px', marginBottom: '12px' }}
                                >
                                    {t('error.tryAgain')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => window.location.reload()}
                                    className="w-full rounded-xl border border-border text-foreground"
                                    style={{ padding: '14px', fontSize: '15px' }}
                                >
                                    {t('error.restartApp')}
                                </button>
                                {this.state.error && (
                                    <p className="text-muted-foreground break-words" style={{ fontSize: '11px', marginTop: '16px' }}>
                                        {this.state.error.message}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}
                </Translation>
            );
        }

        return this.props.children;
    }
}
