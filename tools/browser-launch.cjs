const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { spawn, execFileSync } = require('node:child_process');

const HOST = '127.0.0.1';
const DEFAULT_PORT = 52954;
const BASE_FILE = path.join(__dirname, '.recollection-base.txt');
const BASE_MARKERS = ['data/index.json', 'ui/sprites.json', 'lib/live2dcubismcore.min.js', 'live2d/index.json'];
const MIME = new Map(Object.entries({
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
    '.fnt': 'application/xml', '.mp4': 'video/mp4', '.webm': 'video/webm',
    '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
}));
const IMMUTABLE_PREFIXES = ['/bg/', '/pic/', '/se/', '/voice/', '/bgm/', '/movie/', '/movie-hd/', '/live2d/', '/ui/',
    '/gallery/', '/clut/', '/bgfx/', '/fx/', '/lib/', '/fonts/'];

function parseArgs(argv) {
    let base = null, port = DEFAULT_PORT;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--base' && argv[i + 1]) base = argv[++i];
        else if (a.startsWith('--base=')) base = a.slice(7);
        else if (a === '--port' && argv[i + 1]) port = Number(argv[++i]) || DEFAULT_PORT;
        else if (a.startsWith('--port=')) port = Number(a.slice(7)) || DEFAULT_PORT;
    }
    return {
        baseArg: base,
        port,
        forceInstall: argv.includes('--install'),
        installHd: argv.includes('--hd'),
        noOpen: argv.includes('--no-open'),
        appMode: argv.includes('--app') || process.env.SteamDeck === '1' || Boolean(process.env.GAMESCOPE_WAYLAND_DISPLAY),
    };
}

function validPublicDir(dir) {
    return Boolean(dir) && BASE_MARKERS.every(file => fs.existsSync(path.join(dir, file)));
}

function normalizeUserPath(raw) {
    if (!raw || typeof raw !== 'string') return null;
    let s = raw.trim();
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
        s = s.slice(1, -1);
    } else if (process.platform !== 'win32') {
        // Terminal drag-and-drop on macOS/Linux escapes spaces and special characters with backslashes.
        s = s.replace(/\\(.)/g, '$1');
    }
    if (s === '~') s = os.homedir();
    else if (s.startsWith('~/') || (process.platform === 'win32' && s.startsWith('~\\'))) {
        s = path.join(os.homedir(), s.slice(2));
    }
    return s ? path.resolve(s) : null;
}

