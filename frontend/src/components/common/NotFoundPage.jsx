// Shown for any address the site does not have (see utils/routes.js), for example /admin/dashbord.
export default function NotFoundPage() {
    return (
        <div className="min-h-dvh flex flex-col items-center justify-center gap-2.5 p-6 text-center bg-[color:var(--c-surface-2)] text-[color:var(--c-text)]" style={{ fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif" }}>
            <div className="text-[64px] font-extrabold text-[color:var(--c-accent)] leading-[1]">404</div>
            <h1 className="m-0 text-[22px]">Page not found</h1>
            <p className="m-0 text-[color:var(--c-muted)] max-w-[360px]">
                This address does not exist. Use the link below to go back to the dashboard.
            </p>
            <a
                href="/"
                className="mt-3.5 py-2.5 px-7 rounded-[999px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] font-bold no-underline"
            >
                Go to the dashboard
            </a>
        </div>
    );
}
