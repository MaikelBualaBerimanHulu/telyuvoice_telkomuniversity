import bcrypt from 'bcryptjs';

// In-memory data store (ephemeral, seeded on startup)
let nextUserId = 1;
let nextAspirationId = 1;
let nextUpvoteId = 1;
let nextCommentId = 1;

export const users = new Map();
export const aspirations = new Map();
export const upvotes = [];
export const comments = [];

let claimedAdminPasscodeHash = null;

export function getClaimedAdminPasscodeHash() {
    return claimedAdminPasscodeHash;
}

export function setClaimedAdminPasscodeHash(hash) {
    if (claimedAdminPasscodeHash) {
        return false;
    }
    claimedAdminPasscodeHash = hash;
    return true;
}

export function createUser({ name, email, password, role = 'student' }) {
    const id = nextUserId++;
    const user = {
        id,
        name,
        email: email.toLowerCase(),
        passwordHash: bcrypt.hashSync(password, 10),
        role,
        created_at: new Date(),
    };
    users.set(id, user);
    return user;
}

export function findUserByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    for (const user of users.values()) {
        if (user.email === normalized) {
            return user;
        }
    }
    return null;
}

export function findUserById(id) {
    return users.get(Number(id)) || null;
}

export function createAspiration({
    user_id,
    title,
    content,
    category,
    type = 'text',
    audio_path = null,
    is_anonymous = false,
    status = 'pending',
    created_at = new Date(),
}) {
    const id = nextAspirationId++;
    const aspiration = {
        id,
        user_id: Number(user_id),
        title,
        content,
        category,
        type,
        audio_path,
        is_anonymous: Boolean(is_anonymous),
        status,
        created_at,
        updated_at: created_at,
    };
    aspirations.set(id, aspiration);
    return aspiration;
}

export function createUpvote({ user_id, aspiration_id }) {
    const upvote = {
        id: nextUpvoteId++,
        user_id: Number(user_id),
        aspiration_id: Number(aspiration_id),
        created_at: new Date(),
    };
    upvotes.push(upvote);
    return upvote;
}

export function toggleUpvote(userId, aspirationId) {
    const uid = Number(userId);
    const aid = Number(aspirationId);
    const idx = upvotes.findIndex((u) => u.user_id === uid && u.aspiration_id === aid);
    if (idx !== -1) {
        upvotes.splice(idx, 1);
        return false;
    }
    createUpvote({ user_id: uid, aspiration_id: aid });
    return true;
}

export function createComment({
    user_id,
    aspiration_id,
    content,
    is_official = false,
    created_at = new Date(),
}) {
    const comment = {
        id: nextCommentId++,
        user_id: Number(user_id),
        aspiration_id: Number(aspiration_id),
        content,
        is_official: Boolean(is_official),
        created_at,
    };
    comments.push(comment);
    return comment;
}

export function hydrateAspiration(aspiration, currentUser = null) {
    if (!aspiration) return null;
    const author = findUserById(aspiration.user_id) || {
        id: aspiration.user_id,
        name: 'Mahasiswa',
        role: 'student',
    };
    const aspirationUpvotes = upvotes.filter((u) => u.aspiration_id === aspiration.id);
    const aspirationComments = comments
        .filter((c) => c.aspiration_id === aspiration.id)
        .sort((a, b) => a.created_at - b.created_at)
        .map((c) => ({
            ...c,
            user: findUserById(c.user_id) || { id: c.user_id, name: 'Pengguna', role: 'student' },
        }));

    return {
        ...aspiration,
        user: author,
        upvotes: aspirationUpvotes,
        upvotes_count: aspirationUpvotes.length,
        comments: aspirationComments,
        isUpvotedBy: (user) => {
            if (!user) return false;
            return aspirationUpvotes.some((u) => u.user_id === Number(user.id));
        },
        is_upvoted: currentUser
            ? aspirationUpvotes.some((u) => u.user_id === Number(currentUser.id))
            : false,
    };
}

export function getAllAspirations(currentUser = null) {
    return Array.from(aspirations.values()).map((a) => hydrateAspiration(a, currentUser));
}

export function getStats() {
    let total = 0;
    let pending = 0;
    let proses = 0;
    let selesai = 0;
    const categories = {
        akademik: 0,
        fasilitas: 0,
        layanan: 0,
        lainnya: 0,
    };
    for (const a of aspirations.values()) {
        total++;
        if (a.status === 'pending') pending++;
        else if (a.status === 'proses') proses++;
        else if (a.status === 'selesai') selesai++;
        if (Object.prototype.hasOwnProperty.call(categories, a.category)) {
            categories[a.category]++;
        }
    }
    return { total, pending, proses, selesai, categories };
}

