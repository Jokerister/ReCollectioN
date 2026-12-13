const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const host = '127.0.0.1';
const port = 52954;
const mime = new Map(Object.entries({
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
    '.fnt': 'application/xml', '.mp4': 'video/mp4', '.webm': 'video/webm',
    '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
}));

function findBase(folder) {
    const markers = ['data/index.json', 'ui/sprites.json', 'lib/live2dcubismcore.min.js', 'live2d/index.json'];
    return [path.join(folder, 'viewer', 'public'), path.join(folder, 'public'), folder]
        .find(candidate => markers.every(file => fs.existsSync(path.join(candidate, file))));
}

function rangeFor(header, size) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(header);
    if (!match || !size || (!match[1] && !match[2])) return null;
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end ? { start, end } : null;
}

async function serve(request, response, roots) {
    if (request.headers.host !== `${host}:${port}`) return response.writeHead(400).end();
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    }
    let pathname;
    try { pathname = decodeURIComponent(request.url.split('?')[0]); }
    catch { return response.writeHead(400).end(); }
    if (!pathname.startsWith('/') || pathname.includes('\\') || pathname.includes(':') ||
        pathname.includes('\0') || pathname.split('/').some(part => part === '..' || part.startsWith('.'))) {
        return response.writeHead(400).end();
    }
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    for (const root of roots) {
        let file, stat;
        try {
            file = await fs.promises.realpath(path.join(root, relative));
            const fromRoot = path.relative(root, file);
            if (fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) continue;
            stat = await fs.promises.stat(file);
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
            throw error;
        }
        if (!stat.isFile()) continue;
        const headers = {
            'Content-Type': mime.get(path.extname(file).toLowerCase()) || 'application/octet-stream',
            'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes', 'Content-Length': stat.size,
        };
        const range = request.headers.range && rangeFor(request.headers.range, stat.size);
        if (request.headers.range && !range) {
            return response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
        }
        if (range) {
            headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stat.size}`;
            headers['Content-Length'] = range.end - range.start + 1;
        }
        response.writeHead(range ? 206 : 200, headers);
        if (request.method === 'HEAD') return response.end();
        const stream = fs.createReadStream(file, range || undefined);
        stream.on('error', () => response.destroy());
        response.on('close', () => stream.destroy());
        return stream.pipe(response);
    }
    response.writeHead(404).end('File not found');
}

const selection = (process.env.RECOLLECTION_BASE || '').trim().replace(/^"(.*)"$/, '$1');
const base = selection && findBase(selection);
if (!base) {
    console.error('Base game not found. Enter the extracted game folder or its viewer/public folder.');
    process.exitCode = 1;
} else {
    const roots = [path.join(__dirname, 'viewer', 'dist'), path.join(__dirname, 'Update'), base]
        .map(folder => fs.realpathSync(folder));
    const server = http.createServer((request, response) => {
        serve(request, response, roots).catch(error => {
            console.error(error.message);
            if (!response.headersSent) response.writeHead(500).end();
            else response.destroy();
        });
    });
    server.on('error', error => {
        console.error(`Could not open http://${host}:${port}/: ${error.message}`);
        process.exitCode = 1;
    });
    server.listen(port, host, () => {
        const url = `http://${host}:${port}/`;
        console.log(`Open ${url} in your browser. Keep this window open while playing.`);
        if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
            spawn('cmd.exe', ['/d', '/c', 'start', '""', url], { stdio: 'ignore', windowsHide: true })
                .on('error', () => console.log(`Open ${url} manually.`));
        }
    });
}
