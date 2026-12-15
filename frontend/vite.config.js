import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Where the backend runs (only used by the dev server and `vite preview`)
const backend = process.env.BACKEND_URL || 'http://localhost:3000';

export default defineConfig(({ command }) => ({
    plugins: [react(), tailwindcss()],

    // Development: the browser connects to the backend WebSocket directly (no proxy in between).
    // Production: the backend serves the UI itself, so the page's own host is used ('' = same host).
    define: {
        __WS_BASE__: JSON.stringify(command === 'serve' ? backend.replace(/^http/, 'ws') : ''),
    },

    server: {
        host: true,         // listen on the network too, so a friend can open http://<your IP>:5173
        port: 5173,
        strictPort: true,   // never move to 5174: the e-mailed reset link (APP_URL) and the bookmarks point to http://localhost:5173
        // In development the UI talks to the backend through these proxies,
        // so the frontend code keeps using relative URLs (/api/..., /socket).
        proxy: {
            '/api': { target: backend, xfwd: true },   // xfwd: the backend sees the real visitor IP
            '/socket': { target: backend, ws: true },
        },
    },

    build: {
        outDir: 'dist',          // the backend serves frontend/dist
        emptyOutDir: true,
        chunkSizeWarningLimit: 600,   // a bigger file means something heavy slipped back into the first download
        rollupOptions: {
            output: {
                // React in its own file: it rarely changes, so browsers keep it cached across app updates.
                // The map (leaflet), topology (@xyflow) and spreadsheet reader (xlsx) stay with the page that uses them.
                manualChunks(id) {
                    if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
                },
            },
        },
    },
}));
