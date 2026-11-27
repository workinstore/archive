/* ==========================================================
   Contas de usuário, conteúdos salvos, perfil e painel admin
   Firebase Authentication + Realtime Database
   ========================================================== */
(function () {
    const ADMIN_EMAIL = 'admin@workinstore.org';

    // Whitelist de provedores de e-mail reconhecidos (segurança na recuperação de senha)
    const ALLOWED_EMAIL_DOMAINS = [
        'gmail.com', 'googlemail.com',
        'outlook.com', 'outlook.com.br', 'hotmail.com', 'hotmail.com.br', 'live.com', 'msn.com',
        'yahoo.com', 'yahoo.com.br', 'ymail.com', 'rocketmail.com',
        'icloud.com', 'me.com', 'mac.com',
        'aol.com', 'proton.me', 'protonmail.com', 'zoho.com', 'gmx.com', 'gmx.net',
        'mail.com', 'yandex.com', 'uol.com.br', 'bol.com.br', 'terra.com.br', 'ig.com.br'
    ];

    const DEFAULT_THEME = {
        vars: {
            '--bg-color': '#0f1115', '--card-bg': '#161920', '--card-hover': '#1e222b',
            '--text-primary': '#f3f4f6', '--text-secondary': '#9ca3af', '--accent': '#3b82f6',
            '--accent-hover': '#2563eb', '--border': '#2d3342',
            '--font': "'Inter', sans-serif", '--radius': '12px'
        },
        texts: {
            brand: 'WorkInStore',
            badge: 'Archive.org Search Engine',
            title: 'Busca no Acervo',
            subtitle: 'Pesquisa direta na base de dados global do Internet Archive.',
            footer: 'Desenvolvido para uso no GitHub Pages • Dados fornecidos por <a href="https://archive.org" target="_blank" rel="noopener">Internet Archive</a>'
        },
        logos: { square: '', wide: '' },
        customCss: ''
    };
    const safeImg = (s) => { s = String(s || '').trim(); return /^(https?:\/\/|data:image\/[a-z0-9.+-]+;base64,)/i.test(s) ? s : ''; };
    function setLogo(el, src) { if (src) { el.src = src; el.classList.remove('hidden'); } else { el.removeAttribute('src'); el.classList.add('hidden'); } }

    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    let auth = null, db = null, user = null, savedMap = {}, modalItem = null, currentTheme = DEFAULT_THEME;
    const isAdmin = () => !!user && (user.email || '').toLowerCase() === ADMIN_EMAIL;
    const safeKey = (id) => id.replace(/[.#$\[\]\/]/g, '_');

    function toast(msg) {
        const t = $('toast');
        t.textContent = msg; t.classList.remove('hidden');
        clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2800);
    }

    function isAllowedEmail(email) {
        const m = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(email.trim().toLowerCase());
        return !!m && ALLOWED_EMAIL_DOMAINS.includes(m[1]);
    }

    function authError(e) {
        const map = {
            'auth/email-already-in-use': 'Este e-mail já está cadastrado.',
            'auth/invalid-credential': 'E-mail ou senha incorretos.',
            'auth/wrong-password': 'E-mail ou senha incorretos.',
            'auth/user-not-found': 'E-mail ou senha incorretos.',
            'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
            'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos.',
            'auth/invalid-email': 'E-mail inválido.'
        };
        return map[e.code] || 'Não foi possível concluir. Tente novamente.';
    }

    /* ---------- Modais ---------- */
    function openModal(id) { $(id).classList.remove('hidden'); }
    function closeModal(id) { $(id).classList.add('hidden'); }
    document.addEventListener('click', (e) => {
        const opener = e.target.closest('[data-open]');
        if (opener) { openModal(opener.dataset.open); if (opener.dataset.tab) switchTab(opener.dataset.tab); }
        if (e.target.closest('[data-close]')) e.target.closest('.modal-overlay').classList.add('hidden');
        if (e.target.classList && e.target.classList.contains('modal-overlay') && e.target.id !== 'itemModal') e.target.classList.add('hidden');
    });

    function switchTab(tab) {
        document.querySelectorAll('#authModal .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
        $('loginForm').classList.toggle('hidden', tab !== 'login');
        $('registerForm').classList.toggle('hidden', tab !== 'register');
        $('authMsg').textContent = '';
    }
    document.querySelectorAll('#authModal .tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

    /* ---------- Tema (lido por todos, editado só pelo admin) ---------- */
    function applyTheme(theme) {
        currentTheme = {
            vars: Object.assign({}, DEFAULT_THEME.vars, theme && theme.vars),
            texts: Object.assign({}, DEFAULT_THEME.texts, theme && theme.texts),
            logos: Object.assign({}, DEFAULT_THEME.logos, theme && theme.logos),
            customCss: (theme && theme.customCss) || ''
        };
        Object.entries(currentTheme.vars).forEach(([k, v]) => document.documentElement.style.setProperty(k, v));
        $('brandText').textContent = currentTheme.texts.brand;
        const sq = safeImg(currentTheme.logos.square), wd = safeImg(currentTheme.logos.wide);
        setLogo($('logoSquare'), sq); setLogo($('logoWide'), wd);
        $('logoSquare').alt = $('logoWide').alt = currentTheme.texts.brand;
        $('brandText').classList.toggle('hidden', !!wd);
        $('siteBadge').textContent = currentTheme.texts.badge;
        $('siteTitle').textContent = currentTheme.texts.title;
        $('siteSubtitle').textContent = currentTheme.texts.subtitle;
        $('siteFooter').innerHTML = sanitizeFooter(currentTheme.texts.footer);
        $('adminCustomCss').textContent = currentTheme.customCss;
        document.title = currentTheme.texts.title + ' | ' + currentTheme.texts.brand;
    }
    function sanitizeFooter(html) {
        const d = document.createElement('div'); d.innerHTML = html;
        d.querySelectorAll('*').forEach(el => {
            if (!['A', 'STRONG', 'EM', 'B', 'I', 'BR', 'SPAN'].includes(el.tagName)) { el.replaceWith(document.createTextNode(el.textContent)); return; }
            [...el.attributes].forEach(a => {
                if (!(el.tagName === 'A' && ['href', 'target', 'rel'].includes(a.name))) el.removeAttribute(a.name);
                else if (a.name === 'href' && !/^https?:\/\//i.test(a.value)) el.removeAttribute('href');
            });
        });
        return d.innerHTML;
    }

    function fillAdminForm() {
        const f = $('adminForm');
        f.querySelectorAll('[data-text]').forEach(i => i.value = currentTheme.texts[i.dataset.text] || '');
        f.querySelectorAll('[data-var]').forEach(i => {
            const v = currentTheme.vars[i.dataset.var] || '';
            i.value = i.dataset.unit ? parseInt(v, 10) || 0 : v;
        });
        f.querySelectorAll('[data-logo]').forEach(i => i.value = currentTheme.logos[i.dataset.logo] || '');
        f.querySelectorAll('[data-logo-file]').forEach(i => i.value = '');
        $('customCss').value = currentTheme.customCss;
    }
    function readAdminForm() {
        const f = $('adminForm'), t = { vars: {}, texts: {}, customCss: $('customCss').value.slice(0, 20000) };
        f.querySelectorAll('[data-text]').forEach(i => t.texts[i.dataset.text] = i.value.slice(0, 500));
        f.querySelectorAll('[data-var]').forEach(i => t.vars[i.dataset.var] = i.value + (i.dataset.unit || ''));
        t.logos = {};
        f.querySelectorAll('[data-logo]').forEach(i => t.logos[i.dataset.logo] = safeImg(i.value));
        return t;
    }
    $('adminForm').querySelectorAll('[data-logo-file]').forEach(inp => inp.addEventListener('change', () => {
        const file = inp.files && inp.files[0]; if (!file) return;
        if (!file.type.startsWith('image/')) { $('adminMsg').textContent = 'Escolha um arquivo de imagem.'; return; }
        if (file.size > 1.5 * 1024 * 1024) { $('adminMsg').textContent = 'Imagem muito grande (máx. 1,5 MB). Use um link externo.'; inp.value = ''; return; }
        const r = new FileReader();
        r.onload = () => {
            $('adminForm').querySelector('[data-logo="' + inp.dataset.logoFile + '"]').value = r.result;
            applyTheme(readAdminForm());
        };
        r.readAsDataURL(file);
    }));
    $('adminForm').addEventListener('input', () => applyTheme(readAdminForm())); // pré-visualização ao vivo
    $('adminForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isAdmin()) return;
        try {
            await db.ref('settings/theme').set(Object.assign(readAdminForm(), { updatedAt: Date.now() }));
            $('adminMsg').textContent = 'Alterações publicadas para todos os visitantes.';
        } catch (err) { $('adminMsg').textContent = 'Sem permissão para salvar. Verifique as regras do banco.'; }
    });
    $('resetTheme').addEventListener('click', () => { applyTheme(DEFAULT_THEME); fillAdminForm(); $('adminMsg').textContent = 'Padrão carregado. Clique em "Publicar" para confirmar.'; });
    $('adminBtn').addEventListener('click', () => { if (!isAdmin()) return; fillAdminForm(); $('adminMsg').textContent = ''; openModal('adminModal'); });

    /* ---------- Login / Cadastro ---------- */
    function showSpinner(text) {
        let o = $('authSpinner');
        if (!o) {
            o = document.createElement('div'); o.id = 'authSpinner'; o.className = 'auth-spinner';
            o.innerHTML = '<div class="auth-spinner-ring"></div><p class="auth-spinner-text"></p>';
            document.body.appendChild(o);
        }
        o.querySelector('.auth-spinner-text').textContent = text || 'Entrando...';
        o.classList.add('show');
    }
    function hideSpinner() { const o = $('authSpinner'); if (o) o.classList.remove('show'); }
    $('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        showSpinner('Entrando...');
        try {
            await auth.signInWithEmailAndPassword($('loginEmail').value.trim(), $('loginPassword').value);
            await new Promise(r => setTimeout(r, 600));
            closeModal('authModal'); toast('Bem-vindo de volta!');
        } catch (err) { $('authMsg').textContent = authError(err); }
        finally { hideSpinner(); }
    });

    $('forgotBtn').addEventListener('click', async () => {
        const email = $('loginEmail').value.trim();
        if (!email) { $('authMsg').textContent = 'Digite seu e-mail acima para recuperar a senha.'; return; }
        try { await auth.sendPasswordResetEmail(email); $('authMsg').textContent = 'Se o e-mail estiver cadastrado, você receberá um link de redefinição.'; }
        catch (err) { $('authMsg').textContent = authError(err); }
    });

    $('registerForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const first = $('regFirst').value.trim(), last = $('regLast').value.trim();
        const email = $('regEmail').value.trim().toLowerCase();
        const p1 = $('regPassword').value, p2 = $('regPassword2').value;
        const msg = $('authMsg');
        if (!first || !last) return msg.textContent = 'Informe nome e sobrenome.';
        if (!isAllowedEmail(email)) return msg.textContent = 'Use um e-mail de um provedor conhecido (Gmail, Outlook, Hotmail, Yahoo, iCloud...).';
        if (p1.length < 6) return msg.textContent = 'A senha precisa ter pelo menos 6 caracteres.';
        if (p1 !== p2) return msg.textContent = 'As senhas não coincidem.';
        showSpinner('Criando sua conta...');
        try {
            const cred = await auth.createUserWithEmailAndPassword(email, p1);
            await cred.user.updateProfile({ displayName: first + ' ' + last });
            await db.ref('users/' + cred.user.uid + '/profile').set({ firstName: first, lastName: last, email, avatar: '', createdAt: Date.now() });
            cred.user.sendEmailVerification().catch(() => {});
            closeModal('authModal'); toast('Conta criada com sucesso!');
            e.target.reset();
        } catch (err) { msg.textContent = authError(err); }
        finally { hideSpinner(); }
    });

    $('logoutBtn').addEventListener('click', () => auth.signOut());

    /* ---------- Perfil ---------- */
    let profile = null, pendingAvatar = null;
    const DEFAULT_AVATAR = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#2d3342"/><circle cx="32" cy="24" r="12" fill="#9ca3af"/><rect x="12" y="40" width="40" height="20" rx="10" fill="#9ca3af"/></svg>');

    $('profileBtn').addEventListener('click', () => {
        if (!profile) return;
        pendingAvatar = null;
        $('profFirst').value = profile.firstName || '';
        $('profLast').value = profile.lastName || '';
        $('profEmail').value = user.email;
        $('profCreated').value = new Date(profile.createdAt || user.metadata.creationTime).toLocaleDateString('pt-BR');
        $('avatarUrl').value = profile.avatar && !profile.avatar.startsWith('data:') ? profile.avatar : '';
        $('avatarFile').value = '';
        $('profileAvatar').src = profile.avatar || DEFAULT_AVATAR;
        $('profileMsg').textContent = '';
        openModal('profileModal');
    });
    $('avatarUrl').addEventListener('input', (e) => {
        const v = e.target.value.trim();
        if (/^https:\/\/.+/i.test(v)) { pendingAvatar = v; $('profileAvatar').src = v; }
    });
    $('avatarFile').addEventListener('change', (e) => {
        const file = e.target.files[0]; if (!file) return;
        if (!file.type.startsWith('image/')) { $('profileMsg').textContent = 'Selecione um arquivo de imagem.'; return; }
        $('profileMsg').textContent = 'Otimizando imagem...';
        compressImage(file, 25 * 1024).then(dataUrl => {
            pendingAvatar = dataUrl; $('profileAvatar').src = dataUrl; $('avatarUrl').value = '';
            $('profileMsg').textContent = 'Imagem pronta (' + Math.round(dataUrl.length / 1024) + ' KB). Clique em "Salvar alterações".';
        }).catch(() => { $('profileMsg').textContent = 'Não foi possível ler esta imagem.'; e.target.value = ''; });
    });

    // Redimensiona e comprime qualquer imagem até o base64 ficar com no máximo maxBytes
    function compressImage(file, maxBytes) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                let size = 512, quality = 0.9, out = '';
                for (let i = 0; i < 40; i++) {
                    const scale = Math.min(1, size / Math.max(img.width, img.height));
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    out = canvas.toDataURL('image/jpeg', quality);
                    if (out.length <= maxBytes) return resolve(out);
                    if (quality > 0.5) quality -= 0.1; else { size = Math.round(size * 0.8); quality = 0.8; }
                    if (size < 32) break;
                }
                out.length <= maxBytes ? resolve(out) : reject(new Error('too big'));
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('invalid')); };
            img.src = url;
        });
    }
    $('profileAvatar').onerror = function () { this.src = DEFAULT_AVATAR; };
    $('profileForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const first = $('profFirst').value.trim(), last = $('profLast').value.trim();
        if (!first || !last) return $('profileMsg').textContent = 'Nome e sobrenome são obrigatórios.';
        const updated = Object.assign({}, profile, { firstName: first, lastName: last, email: user.email });
        if (pendingAvatar !== null) updated.avatar = pendingAvatar;
        if (!$('avatarUrl').value.trim() && pendingAvatar === null && profile.avatar && !profile.avatar.startsWith('data:')) updated.avatar = '';
        try {
            await db.ref('users/' + user.uid + '/profile').set(updated);
            await user.updateProfile({ displayName: first + ' ' + last });
            $('profileMsg').textContent = 'Perfil atualizado.';
        } catch (err) { $('profileMsg').textContent = 'Não foi possível salvar o perfil.'; }
    });

    /* ---------- Conteúdos salvos ---------- */
    function markSaveButton(btn, identifier) {
        if (!btn) return;
        const saved = !!savedMap[safeKey(identifier)];
        btn.textContent = saved ? 'Salvo ✓' : 'Salvar';
        btn.classList.toggle('saved', saved);
        btn.dataset.id = identifier;
    }
    function refreshSaveButtons() {
        document.querySelectorAll('.save-btn[data-id]').forEach(b => markSaveButton(b, b.dataset.id));
    }
    async function toggleSave(item, btn) {
        if (!user) { toast('Entre ou crie uma conta para salvar conteúdos.'); openModal('authModal'); switchTab('login'); return; }
        const ref = db.ref('users/' + user.uid + '/saved/' + safeKey(item.identifier));
        try {
            if (savedMap[safeKey(item.identifier)]) { await ref.remove(); toast('Removido dos salvos.'); }
            else { await ref.set(Object.assign({}, item, { savedAt: Date.now() })); toast('Salvo na sua conta!'); }
        } catch (err) { toast('Não foi possível salvar agora.'); }
    }
    $('modalSaveBtn').addEventListener('click', () => modalItem && toggleSave(modalItem, $('modalSaveBtn')));

    function renderSaved() {
        const list = $('savedList');
        const items = Object.values(savedMap).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
        if (!items.length) { list.innerHTML = '<div class="no-results">Você ainda não salvou nenhum conteúdo. Pesquise e clique em "Salvar".</div>'; return; }
        list.innerHTML = '';
        items.forEach(it => {
            const row = document.createElement('div');
            row.className = 'file-item saved-item';
            row.innerHTML = `
                <img src="${esc(it.thumb)}" class="saved-thumb" alt="" onerror="this.style.visibility='hidden'">
                <div class="file-info">
                    <span class="file-name">${esc(it.title)}</span>
                    <span class="file-meta">${esc(it.mediatype || '')} • ${esc(it.date || '')} • salvo em ${new Date(it.savedAt).toLocaleDateString('pt-BR')}</span>
                </div>
                <div class="file-actions">
                    <button class="file-download-btn" data-act="open">Baixar</button>
                    <button class="file-view-btn" data-act="remove">Remover</button>
                </div>`;
            row.querySelector('[data-act=open]').addEventListener('click', () => {
                closeModal('savedModal');
                window.openArchiveItem(it.identifier, it.title, it.mediatype, it.date, it.description || '', it.thumb);
            });
            row.querySelector('[data-act=remove]').addEventListener('click', () => toggleSave(it));
            list.appendChild(row);
        });
    }
    $('savedBtn').addEventListener('click', () => { renderSaved(); openModal('savedModal'); });

    /* ---------- API pública usada pelo script.js ---------- */
    window.App = {
        toggleSave, markSaveButton,
        setModalItem(item) { modalItem = item; markSaveButton($('modalSaveBtn'), item.identifier); }
    };

    /* ---------- Inicialização do Firebase ---------- */
    applyTheme(DEFAULT_THEME);
    const cfg = window.FIREBASE_CONFIG;
    if (!window.firebase || !cfg || !cfg.apiKey || cfg.apiKey.startsWith('SUA_')) {
        console.warn('Firebase não configurado: preencha firebase-config.js');
        document.querySelectorAll('#guestActions .nav-btn').forEach(b => b.addEventListener('click', () => $('authMsg').textContent = 'Firebase ainda não configurado (firebase-config.js).'));
        return;
    }
    firebase.initializeApp(cfg);
    auth = firebase.auth();
    db = firebase.database();

    db.ref('settings/theme').on('value', snap => applyTheme(snap.val() || DEFAULT_THEME));

    let savedRef = null, profileRef = null;
    auth.onAuthStateChanged(u => {
        user = u;
        if (savedRef) savedRef.off(); if (profileRef) profileRef.off();
        savedMap = {}; profile = null;
        $('guestActions').classList.toggle('hidden', !!u);
        $('userActions').classList.toggle('hidden', !u);
        $('adminBtn').classList.toggle('hidden', !isAdmin());
        if (!isAdmin()) closeModal('adminModal');
        if (!u) { closeModal('profileModal'); closeModal('savedModal'); refreshSaveButtons(); return; }

        profileRef = db.ref('users/' + u.uid + '/profile');
        profileRef.on('value', snap => {
            profile = snap.val();
            if (!profile) {
                const [f, ...l] = (u.displayName || u.email.split('@')[0]).split(' ');
                profile = { firstName: f, lastName: l.join(' ') || '-', email: u.email, avatar: '', createdAt: Date.now() };
                profileRef.set(profile).catch(() => {});
            }
            const av = $('navAvatar');
            if (profile.avatar) { av.src = profile.avatar; av.classList.remove('hidden'); } else av.classList.add('hidden');
        });
        savedRef = db.ref('users/' + u.uid + '/saved');
        savedRef.on('value', snap => {
            savedMap = snap.val() || {};
            refreshSaveButtons();
            if (!$('savedModal').classList.contains('hidden')) renderSaved();
        });
    });
})();

/* Mantém o conteúdo logo abaixo do cabeçalho fixo, mesmo quando ele quebra em duas linhas */
(function () {
    const bar = document.querySelector('.topbar');
    if (!bar) return;
    const sync = () => document.documentElement.style.setProperty('--topbar-h', bar.offsetHeight + 'px');
    sync();
    if (window.ResizeObserver) new ResizeObserver(sync).observe(bar); else window.addEventListener('resize', sync);
})();
