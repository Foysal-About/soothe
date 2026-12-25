import { Component, type ReactNode } from 'react'

/**
 * An error boundary for a part of the interface. A render error used to unmount the whole app (a blank screen that needed
 * a reload); now only this part disappears, is logged, and is put back a moment later. The 3D world keeps running throughout.
 * `fatal`: the outermost boundary, which offers a reload instead (only reached if the app shell itself fails).
 */
export class Safe extends Component<{ name: string; children: ReactNode; fatal?: boolean }, { err: boolean; gen: number }> {
  state = { err: false, gen: 0 }
  private tries = 0; private timer = 0
  static getDerivedStateFromError() { return { err: true } }
  componentDidCatch(e: unknown) {
    console.error(`[soothe] ${this.props.name} failed`, e)
    if (this.props.fatal || ++this.tries > 5) return // a part that keeps failing stays hidden rather than flickering
    this.timer = window.setTimeout(() => this.setState((s) => ({ err: false, gen: s.gen + 1 })), 1200)
    window.setTimeout(() => { this.tries = Math.max(0, this.tries - 1) }, 60000)
  }
  componentWillUnmount() { clearTimeout(this.timer) }
  render() {
    if (!this.state.err) return <div key={this.state.gen} className="contents">{this.props.children}</div>
    if (!this.props.fatal) return null
    return (
      <div role="alert" className="fixed inset-0 z-[90] flex items-center justify-center bg-[#cfe3ee] p-6">
        <div className="glass max-w-sm rounded-3xl p-6 text-center text-moss">
          <p className="font-serif text-xl">Something got tangled.</p>
          <p className="mt-1 text-sm text-moss/70">Your place is saved. A fresh start will set it right.</p>
          <button className="cta mt-4 w-full" onClick={() => location.reload()}>Start again</button>
        </div>
      </div>
    )
  }
}