function findBase(folder) {
    const clean = normalizeUserPath(folder);
    if (!clean || !fs.existsSync(clean) || !fs.statSync(clean).isDirectory()) return null;
    const layouts = dir => [path.join(dir, 'viewer', 'public'), path.join(dir, 'public'), dir];
    const direct = layouts(clean).find(validPublicDir);
    if (direct) return direct;
    try {
        for (const entry of fs.readdirSync(clean, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const nested = layouts(path.join(clean, entry.name)).find(validPublicDir);
            if (nested) return nested;
        }
    } catch { /* ignore unreadable subdirs */ }
    return null;
}

function saveBasePath(dir) {
    try { fs.writeFileSync(BASE_FILE, dir + '\n', 'utf8'); } catch { /* read-only folder */ }
}

function loadSavedBase() {
    try {
        const saved = fs.readFileSync(BASE_FILE, 'utf8').trim();
        return saved ? findBase(saved) : null;
    } catch { return null; }
}

function resolveExistingBase(baseArg) {
    for (const candidate of [baseArg, process.env.RECOLLECTION_BASE]) {
        if (candidate && candidate.trim()) {
            const hit = findBase(candidate);
            if (hit) { saveBasePath(hit); return hit; }
        }
    }
    const saved = loadSavedBase();
    if (saved) return saved;
    for (const local of [
        path.join(__dirname, 'base'),
        path.join(__dirname, 'viewer', 'public'),
        path.join(__dirname, '..', 'viewer', 'public'),
        path.join(__dirname, '..', 'base'),
    ]) {
        const hit = findBase(local);
        if (hit) return hit;
    }
    return null;
}

function commandExists(cmd) {
    const tool = process.platform === 'win32' ? 'where.exe' : 'which';
    try { execFileSync(tool, [cmd], { stdio: 'ignore' }); return cmd; }
    catch { return null; }
}

function findSevenZip() {
    const candidates = process.platform === 'win32'
        ? ['7z.exe', '7za.exe', path.join(process.env.ProgramFiles || 'C:\\Program Files', '7-Zip', '7z.exe')]
        : ['7zz', '7z', '7za', '/opt/homebrew/bin/7zz', '/opt/homebrew/bin/7z', '/usr/local/bin/7zz', '/usr/local/bin/7z'];
    for (const c of candidates) {
        if (path.isAbsolute(c)) { if (fs.existsSync(c)) return c; }
        else if (commandExists(c)) return c;
    }
    return null;
}

function loadBaseManifest() {
    for (const p of [path.join(__dirname, 'base.json'), path.join(__dirname, '..', 'release', 'base.json')]) {
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    throw new Error('Missing base.json release manifest.');
}

function sha256File(file) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(file);
        stream.on('data', chunk => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

function openHttpsRange(urlStr, offset, expectedSize, hops = 0, allowArchive = false) {
    if (hops > 6) return Promise.reject(new Error('Too many redirects during download.'));
    const u = new URL(urlStr);
    const allowedHost = u.hostname === 'github.com' || u.hostname.endsWith('.githubusercontent.com') ||
        (allowArchive && (u.hostname === 'archive.org' || u.hostname.endsWith('.archive.org')));
    if (u.protocol !== 'https:' || !allowedHost) {
        return Promise.reject(new Error(`Unexpected download host: ${u.hostname}`));
    }
    const headers = { 'User-Agent': 'ReCollectioN-BrowserLauncher' };
    if (offset > 0) headers.Range = `bytes=${offset}-`;
    return new Promise((resolve, reject) => {
        const req = https.get(u, { headers, timeout: 35000 }, res => {
            const code = res.statusCode || 0;
            if (code >= 300 && code < 400 && res.headers.location) {
                res.resume();
                resolve(openHttpsRange(new URL(res.headers.location, u).toString(), offset, expectedSize, hops + 1, allowArchive));
                return;
            }
            if (code === 200) {
                res.pause();
                return resolve({ req, res, resumed: false });
            }
            if (code === 206 && offset > 0) {
                const cr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers['content-range'] || '');
                if (cr && cr[1] === String(offset) && cr[2] === String(expectedSize - 1) && cr[3] === String(expectedSize)) {
                    res.pause();
                    return resolve({ req, res, resumed: true });
                }
            }
            res.resume();
            reject(new Error(`Download failed (HTTP ${code}) for ${u.href}`));
        });
        req.on('timeout', () => req.destroy(new Error('Download timed out.')));
        req.on('error', reject);
    });
}

async function downloadVolume(part, destFile, allowArchive = false) {
    let offset = fs.existsSync(destFile) ? fs.statSync(destFile).size : 0;
    if (offset === part.size) {
        if ((await sha256File(destFile)) === part.sha256.toLowerCase()) {
            console.log(`Already verified ${part.name}.`);
            return;
        }
        fs.unlinkSync(destFile);
        offset = 0;
    } else if (offset > part.size) {
        fs.unlinkSync(destFile);
        offset = 0;
    }
    const { req, res, resumed } = await openHttpsRange(part.url, offset, part.size, 0, allowArchive);
    let done = resumed ? offset : 0;
    let lastLog = 0;
    await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(destFile, { flags: resumed ? 'a' : 'w' });
        let settled = false;
        const fail = err => {
            if (settled) return;
            settled = true;
            req.destroy();
            res.destroy();
            out.destroy();
            reject(err);
        };
        req.setTimeout(35000, () => req.destroy(new Error('Download timed out.')));
        req.on('error', fail);
        res.on('data', chunk => {
            done += chunk.length;
            if (done > part.size) {
                fail(new Error(`Download exceeded expected size for ${part.name}.`));
                return;
            }
            const now = Date.now();
            if (now - lastLog > 600 || done === part.size) {
                lastLog = now;
                const pct = ((done / part.size) * 100).toFixed(1);
                process.stdout.write(`\rDownloading ${part.name}: ${pct}% (${(done / 1048576).toFixed(1)} / ${(part.size / 1048576).toFixed(1)} MB)`);
            }
        });
        res.on('aborted', () => fail(new Error(`Download aborted for ${part.name}.`)));
        res.on('close', () => {
            if (!settled && !res.complete) fail(new Error(`Download connection closed early for ${part.name}.`));
        });
        res.on('error', fail);
        out.on('error', fail);
        out.on('finish', () => {
            if (!settled) { settled = true; resolve(); }
        });
        res.pipe(out);
        res.resume();
    });
    process.stdout.write('\n');
    if (done !== part.size) throw new Error(`Incomplete download for ${part.name}. Re-run to resume.`);
    process.stdout.write(`Verifying ${part.name}... `);
    const actual = await sha256File(destFile);
    if (actual !== part.sha256.toLowerCase()) {
        fs.unlinkSync(destFile);
        throw new Error(`Checksum mismatch for ${part.name}.`);
    }
    console.log('OK');
}

