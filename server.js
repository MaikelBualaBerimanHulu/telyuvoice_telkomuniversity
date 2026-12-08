import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
    aspirations,
    createAspiration,
    createComment,
    createUser,
    diffForHumans,
    findUserByEmail,
    findUserById,
    formatDate,
    getAllAspirations,
    getClaimedAdminPasscodeHash,
    getStats,
    hydrateAspiration,
    setClaimedAdminPasscodeHash,
    toggleUpvote,
} from './src/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE_NAME = 'telyu_sid';
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// In-memory session store
const sessionStore = new Map();

function signSessionId(sid) {
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(sid).digest('base64url');
    return `${sid}.${sig}`;
}

function verifySignedSessionId(token) {
    if (typeof token !== 'string') return null;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return null;
    const sid = token.slice(0, dotIdx);
    const providedSig = token.slice(dotIdx + 1);
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(sid).digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return null;
    }
    return sid;
}

function parseCookies(cookieHeader) {
    const out = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const key = part.slice(0, eqIdx).trim();
        const val = part.slice(eqIdx + 1).trim();
        if (key) {
            try {
                out[key] = decodeURIComponent(val);
            } catch {
                out[key] = val;
            }
        }
    }
    return out;
}

function isHttpsRequest(req) {
    const forwardedProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
    return Boolean(req.secure || forwardedProto === 'https');
}

function buildCookieString(req, value, maxAgeSeconds) {
    const parts = [
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
        'Path=/',
        `Max-Age=${maxAgeSeconds}`,
        'HttpOnly',
    ];
    if (isHttpsRequest(req)) {
        parts.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
        parts.push('SameSite=Lax');
    }
    return parts.join('; ');
}

// Ensure upload directory exists for voice recordings (use /tmp on read-only serverless FS)
const voicesDir = process.env.VERCEL
    ? path.join('/tmp', 'telyu-voices')
    : path.join(__dirname, 'public', 'storage', 'voices');
try {
    fs.mkdirSync(voicesDir, { recursive: true });
} catch {
    // Ignore if filesystem is read-only during static analysis
}

