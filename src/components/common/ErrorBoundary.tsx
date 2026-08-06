import { Component, type ErrorInfo, type ReactNode } from 'react'

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error('ReviewGuard UI error', error.name, info.componentStack)
  }
  render() {
    if (this.state.failed) return <main className="page empty error-state"><h1>Something went wrong</h1><p>The page could not be displayed safely. Reload to try again.</p><button className="button" onClick={() => window.location.reload()}>Reload application</button></main>
    return this.props.children
  }
}
