/**
 * The net under every page (D-193). If a page fails to draw, the rest of the
 * game stays up: the header still works, the league is saved, and there is a
 * way back. Without it one bug shows a friend a blank screen.
 */
import { Component, type ReactNode } from "react";

interface Props { children: ReactNode; /** Where we are: a new page gets a fresh start. */ at?: string; onMenu?: () => void }

export class Safety extends Component<Props, { err: Error | null }> {
  override state: { err: Error | null } = { err: null };
  static getDerivedStateFromError(e: unknown) { return { err: e instanceof Error ? e : new Error(String(e)) }; }
  override componentDidUpdate(prev: Props) { if (this.state.err && prev.at !== this.props.at) this.setState({ err: null }); }
  override render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    return (
      <div className="wrap section narrow" role="alert">
        <div className="board">
          <div className="px">Error on the play</div>
          <h2 style={{ marginTop: 6 }}>This page stopped working</h2>
          <p style={{ marginTop: 8 }}>Your league is safe: everything is saved as you go. Reload to carry on.</p>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => location.reload()}>Reload</button>
            {this.props.onMenu && <button className="btn" onClick={this.props.onMenu}>Main menu</button>}
          </div>
          <details style={{ marginTop: 14 }}><summary className="small">What went wrong</summary><p className="small mono" style={{ marginTop: 6, overflowWrap: "anywhere" }}>{err.message}</p></details>
        </div>
      </div>
    );
  }
}