export function diffForHumans(date) {
    const d = date instanceof Date ? date : new Date(date);
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return `${diffSec} detik yang lalu`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} menit yang lalu`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} jam yang lalu`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 30) return `${diffDay} hari yang lalu`;
    const diffMonth = Math.floor(diffDay / 30);
    if (diffMonth < 12) return `${diffMonth} bulan yang lalu`;
    const diffYear = Math.floor(diffMonth / 12);
    return `${diffYear} tahun yang lalu`;
}

export function formatDate(date) {
    const d = date instanceof Date ? date : new Date(date);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const day = String(d.getDate()).padStart(2, '0');
    const month = months[d.getMonth()];
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${day} ${month} ${year}, ${hours}:${mins}`;
}

// Seed initial mock records matching DatabaseSeeder.php
function seed() {
    if (users.size > 0) return;

    const admin = createUser({
        name: 'Super Admin',
        email: 'admin@telyuvoice.test',
        password: 'password',
        role: 'admin',
    });

    const staff = createUser({
        name: 'Staff Kemahasiswaan',
        email: 'staff@telyuvoice.test',
        password: 'password',
        role: 'staff',
    });

    const student1 = createUser({
        name: 'Budi Santoso',
        email: 'budi@student.telkomuniversity.ac.id',
        password: 'password',
        role: 'student',
    });

    const student2 = createUser({
        name: 'Siti Rahma',
        email: 'siti@student.telkomuniversity.ac.id',
        password: 'password',
        role: 'student',
    });

    const portalEmail = String(process.env.PORTAL_ACCESS_EMAIL || '').trim().toLowerCase();
    const portalPassword = String(process.env.PORTAL_ACCESS_PASSWORD || '');
    if (portalEmail && portalPassword && !findUserByEmail(portalEmail)) {
        createUser({
            name: 'Pengguna Portal Telyu Voice',
            email: portalEmail,
            password: portalPassword,
            role: 'student',
        });
    }

    const now = Date.now();

    const aspiration1 = createAspiration({
        user_id: student1.id,
        title: 'Kendala Server i-Gracias Saat Registrasi Mata Kuliah',
        content:
            'Server i-Gracias selalu overload dan tidak bisa diakses setiap kali jadwal registrasi mata kuliah (FRS) dimulai. Hal ini menyebabkan banyak mahasiswa kesulitan mendapatkan kelas. Mohon kapasitas server ditingkatkan.',
        category: 'akademik',
        type: 'text',
        is_anonymous: false,
        status: 'pending',
        created_at: new Date(now - 2 * 3600 * 1000),
    });

    const aspiration2 = createAspiration({
        user_id: student2.id,
        title: 'Antrean Parkir Gerbang Depan Sangat Padat',
        content:
            'Kemacetan parah sering terjadi di gerbang depan dekat gedung rektorat pada jam masuk kuliah pagi (07:30 - 08:30). Banyak mahasiswa terlambat kelas karena pemeriksaan KTM manual yang sangat lambat. Mohon pertimbangkan sistem tapping digital.',
        category: 'fasilitas',
        type: 'text',
        is_anonymous: false,
        status: 'proses',
        created_at: new Date(now - 24 * 3600 * 1000),
    });

    const aspiration3 = createAspiration({
        user_id: student1.id,
        title: 'Kerusakan Kursi Kuliah di Gedung Selaru Ruang 2.05',
        content:
            'Terdapat sekitar 5 kursi kuliah yang sandarannya patah di ruang 2.05 Gedung Selaru. Hal ini mengganggu kenyamanan belajar mahasiswa. Terima kasih.',
        category: 'fasilitas',
        type: 'text',
        is_anonymous: true,
        status: 'selesai',
        created_at: new Date(now - 3 * 24 * 3600 * 1000),
    });

    createUpvote({ user_id: student2.id, aspiration_id: aspiration1.id });
    createUpvote({ user_id: student1.id, aspiration_id: aspiration2.id });

    createComment({
        user_id: student2.id,
        aspiration_id: aspiration1.id,
        content: 'Iya betul, saya juga mengalami kendala yang sama. Setiap FRS selalu error 502 Bad Gateway.',
        is_official: false,
        created_at: new Date(now - 90 * 60 * 1000),
    });

    createComment({
        user_id: staff.id,
        aspiration_id: aspiration3.id,
        content:
            'Terima kasih atas masukannya. Tim logistik kampus telah mengganti kursi yang rusak di ruang 2.05 Gedung Selaru dengan kursi baru per tanggal 3 Juli 2026.',
        is_official: true,
        created_at: new Date(now - 2 * 24 * 3600 * 1000),
    });

    // Keep reference to admin to avoid unused variable warnings
    void admin;
}

seed();