function replaceDirSafe(srcDir, destDir) {
    const backupDir = `${destDir}.previous-${Date.now()}`;
    fs.rmSync(backupDir, { recursive: true, force: true });
    let backedUp = false;
    if (fs.existsSync(destDir)) {
        try {
            fs.renameSync(destDir, backupDir);
            backedUp = true;
        } catch {
            fs.rmSync(destDir, { recursive: true, force: true });
        }
    }
    try {
        try {
            fs.renameSync(srcDir, destDir);
        } catch (err) {
            if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EXDEV')) {
                fs.cpSync(srcDir, destDir, { recursive: true });
            } else {
                throw err;
            }
        }
    } catch (err) {
        if (backedUp && !fs.existsSync(destDir) && fs.existsSync(backupDir)) {
            try { fs.renameSync(backupDir, destDir); } catch { /* leave backup for recovery */ }
        }
        throw err;
    }
    if (backedUp) fs.rmSync(backupDir, { recursive: true, force: true });
}

async function installBase() {
    const sevenZip = findSevenZip();
    if (!sevenZip) {
        const hint = process.platform === 'darwin'
            ? 'Install 7-Zip first via Homebrew: brew install sevenzip'
            : process.platform === 'linux'
                ? 'Install 7-Zip first (e.g. sudo apt install 7zip / p7zip-full, or sudo pacman -S 7zip)'
                : 'Install 7-Zip from https://www.7-zip.org/';
        throw new Error(`7-Zip (7zz/7z) is required to unpack the base archive.\n${hint}`);
    }
    const manifest = loadBaseManifest();
    const dlDir = path.join(__dirname, 'base-downloads');
    const stageDir = path.join(__dirname, 'base-stage');
    const finalDir = path.join(__dirname, 'base');
    fs.mkdirSync(dlDir, { recursive: true });
    for (const part of manifest.parts) {
        await downloadVolume(part, path.join(dlDir, part.name));
    }
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.mkdirSync(stageDir, { recursive: true });
    console.log('Unpacking base game (this takes ~1-2 minutes)...');
    const firstPart = path.join(dlDir, manifest.parts[0].name);
    await new Promise((resolve, reject) => {
        const p = spawn(sevenZip, ['x', firstPart, `-o${stageDir}`, '-y'], { stdio: 'inherit' });
        p.on('error', reject);
        p.on('exit', code => (code === 0 ? resolve() : reject(new Error(`7-Zip exited with code ${code}`))));
    });
    const publicDir = findBase(stageDir);
    if (!publicDir) throw new Error('Extracted archive did not contain viewer/public base files.');
    replaceDirSafe(publicDir, finalDir);
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.rmSync(dlDir, { recursive: true, force: true });
    saveBasePath(finalDir);
    return finalDir;
}

