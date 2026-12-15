import { Component, Suspense } from 'react';
import { pageClass } from '../../utils/layout';

// Pages are loaded the first time they are opened (React.lazy). While the file arrives an empty page area is shown.
// If it cannot be loaded (the server was updated and the old file is gone, or the network dropped) the person gets a
// Reload button instead of a blank screen.
// The placeholder is an empty page area (same spacing, no text), so the layout does not jump and no "Loading..." flashes.
export function PageLoading({ isCollapsed = false }) {
    return <div className={pageClass(isCollapsed)} aria-busy="true" />;
}

class Boundary extends Component {
    constructor(props) {
        super(props);
        this.state = { failed: false };
    }

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error) {
        console.error('Page failed to load or draw:', error);
    }

    componentDidUpdate(prev) {
        // moving to another page gives it a fresh chance
        if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <div className={pageClass(this.props.isCollapsed)} role="alert">
                <h2 className="mb-3">This page could not be loaded</h2>
                <p className="text-[color:var(--c-muted)] mb-4">The app may have been updated or the connection dropped. Reload to get the latest version.</p>
                <button type="button" onClick={() => window.location.reload()} className="py-2.5 px-7 rounded-[8px] border-none cursor-pointer font-bold bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] hover:bg-[color:var(--c-accent-hover)]">Reload</button>
            </div>
        );
    }
}

// resetKey: the current page name, so a failed page does not block the next one
export default function PageBoundary({ resetKey, isCollapsed, children }) {
    return (
        <Boundary resetKey={resetKey} isCollapsed={isCollapsed}>
            <Suspense fallback={<PageLoading isCollapsed={isCollapsed} />}>{children}</Suspense>
        </Boundary>
    );
}
