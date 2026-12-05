// Serves the admin console on loopback only. Run with: npm run admin:serve
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../admin-web/dist', import.meta.url)));
const host = '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const allowedHosts = new Set(['localhost:' + port, '127.0.0.1:' + port, 'localhost', '127.0.0.1']);
const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon'
};

function resolveRequest(pathname) {
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = path.resolve(root, relative);
    if (file !== root && !file.startsWith(root + path.sep)) return null;
    return file;
}

const server = createServer(async (request, response) => {
    try {
        if (!allowedHosts.has(String(request.headers.host || ''))) {
            response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end('Forbidden host');
            return;
        }
        const url = new URL(request.url || '/', 'http://' + host + ':' + port);
        const file = resolveRequest(decodeURIComponent(url.pathname));
        if (!file) {
            response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end('Forbidden');
            return;
        }
        const info = await stat(file).catch(() => null);
        if (!info || !info.isFile()) {
            response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end('Not found');
            return;
        }
        const body = await readFile(file);
        response.writeHead(200, {
            'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': body.length,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Content-Security-Policy': "frame-ancestors 'none'",
            'Cross-Origin-Resource-Policy': 'same-origin',
            'Referrer-Policy': 'no-referrer'
        });
        response.end(body);
    } catch (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Server error');
    }
});

server.listen(port, host, () => {
    console.log('MedTech Admin running at http://localhost:' + port);
    console.log('This server listens on loopback only. Press Ctrl+C to stop.');
});