async function ensureOpeningVideo(baseDir) {
    let manifest;
    try { manifest = loadBaseManifest(); } catch { return; }
    const opening = manifest?.opening;
    if (!opening?.url || !opening?.size || !opening?.sha256) return;
    for (const candidate of [
        path.join(__dirname, 'Update', 'movie', 'opening.webm'),
        path.join(__dirname, 'media', 'movie', 'opening.webm'),
        path.join(baseDir, 'movie', 'opening.webm'),
    ]) {
        try {
            if (fs.existsSync(candidate) && fs.statSync(candidate).size === opening.size) return;
        } catch { /* ignore unreadable candidate */ }
    }
    const target = path.join(__dirname, 'media', 'movie', 'opening.webm');
    const partTarget = `${target}.part`;
    try {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        console.log('Downloading optional opening video...');
        await downloadVolume(opening, partTarget, true);
        if (fs.existsSync(target)) fs.unlinkSync(target);
        fs.renameSync(partTarget, target);
    } catch (err) {
        console.log(`Note: could not fetch optional opening video (${err?.message || err}); skipping.`);
    }
}

async function unpackZip(zipPath, destDir) {
    const run = (cmd, args) => new Promise((resolve, reject) => {
        const p = spawn(cmd, args, { stdio: 'inherit' });
        p.on('error', reject);
        p.on('exit', code => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with code ${code}`))));
    });
    const sevenZip = findSevenZip();
    if (sevenZip) { await run(sevenZip, ['x', zipPath, `-o${destDir}`, '-y']); return; }
    if (commandExists('unzip')) { await run('unzip', ['-q', zipPath, '-d', destDir]); return; }
    const py = commandExists('python3') || commandExists('python');
    if (py) { await run(py, ['-m', 'zipfile', '-e', zipPath, destDir]); return; }
    if (process.platform === 'win32') {
        const ps = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`;
        await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
        return;
    }
    throw new Error('Could not find 7-Zip, unzip, or python3 to unpack HD videos.');
}

async function installHdMovies() {
    const manifest = loadBaseManifest();
    const hd = manifest?.hdMovies;
    if (!hd?.url || !hd?.size || !hd?.sha256) throw new Error('HD video pack entry is missing in base.json.');
    const mediaDir = path.join(__dirname, 'media');
    const finalDir = path.join(mediaDir, 'movie-hd');
    const indexPath = path.join(finalDir, 'index.json');
    const markerPath = path.join(finalDir, '.version');
    if (fs.existsSync(indexPath) && fs.existsSync(markerPath) &&
        fs.readFileSync(markerPath, 'utf8').trim() === String(hd.version || '')) {
        console.log('HD anime video pack is already installed.');
        return;
    }
    const dlDir = path.join(__dirname, 'hd-downloads');
    const stageDir = path.join(__dirname, 'hd-stage');
    const zipPath = path.join(dlDir, hd.name);
    fs.mkdirSync(dlDir, { recursive: true });
    await downloadVolume(hd, zipPath);
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.mkdirSync(stageDir, { recursive: true });
    console.log('Unpacking HD anime videos (~1.45 GB)...');
    await unpackZip(zipPath, stageDir);
    const stagedHd = path.join(stageDir, 'movie-hd');
    if (!fs.existsSync(path.join(stagedHd, 'index.json'))) {
        throw new Error('Extracted HD archive did not contain movie-hd/index.json.');
    }
    fs.writeFileSync(path.join(stagedHd, '.version'), `${hd.version}\n`, 'utf8');
    fs.mkdirSync(mediaDir, { recursive: true });
    replaceDirSafe(stagedHd, finalDir);
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.rmSync(dlDir, { recursive: true, force: true });
    console.log('HD anime video pack installed.');
}

function askLine(promptText) {
    return new Promise(resolve => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.question(promptText, answer => { rl.close(); resolve(answer); });
    });
}

async function promptForBase() {
    if (!process.stdin.isTTY) {
        throw new Error('Base game not found. Pass --base <folder> or --install.');
    }
    console.log('');
    let baseLabel = 'v1.3, ~3.10 GB';
    try {
        const manifest = loadBaseManifest();
        const ver = String(manifest.version || '1.3.0').replace(/\.0$/, '');
        const total = Array.isArray(manifest.parts) ? manifest.parts.reduce((s, p) => s + (Number(p?.size) || 0), 0) : 0;
        baseLabel = total > 0 ? `v${ver}, ~${(total / 1e9).toFixed(2)} GB` : `v${ver}`;
    } catch { /* fallback label */ }
    console.log(`ReCollectioN needs the base game files (Kumiko7 rezelos-port ${baseLabel}).`);
    console.log(' - Paste the path to an already extracted folder (e.g. viewer/public), OR');
    console.log(' - Press Enter to download and unpack it automatically into ./base.');
    console.log('');
    const answer = (await askLine('Base folder path (Enter to auto-download): ')).trim();
    if (!answer) return await installBase();
    const hit = findBase(answer);
    if (!hit) {
        throw new Error('Could not find data/index.json, ui/sprites.json, and live2d/index.json in that folder.');
    }
    saveBasePath(hit);
    return hit;
}

function rangeFor(header, size) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(String(header || '').trim());
    if (!match || !size || (!match[1] && !match[2])) return null;
    if (!match[1] && Number(match[2]) === 0) return null;
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end ? { start, end } : null;
}

