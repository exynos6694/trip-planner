import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * 화면을 그리다 오류가 나도 흰 화면으로 끝나지 않게 한다.
 * 일정은 서버(함께 쓰기)나 이 브라우저에 그대로 남아 있으므로, 다시 그리거나 새로고침하면 된다.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('화면 오류', error, info.componentStack);
  }

  // 다른 화면으로 옮기면 다시 시도한다
  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="grid h-dvh place-items-center p-6">
        <div className="card max-w-sm space-y-3 p-5 text-center">
          <p className="display text-lg">화면을 표시하지 못했어요</p>
          <p className="text-sm text-slate-500">일정은 지워지지 않았어요. 다시 시도해도 같으면 새로고침해 주세요.</p>
          <p className="break-all rounded-lg bg-slate-50 px-3 py-2 text-left font-mono text-[11px] text-slate-500 dark:bg-slate-800/60">{String(error.message || error).slice(0, 300)}</p>
          <div className="flex justify-center gap-2">
            <button className="btn-outline" onClick={() => this.setState({ error: null })}>
              다시 시도
            </button>
            <button
              className="btn-outline"
              onClick={() => {
                window.location.hash = '/';
                this.setState({ error: null });
              }}
            >
              홈으로
            </button>
            <button className="btn-primary" onClick={() => window.location.reload()}>
              새로고침
            </button>
          </div>
        </div>
      </div>
    );
  }
}
