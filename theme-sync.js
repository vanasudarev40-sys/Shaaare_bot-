// theme-sync.js
// Applies `shopSettings` from localStorage and provides a small picker for users.
// User rules: preview on hover/click, save only on "Применить", and holiday-mode is always enabled for users.

(function(){
    const root = document.documentElement;
    const gradientMap = {
        g1: { a: '#E57A44', b: '#251351', name: 'Тёплый закат' }, // warm
        g2: { a: '#112D60', b: '#DD83E0', name: 'Фиолетовый блюз' },
        g3: { a: '#E5A663', b: '#FAEE9E', name: 'Золотой рассвет' },
        ocean: { a: '#0ea5e9', b: '#0f172a', name: 'Ocean' },
        purple: { a: '#7c3aed', b: '#dd77ff', name: 'Purple Neon' },
        green: { a: '#10b981', b: '#a7f3d0', name: 'Green Fresh' }
    };

    const themeMap = {
        'dark': 'theme-dark',
        'light': 'theme-light',
        'ocean': 'theme-ocean',
        'purple': 'theme-purple',
        'green': 'theme-green'
    };

    function clearThemeClasses(){
        Object.values(themeMap).forEach(c => document.body.classList.remove(c));
    }

    function applySettings(settings){
        try {
            // gradient selection
            const g = (settings && settings.gradient) ? settings.gradient : 'g1';
            const sel = gradientMap[g] || gradientMap.g1;
            root.style.setProperty('--gradient-1-from', sel.a);
            root.style.setProperty('--gradient-1-to', sel.b);
            root.style.setProperty('--primary-color', sel.a);

            // theme class (dark/light/presets)
            if (settings && settings.theme) {
                clearThemeClasses();
                const cls = themeMap[settings.theme];
                if (cls) document.body.classList.add(cls);
            }

            // holiday is always on for users
            if (settings && settings.holiday !== false) document.body.classList.add('holiday-mode');
            else document.body.classList.remove('holiday-mode');
        } catch (e) {
            console.warn('theme-sync.applySettings error', e);
        }
    }

    function loadAndApply(){
        try {
            const raw = localStorage.getItem('shopSettings');
            const settings = raw ? JSON.parse(raw) : { gradient: 'g1', theme: 'dark' };
            applySettings({ gradient: settings.gradient || 'g1', theme: settings.theme || 'dark', holiday: settings.holiday !== false });
        } catch (e) {
            console.warn('theme-sync: failed to read shopSettings', e);
        }
    }

    // Build a lightweight modal for users to pick a style (preview-only until saved)
    function openStylePicker(){
        if (document.getElementById('userStyleModal')) return;

        // capture current settings to allow restore on cancel
        let initialSettings = { gradient: 'g1', holiday: true };
        try {
            const raw = localStorage.getItem('shopSettings');
            const s = raw ? JSON.parse(raw) : null;
            if (s && s.gradient) initialSettings.gradient = s.gradient;
        } catch (e) { /* ignore */ }

        const modal = document.createElement('div');
        modal.className = 'user-style-modal';
        modal.id = 'userStyleModal';
        modal.innerHTML = `
            <div class="user-style-content">
                <div class="user-style-header">
                    <h3>Выберите стиль магазина</h3>
                    <button class="close-btn" id="closeUserStyle">&times;</button>
                </div>
                <div style="margin:8px 0; display:flex; gap:8px; align-items:center; justify-content:space-between;">
                    <div style="font-size:13px; color:var(--muted, rgba(255,255,255,0.8))">Тема</div>
                    <div>
                        <button class="btn-secondary theme-switch" data-theme="dark">Темная</button>
                    </div>
                </div>
                <div class="style-options-grid">
                    <button class="style-option" data-id="g1">
                        <div class="preview" style="background: linear-gradient(135deg, ${gradientMap.g1.a}, ${gradientMap.g1.b})"></div>
                        <div class="label">${gradientMap.g1.name}</div>
                    </button>
                    <button class="style-option" data-id="g2">
                        <div class="preview" style="background: linear-gradient(135deg, ${gradientMap.g2.a}, ${gradientMap.g2.b})"></div>
                        <div class="label">${gradientMap.g2.name}</div>
                    </button>
                    <button class="style-option" data-id="g3">
                        <div class="preview" style="background: linear-gradient(135deg, ${gradientMap.g3.a}, ${gradientMap.g3.b})"></div>
                        <div class="label">${gradientMap.g3.name}</div>
                    </button>
                    <button class="style-option" data-id="ocean">
                        <div class="preview" style="background: linear-gradient(135deg, ${gradientMap.ocean.a}, ${gradientMap.ocean.b})"></div>
                        <div class="label">${gradientMap.ocean.name}</div>
                    </button>
                    <button class="style-option" data-id="purple">
                        <div class="preview" style="background: linear-gradient(135deg, ${gradientMap.purple.a}, ${gradientMap.purple.b})"></div>
                        <div class="label">${gradientMap.purple.name}</div>
                    </button>
                    <button class="style-option" data-id="green">
                        <div class="preview" style="background: linear-gradient(135deg, ${gradientMap.green.a}, ${gradientMap.green.b})"></div>
                        <div class="label">${gradientMap.green.name}</div>
                    </button>
                </div>
                <div class="user-style-actions">
                    <button class="btn-secondary" id="userCancel">Отмена</button>
                    <button class="btn-primary" id="userSave">Применить</button>
                </div>
            </div>`;

        document.body.appendChild(modal);

        const opts = modal.querySelectorAll('.style-option');
        // current theme selection
        if (!initialSettings.theme) initialSettings.theme = (function(){ try{ const raw = localStorage.getItem('shopSettings'); const s = raw?JSON.parse(raw):null; return (s && s.theme) ? s.theme : 'dark'; }catch(e){return 'dark';}})();

        opts.forEach(o => {
            if (o.dataset.id === initialSettings.gradient) o.classList.add('selected');
            // preview on click
            o.addEventListener('click', () => {
                opts.forEach(x => x.classList.remove('selected'));
                o.classList.add('selected');
                applySettings({ gradient: o.dataset.id, theme: initialSettings.theme, holiday: true });
            });
            // preview on hover
            o.addEventListener('mouseenter', () => applySettings({ gradient: o.dataset.id, theme: initialSettings.theme, holiday: true }));
            // revert on leave to currently selected (or initial)
            o.addEventListener('mouseleave', () => {
                const sel = modal.querySelector('.style-option.selected');
                const gid = sel ? sel.dataset.id : initialSettings.gradient;
                applySettings({ gradient: gid, theme: initialSettings.theme, holiday: true });
            });
        });

        // theme switches
        const themeButtons = modal.querySelectorAll('.theme-switch');
        themeButtons.forEach(tb => {
            if (tb.dataset.theme === initialSettings.theme) tb.classList.add('selected');
            tb.addEventListener('click', () => {
                themeButtons.forEach(x => x.classList.remove('selected'));
                tb.classList.add('selected');
                initialSettings.theme = tb.dataset.theme;
                // reapply currently selected gradient with new theme
                const sel = modal.querySelector('.style-option.selected');
                const gid = sel ? sel.dataset.id : initialSettings.gradient;
                applySettings({ gradient: gid, theme: initialSettings.theme, holiday: true });
            });
        });

        // handlers
        modal.querySelector('#closeUserStyle').addEventListener('click', () => closeModal(true));
        modal.querySelector('#userCancel').addEventListener('click', () => closeModal(true));
        modal.querySelector('#userSave').addEventListener('click', () => {
            const sel = modal.querySelector('.style-option.selected');
            const gid = sel ? sel.dataset.id : initialSettings.gradient;
            const settings = { gradient: gid, theme: initialSettings.theme || 'dark', holiday: true };
            try { localStorage.setItem('shopSettings', JSON.stringify(settings)); } catch (e) { console.warn('theme-sync: failed to save', e); }
            applySettings(settings);
            closeModal(false);
        });

        function closeModal(restoreInitial = true){
            const m = document.getElementById('userStyleModal');
            if (m) m.remove();
            if (restoreInitial) applySettings(initialSettings);
        }
    }

    // expose
    window.openStylePicker = openStylePicker;

    // init
    loadAndApply();

    /* --- Sparkles effect for header buttons --- */
    function createSpark(x, y, color) {
        const s = document.createElement('span');
        s.className = 'spark';
        s.style.left = (x - 4) + 'px';
        s.style.top = (y - 4) + 'px';
        const size = 4 + Math.floor(Math.random() * 6);
        s.style.width = size + 'px';
        s.style.height = size + 'px';
        s.style.borderRadius = (size / 2) + 'px';
        const dur = 500 + Math.floor(Math.random() * 700);
        s.style.animationDuration = dur + 'ms';
        if (color) s.style.boxShadow = `0 0 8px ${color}`;
        document.body.appendChild(s);
        s.addEventListener('animationend', () => s.remove());
        return s;
    }

    function burstSparksAtRect(rect, color) {
        for (let i = 0; i < 8; i++) {
            const x = rect.left + Math.random() * rect.width;
            const y = rect.top + Math.random() * rect.height;
            createSpark(x, y, color);
        }
    }

    function attachSparkListeners() {
        const btns = document.querySelectorAll('.header-btn');
        if (!btns) return;
        const cssPrimary = getComputedStyle(document.documentElement).getPropertyValue('--primary-color') || '#fff';

        btns.forEach(btn => {
            btn.addEventListener('mouseenter', (e) => {
                const rect = btn.getBoundingClientRect();
                burstSparksAtRect(rect, cssPrimary.trim());
            });

            let throttle = false;
            btn.addEventListener('mousemove', (e) => {
                if (throttle) return;
                throttle = true;
                createSpark(e.clientX, e.clientY, cssPrimary.trim());
                setTimeout(() => throttle = false, 90);
            });
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', attachSparkListeners);
    } else {
        attachSparkListeners();
    }

})();