async function serve(request, response, roots, expectedHost) {
    if (request.headers.host !== expectedHost) return response.writeHead(400).end();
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
        const immutable = IMMUTABLE_PREFIXES.some(p => pathname.startsWith(p));
        const headers = {
            'Content-Type': MIME.get(path.extname(file).toLowerCase()) || 'application/octet-stream',
            'Cache-Control': immutable ? 'public, max-age=86400' : 'no-cache',
            'Accept-Ranges': 'bytes',
            'Content-Length': stat.size,
        };
        const rawRange = request.headers.range && !String(request.headers.range).includes(',')
            ? String(request.headers.range) : null;
        const range = rawRange ? rangeFor(rawRange, stat.size) : null;
        if (rawRange && !range) {
            return response.writeHead(416, { 'Content-Range': `bytes */${stat.size}`, 'Content-Length': 0 }).end();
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
    return response.writeHead(404).end('File not found');
}

function flatpakInstalled(appId) {
    if (!commandExists('flatpak')) return false;
    try { execFileSync('flatpak', ['info', appId], { stdio: 'ignore' }); return true; }
    catch { return false; }
}

function launchDetached(cmd, args, fallbackUrl) {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => console.log(`Open ${fallbackUrl} manually.`));
    child.unref();
}

function launchAttached(cmd, args, fallbackUrl) {
    const startedAt = Date.now();
    let failed = false;
    const child = spawn(cmd, args, { stdio: 'ignore', windowsHide: true });
    child.on('error', () => {
        failed = true;
        console.log(`Open ${fallbackUrl} manually.`);
    });
    return { child, startedAt, hasFailed: () => failed };
}