// Multer config for voice aspiration uploads (max 15MB)
const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, voicesDir);
    },
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '') || '.webm';
        cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 10)}${ext}`);
    },
});

const allowedAudioExts = new Set(['.webm', '.wav', '.ogg', '.mp3', '.m4a']);
const upload = multer({
    storage,
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (file.mimetype?.startsWith('audio/') || allowedAudioExts.has(ext)) {
            cb(null, true);
        } else {
            cb(new Error('Format file audio harus webm, wav, ogg, mp3, atau m4a.'));
        }
    },
});

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);

// Body parsers & static assets
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/storage/voices', express.static(voicesDir));
app.use('/src/assets', express.static(path.join(__dirname, 'src', 'assets')));

// Signed cookie session middleware (supports CHIPS Partitioned cookies in HTTPS iframes)
app.use((req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    let sid = verifySignedSessionId(rawToken);
    let record = sid ? sessionStore.get(sid) : null;

    if (record && record.expiresAt <= Date.now()) {
        sessionStore.delete(sid);
        record = null;
        sid = null;
    }

    const sessionData = record ? record.data : {};
    let maxAgeMs = record?.maxAgeMs || DEFAULT_MAX_AGE_MS;
    let destroyed = false;
    let cookieCommitted = false;

    req.session = sessionData;
    req.setSessionMaxAge = (ms) => {
        maxAgeMs = ms;
    };
    req.destroySession = (cb) => {
        destroyed = true;
        if (sid) {
            sessionStore.delete(sid);
        }
        req.session = {};
        if (typeof cb === 'function') cb();
    };

    const commitSessionCookie = () => {
        if (cookieCommitted) return;
        cookieCommitted = true;

        if (destroyed) {
            res.append('Set-Cookie', buildCookieString(req, '', 0));
            return;
        }

        const hasKeys = req.session && Object.keys(req.session).length > 0;
        if (!hasKeys && !sid) {
            return;
        }

        if (!sid) {
            sid = crypto.randomBytes(24).toString('hex');
        }

        const expiresAt = Date.now() + maxAgeMs;
        sessionStore.set(sid, { data: req.session, maxAgeMs, expiresAt });

        if (!record || req.sessionDirty) {
            res.append('Set-Cookie', buildCookieString(req, signSessionId(sid), Math.floor(maxAgeMs / 1000)));
        }
    };

    const origWriteHead = res.writeHead.bind(res);
    res.writeHead = (...args) => {
        commitSessionCookie();
        return origWriteHead(...args);
    };

    next();
});

// Same-origin CSRF guard for state-changing requests
app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        const origin = req.get('Origin');
        if (origin && origin !== 'null') {
            try {
                const originHost = new URL(origin).host;
                const expectedHost = String(req.get('X-Forwarded-Host') || req.get('Host') || '')
                    .split(',')[0]
                    .trim();
                if (expectedHost && originHost !== expectedHost) {
                    return res.status(403).send('Permintaan lintas asal tidak diizinkan.');
                }
            } catch {
                return res.status(403).send('Header Origin tidak valid.');
            }
        }
    }
    return next();
});

// Expose auth user, flash messages, and helpers to all EJS views
app.use((req, res, next) => {
    const user = req.session.userId ? findUserById(req.session.userId) : null;
    if (req.session.userId && !user) {
        delete req.session.userId;
        delete req.session.adminPasscodeVerified;
        req.sessionDirty = true;
    }

    const isStaffOrAdmin = Boolean(user && (user.role === 'admin' || user.role === 'staff'));
    const isAdminUnlocked = Boolean(isStaffOrAdmin && req.session.adminPasscodeVerified === true);

    res.locals.currentUser = user;
    res.locals.isStaffOrAdmin = isStaffOrAdmin;
    res.locals.isAdminUnlocked = isAdminUnlocked;
    res.locals.flash = req.session.flash || {};
    delete req.session.flash;

    res.locals.diffForHumans = diffForHumans;
    res.locals.formatDate = formatDate;
    res.locals.currentYear = new Date().getFullYear();
    res.locals.currentPath = req.path;

    next();
});

function setFlash(req, type, message) {
    req.session.flash = { ...(req.session.flash || {}), [type]: message };
    req.sessionDirty = true;
}

function getEnvAdminCode() {
    return String(process.env.ADMIN_ACCESS_CODE || '').trim();
}

function isAdminPasscodeConfigured() {
    return Boolean(getEnvAdminCode() || getClaimedAdminPasscodeHash());
}

function verifyAdminPasscode(input) {
    const candidate = String(input || '');
    const envCode = getEnvAdminCode();
    if (envCode) {
        const a = crypto.createHash('sha256').update(candidate).digest();
        const b = crypto.createHash('sha256').update(envCode).digest();
        return crypto.timingSafeEqual(a, b);
    }
    const claimedHash = getClaimedAdminPasscodeHash();
    if (!claimedHash) return false;
    return bcrypt.compareSync(candidate, claimedHash);
}

function safeBackUrl(req, fallback) {
    const ref = req.get('Referrer');
    if (!ref) return fallback;
    try {
        const parsed = new URL(ref);
        const expectedHost = String(req.get('X-Forwarded-Host') || req.get('Host') || '')
            .split(',')[0]
            .trim();
        if (parsed.host === expectedHost) {
            return `${parsed.pathname}${parsed.search}`;
        }
    } catch {
        if (ref.startsWith('/') && !ref.startsWith('//')) {
            return ref;
        }
    }
    return fallback;
}

// Auth Middlewares
function requireGuest(req, res, next) {
    if (req.session.userId && findUserById(req.session.userId)) {
        return res.redirect('/dashboard');
    }
    return next();
}

function requireAuth(req, res, next) {
    if (!req.session.userId || !findUserById(req.session.userId)) {
        return res.redirect('/login');
    }
    return next();
}

function requireAdminUnlocked(req, res, next) {
    if (req.session.adminPasscodeVerified === true) {
        const user = findUserById(req.session.userId);
        if (user && (user.role === 'admin' || user.role === 'staff')) {
            return next();
        }
    }
    return res.redirect('/admin/access');
}

// ==================== ROUTES ====================

// Welcome Page (Landing)
app.get('/', (_req, res) => {
    const stats = getStats();
    const recentAspirations = getAllAspirations(res.locals.currentUser)
        .filter((a) => !a.is_anonymous)
        .sort((a, b) => b.upvotes_count - a.upvotes_count)
        .slice(0, 3);

    res.render('welcome', {
        title: 'Telyu Voice — Layanan Aspirasi Mahasiswa Telkom University',
        stats,
        recentAspirations,
    });
});

// Guest Auth Routes
app.get('/register', requireGuest, (_req, res) => {
    res.render('auth/register', {
        title: 'Daftar Akun Portal - Telyu Voice',
        errors: [],
        old: {},
    });
});

app.post('/register', requireGuest, (req, res) => {
    const { name = '', email = '', password = '', password_confirmation = '' } = req.body;
    const errors = [];

    if (!name.trim()) errors.push('Nama lengkap wajib diisi.');
    else if (name.trim().length > 255) errors.push('Nama lengkap maksimal 255 karakter.');

    const emailTrimmed = email.trim().toLowerCase();
    if (!emailTrimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
        errors.push('Email tidak valid.');
    } else if (findUserByEmail(emailTrimmed)) {
        errors.push('Email sudah terdaftar.');
    }

    if (!password || password.length < 6) {
        errors.push('Kata sandi minimal 6 karakter.');
    } else if (password !== password_confirmation) {
        errors.push('Konfirmasi kata sandi tidak cocok.');
    }

    if (errors.length > 0) {
        return res.status(422).render('auth/register', {
            title: 'Daftar Akun Portal - Telyu Voice',
            errors,
            old: { name, email },
        });
    }

    const user = createUser({
        name: name.trim(),
        email: emailTrimmed,
        password,
        role: 'student',
    });

    req.session.userId = user.id;
    req.sessionDirty = true;
    setFlash(req, 'success', 'Akun portal berhasil dibuat! Selamat datang di Telyu Voice.');
    return res.redirect('/dashboard');
});

app.get('/login', requireGuest, (_req, res) => {
    res.render('auth/login', {
        title: 'Masuk Portal - Telyu Voice',
        errors: [],
        old: {},
    });
});

app.post('/login', requireGuest, (req, res) => {
    const { email = '', password = '', remember } = req.body;
    const errors = [];

    if (!email.trim()) errors.push('Email wajib diisi.');
    if (!password) errors.push('Kata sandi wajib diisi.');

    const user = errors.length === 0 ? findUserByEmail(email) : null;
    if (errors.length === 0 && (!user || !bcrypt.compareSync(password, user.passwordHash))) {
        errors.push('Email atau sandi yang Anda masukkan salah.');
    }

    if (errors.length > 0) {
        return res.status(422).render('auth/login', {
            title: 'Masuk Portal - Telyu Voice',
            errors,
            old: { email },
        });
    }

    req.session.userId = user.id;
    req.session.adminPasscodeVerified = false;
    req.sessionDirty = true;
    if (remember) {
        req.setSessionMaxAge(30 * 24 * 60 * 60 * 1000);
    }

    if (user.role === 'admin' || user.role === 'staff') {
        setFlash(req, 'success', 'Login berhasil. Masukkan sandi khusus admin untuk membuka panel admin.');
        return res.redirect('/admin/access');
    }

    setFlash(req, 'success', 'Berhasil masuk ke portal pengaduan!');
    return res.redirect('/dashboard');
});

// Logout
app.post('/logout', requireAuth, (req, res) => {
    req.destroySession(() => {
        res.redirect('/');
    });
});

// Dashboard Feed
app.get('/dashboard', requireAuth, (req, res) => {
    const q = String(req.query.q || '').trim();
    const category = String(req.query.category || 'all');
    const status = String(req.query.status || 'all');
    const sort = String(req.query.sort || 'recent');
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const perPage = 10;

    let items = getAllAspirations(res.locals.currentUser);

    if (q) {
        const lowerQ = q.toLowerCase();
        items = items.filter(
            (a) => a.title.toLowerCase().includes(lowerQ) || a.content.toLowerCase().includes(lowerQ)
        );
    }

    if (category && category !== 'all') {
        items = items.filter((a) => a.category === category);
    }

    if (status && status !== 'all') {
        items = items.filter((a) => a.status === status);
    }

    if (sort === 'popular') {
        items.sort((a, b) => b.upvotes_count - a.upvotes_count || b.created_at - a.created_at);
    } else {
        items.sort((a, b) => b.created_at - a.created_at);
    }

    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const currentPage = Math.min(page, totalPages);
    const paginated = items.slice((currentPage - 1) * perPage, currentPage * perPage);

    const buildPageUrl = (targetPage) => {
        const params = new URLSearchParams();
        if (q) params.set('q', q);
        if (category && category !== 'all') params.set('category', category);
        if (status && status !== 'all') params.set('status', status);
        if (sort && sort !== 'recent') params.set('sort', sort);
        params.set('page', String(targetPage));
        return `/dashboard?${params.toString()}`;
    };

    res.render('dashboard', {
        title: 'Dashboard Aspirasi - Telyu Voice',
        aspirations: paginated,
        filters: { q, category, status, sort },
        pagination: {
            total,
            perPage,
            currentPage,
            totalPages,
            buildPageUrl,
        },
    });
});

// Create Aspiration
app.get('/aspirations/create', requireAuth, (_req, res) => {
    res.render('aspirations/create', {
        title: 'Buat Aspirasi Baru - Telyu Voice',
        errors: [],
        old: {},
    });
});

app.post('/aspirations', requireAuth, (req, res) => {
    upload.single('audio')(req, res, (uploadErr) => {
        const { title = '', content = '', category = 'akademik', type = 'text', is_anonymous } = req.body || {};
        const errors = [];

        if (uploadErr) {
            errors.push(uploadErr.message || 'Gagal mengunggah rekaman audio.');
        }

        if (!title.trim()) errors.push('Judul aspirasi wajib diisi.');
        else if (title.trim().length > 150) errors.push('Judul maksimal 150 karakter.');

        if (!content.trim()) errors.push('Deskripsi aspirasi wajib diisi.');

        if (!['akademik', 'fasilitas', 'layanan', 'lainnya'].includes(category)) {
            errors.push('Kategori tidak valid.');
        }

        if (!['text', 'voice'].includes(type)) {
            errors.push('Metode penyampaian tidak valid.');
        }

        if (type === 'voice' && !req.file) {
            errors.push('Rekaman suara wajib disertakan untuk metode Teks & Rekaman Suara.');
        }

        if (errors.length > 0) {
            if (req.file) {
                fs.unlink(req.file.path, () => {});
            }
            return res.status(422).render('aspirations/create', {
                title: 'Buat Aspirasi Baru - Telyu Voice',
                errors,
                old: { title, content, category, type },
            });
        }

        const audioPath = type === 'voice' && req.file ? `voices/${req.file.filename}` : null;

        createAspiration({
            user_id: res.locals.currentUser.id,
            title: title.trim(),
            content: content.trim(),
            category,
            type,
            audio_path: audioPath,
            is_anonymous: Boolean(is_anonymous),
            status: 'pending',
        });

        setFlash(req, 'success', 'Aspirasi Anda berhasil dikirim dan sedang menanti peninjauan.');
        return res.redirect('/dashboard');
    });
});

// Aspiration Detail
app.get('/aspirations/:id', requireAuth, (req, res) => {
    const raw = aspirations.get(Number(req.params.id));
    if (!raw) {
        return res.status(404).send('Aspirasi tidak ditemukan.');
    }

    const aspiration = hydrateAspiration(raw, res.locals.currentUser);
    return res.render('aspirations/show', {
        title: `${aspiration.title} - Telyu Voice`,
        aspiration,
    });
});

// Toggle Upvote
app.post('/aspirations/:id/upvote', requireAuth, (req, res) => {
    const raw = aspirations.get(Number(req.params.id));
    if (!raw) {
        return res.status(404).send('Aspirasi tidak ditemukan.');
    }

    const added = toggleUpvote(res.locals.currentUser.id, raw.id);
    setFlash(req, 'success', added ? 'Dukungan berhasil ditambahkan!' : 'Dukungan dihapus.');

    return res.redirect(safeBackUrl(req, `/aspirations/${raw.id}`));
});

// Store Comment
app.post('/aspirations/:id/comment', requireAuth, (req, res) => {
    const raw = aspirations.get(Number(req.params.id));
    if (!raw) {
        return res.status(404).send('Aspirasi tidak ditemukan.');
    }

    const content = String(req.body.content || '').trim();
    if (!content || content.length > 1000) {
        setFlash(req, 'error', 'Tanggapan wajib diisi dan maksimal 1000 karakter.');
        return res.redirect(`/aspirations/${raw.id}`);
    }

    const isOfficial = res.locals.isAdminUnlocked ? Boolean(req.body.is_official) : false;

    createComment({
        user_id: res.locals.currentUser.id,
        aspiration_id: raw.id,
        content,
        is_official: isOfficial,
    });

    setFlash(req, 'success', 'Tanggapan Anda berhasil ditambahkan!');
    return res.redirect(`/aspirations/${raw.id}`);
});

// ==================== ADMIN PASSCODE GATE & CONSOLE ====================

app.get('/admin/access', (req, res) => {
    if (res.locals.isAdminUnlocked) {
        return res.redirect('/admin/dashboard');
    }

    res.render('admin/access', {
        title: 'Akses Khusus Admin - Telyu Voice',
        mode: isAdminPasscodeConfigured() ? 'verify' : 'setup',
        errors: [],
    });
});

// One-time first-run setup when ADMIN_ACCESS_CODE is unset and not yet claimed
app.post('/admin/access/setup', (req, res) => {
    if (isAdminPasscodeConfigured()) {
        setFlash(req, 'error', 'Sandi khusus admin sudah diatur. Silakan masukkan sandi untuk masuk.');
        return res.redirect('/admin/access');
    }

    const { passcode = '', passcode_confirmation = '' } = req.body;
    const errors = [];

    if (!passcode || passcode.length < 8) {
        errors.push('Sandi khusus admin minimal 8 karakter.');
    } else if (passcode !== passcode_confirmation) {
        errors.push('Konfirmasi sandi khusus admin tidak cocok.');
    }

    if (errors.length > 0) {
        return res.status(422).render('admin/access', {
            title: 'Atur Sandi Khusus Admin - Telyu Voice',
            mode: 'setup',
            errors,
        });
    }

    const hash = bcrypt.hashSync(passcode, 10);
    const saved = setClaimedAdminPasscodeHash(hash);
    if (!saved) {
        setFlash(req, 'error', 'Sandi khusus admin sudah diatur sebelumnya.');
        return res.redirect('/admin/access');
    }

    const currentUser = req.session.userId ? findUserById(req.session.userId) : null;
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'staff')) {
        const adminAccount = findUserByEmail('admin@telyuvoice.test');
        if (adminAccount) {
            req.session.userId = adminAccount.id;
        }
    }
    req.session.adminPasscodeVerified = true;
    req.sessionDirty = true;
    setFlash(req, 'success', 'Sandi khusus admin berhasil disimpan. Akses konsol dibuka.');
    return res.redirect('/admin/dashboard');
});

app.post('/admin/access', (req, res) => {
    if (!isAdminPasscodeConfigured()) {
        return res.redirect('/admin/access');
    }

    const now = Date.now();
    const lockUntil = req.session.adminLockUntil || 0;
    if (lockUntil > now) {
        const waitSecs = Math.ceil((lockUntil - now) / 1000);
        return res.status(429).render('admin/access', {
            title: 'Akses Khusus Admin - Telyu Voice',
            mode: 'verify',
            errors: [`Terlalu banyak percobaan gagal. Coba lagi dalam ${waitSecs} detik.`],
        });
    }

    const passcode = String(req.body.passcode || '');
    if (!passcode || !verifyAdminPasscode(passcode)) {
        const attempts = (req.session.adminFailCount || 0) + 1;
        req.session.adminFailCount = attempts;
        if (attempts >= 5) {
            req.session.adminLockUntil = now + 60 * 1000;
            req.session.adminFailCount = 0;
        }
        req.sessionDirty = true;
        return res.status(401).render('admin/access', {
            title: 'Akses Khusus Admin - Telyu Voice',
            mode: 'verify',
            errors: ['Sandi khusus admin tidak sesuai.'],
        });
    }

    req.session.adminFailCount = 0;
    req.session.adminLockUntil = 0;

    const currentUser = req.session.userId ? findUserById(req.session.userId) : null;
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'staff')) {
        const adminAccount = findUserByEmail('admin@telyuvoice.test');
        if (adminAccount) {
            req.session.userId = adminAccount.id;
        }
    }
    req.session.adminPasscodeVerified = true;
    req.sessionDirty = true;
    setFlash(req, 'success', 'Verifikasi sandi khusus admin berhasil.');
    return res.redirect('/admin/dashboard');
});

app.post('/admin/lock', requireAuth, (req, res) => {
    req.session.adminPasscodeVerified = false;
    req.sessionDirty = true;
    setFlash(req, 'success', 'Sesi akses halaman admin dikunci kembali.');
    return res.redirect('/dashboard');
});

app.get('/admin/dashboard', requireAdminUnlocked, (req, res) => {
    const stats = getStats();
    const list = getAllAspirations(res.locals.currentUser).sort((a, b) => b.created_at - a.created_at);

    res.render('admin/dashboard', {
        title: 'Admin Panel - Telyu Voice',
        stats,
        aspirations: list,
    });
});

app.post('/admin/aspirations/:id/status', requireAdminUnlocked, (req, res) => {
    const raw = aspirations.get(Number(req.params.id));
    if (!raw) {
        return res.status(404).send('Aspirasi tidak ditemukan.');
    }

    const { status } = req.body;
    if (!['pending', 'proses', 'selesai'].includes(status)) {
        setFlash(req, 'error', 'Status tidak valid.');
        return res.redirect(`/aspirations/${raw.id}`);
    }

    raw.status = status;
    raw.updated_at = new Date();

    const label = status.charAt(0).toUpperCase() + status.slice(1);
    setFlash(req, 'success', `Status aspirasi berhasil diubah menjadi: ${label}`);
    return res.redirect(`/aspirations/${raw.id}`);
});

if (!process.env.VERCEL) {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`Telyu Voice listening on http://0.0.0.0:${PORT}`);
    });
}

export default app;