function openBrowser(url, appMode) {
    if (process.platform === 'win32') {
        launchDetached('cmd.exe', ['/d', '/c', 'start', '""', url], url);
        return null;
    }
    if (process.platform === 'darwin') {
        const home = process.env.HOME || '';
        const apps = ['Google Chrome', 'Brave Browser', 'Microsoft Edge', 'Chromium', 'Firefox']
            .flatMap(name => [`/Applications/${name}.app`, path.join(home, 'Applications', `${name}.app`)])
            .find(p => fs.existsSync(p));
        if (apps) {
            launchDetached('open', ['-a', apps, url], url);
            return null;
        }
        console.log('Tip: Google Chrome or Firefox is recommended on macOS for full .ogg audio and .webm video support.');
        launchDetached('open', [url], url);
        return null;
    }
    if (process.platform === 'linux') {
        const chromiumBins = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'brave-browser', 'microsoft-edge'];
        const bin = chromiumBins.map(commandExists).find(Boolean);
        if (bin) {
            if (appMode) {
                return launchAttached(bin, [`--app=${url}`, '--start-fullscreen', '--no-first-run', '--disable-session-crashed-bubble'], url);
            }
            launchDetached(bin, [url], url);
            return null;
        }
        const flatpakChromium = ['com.google.Chrome', 'org.chromium.Chromium', 'com.brave.Browser', 'com.microsoft.Edge'].find(flatpakInstalled);
        if (flatpakChromium) {
            if (appMode) {
                return launchAttached('flatpak', ['run', flatpakChromium, `--app=${url}`, '--start-fullscreen', '--no-first-run'], url);
            }
            launchDetached('flatpak', ['run', flatpakChromium, url], url);
            return null;
        }
        const ff = commandExists('firefox');
        if (ff) { launchDetached(ff, [url], url); return null; }
        if (flatpakInstalled('org.mozilla.firefox')) { launchDetached('flatpak', ['run', 'org.mozilla.firefox', url], url); return null; }
        launchDetached('xdg-open', [url], url);
        return null;
    }
    console.log(`Open ${url} manually in Chrome or Firefox.`);
    return null;
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const base = opts.forceInstall ? await installBase() : (resolveExistingBase(opts.baseArg) || await promptForBase());
    await ensureOpeningVideo(base);
    if (opts.installHd) {
        await installHdMovies();
    } else if (!fs.existsSync(path.join(__dirname, 'media', 'movie-hd', 'index.json'))) {
        console.log('Tip: run with --hd to download optional 1080p HD anime videos (~1.45 GB).');
    }
    const bundledDist = path.join(__dirname, 'viewer', 'dist');
    const roots = [
        bundledDist,
        path.join(__dirname, 'Update'),
        path.join(__dirname, 'media'),
        ...(fs.existsSync(bundledDist) ? [] : [
            path.join(__dirname, '..', 'viewer', 'dist'),
            path.join(__dirname, '..', 'content'),
        ]),
        base,
    ].filter(dir => fs.existsSync(dir)).map(dir => fs.realpathSync(dir));

    let expectedHost = `${HOST}:${opts.port}`;
    const server = http.createServer((request, response) => {
        serve(request, response, roots, expectedHost).catch(error => {
            console.error(error.message);
            if (!response.headersSent) response.writeHead(500).end();
            else response.destroy();
        });
    });

    const listenOn = p => new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(p, HOST, () => { server.removeListener('error', reject); resolve(); });
    });

    try { await listenOn(opts.port); }
    catch (err) {
        if ((err.code === 'EADDRINUSE' || err.code === 'EACCES') && opts.port !== 0) await listenOn(0);
        else throw err;
    }

    const actualPort = server.address().port;
    expectedHost = `${HOST}:${actualPort}`;
    const url = `http://${expectedHost}/`;
    console.log(`Serving ReCollectioN from ${base}`);
    console.log(`Open ${url} in Chrome/Firefox (keep this terminal open while playing).`);
    const launched = opts.noOpen ? null : openBrowser(url, opts.appMode);
    const shutdown = () => {
        if (launched?.child && !launched.child.killed) {
            try { launched.child.kill(); } catch { /* ignore exited child */ }
        }
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 500).unref();
    };
    if (launched?.child) {
        launched.child.on('exit', () => {
            if (!launched.hasFailed() && Date.now() - launched.startedAt >= 3000) shutdown();
        });
    }
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

main().catch(err => {
    console.error(err && err.message ? err.message : String(err));
    process.exitCode = 1;
});
