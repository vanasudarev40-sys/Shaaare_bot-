// Force empty store: clear any demo products and do not load sample data
// Set to `false` in production so admin-saved products persist across reloads.
const FORCE_EMPTY_STORE = false;
// Toggle developer UI blockers panel (set false to remove the panel)
const SHOW_UI_BLOCKERS = false;

let productsData = [];

if (FORCE_EMPTY_STORE) {
    try {
        localStorage.removeItem('products');
        localStorage.removeItem('adminProducts');
    } catch (e) {
        console.warn('Could not clear localStorage:', e);
    }
    productsData = [];
} else {
    // Load products from localStorage if present
    productsData = JSON.parse(localStorage.getItem('products')) || [];

    // If no products provided by admin, you can enable demo data here (disabled by default)
}

// Состояние приложения
let cart = JSON.parse(localStorage.getItem('cart')) || [];
// ensure existing cart items have `selected` flag (default true)
try { cart.forEach(i => { if (typeof i.selected === 'undefined') i.selected = true; }); } catch(e) {}

// Normalize legacy cart structure: expand items with `sizes` arrays into separate cart entries per size.
function normalizeCartStructure() {
    try {
        const map = {};
        (cart || []).forEach(item => {
            if (Array.isArray(item.sizes) && item.sizes.length) {
                item.sizes.forEach(s => {
                    // support legacy formats: sizes array may contain strings (e.g. ['S','M'])
                    // or objects with { size, quantity }.
                    const entry = (s && typeof s === 'object') ? s : { size: String(s || '').trim(), quantity: 1 };
                    const sizeVal = entry.size || '';
                    const qtyVal = (typeof entry.quantity === 'number' && Number.isFinite(entry.quantity)) ? entry.quantity : (entry.quantity ? Number(entry.quantity) : 1);
                    const key = `${item.id}::${sizeVal||''}::${item.color||''}`;
                    if (!map[key]) {
                        map[key] = Object.assign({}, item, {
                            quantity: qtyVal || 1,
                            size: sizeVal || null,
                            color: item.color || null,
                            sizes: undefined,
                            cartKey: key,
                            selected: typeof item.selected === 'undefined' ? true : item.selected
                        });
                    } else {
                        map[key].quantity = (map[key].quantity || 0) + (qtyVal || 1);
                    }
                });
            } else {
                const key = `${item.id}::${item.size||''}::${item.color||''}`;
                if (!map[key]) {
                    map[key] = Object.assign({}, item, {
                        quantity: item.quantity || item.qty || 0,
                        size: item.size || null,
                        color: item.color || null,
                        sizes: undefined,
                        cartKey: key,
                        selected: typeof item.selected === 'undefined' ? true : item.selected
                    });
                } else {
                    map[key].quantity = (map[key].quantity || 0) + (item.quantity || 0);
                }
            }
        });
        cart = Object.values(map);
        saveCart();
    } catch (e) { console.warn('normalizeCartStructure failed', e); }
}
try { normalizeCartStructure(); } catch(e){}
let favorites = JSON.parse(localStorage.getItem('favorites')) || [];
// compare feature removed: keep empty array to avoid undefined references
let compare = [];
let currentCategory = 'all';
let filteredProducts = [...productsData];
let currentSlide = 0;

// Small global helper to escape HTML in any template insertion (ensure defined early)
function escapeHtml(s){
    try { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    catch(e){ return ''+s; }
}

// Элементы DOM
const productsGrid = document.getElementById('productsGrid');
const cartModal = document.getElementById('cartModal');
const favoritesModal = document.getElementById('favoritesModal');
const compareModal = null; // compare modal removed
const productModal = document.getElementById('productModal');
const checkoutModal = document.getElementById('checkoutModal');

const cartCount = document.getElementById('cartCount');
const favoritesCount = document.getElementById('favoritesCount');
const compareCount = null; // compare feature removed

const cartItems = document.getElementById('cartItems');
const favoritesItems = document.getElementById('favoritesItems');
const compareItems = null; // compare feature removed
const productDetails = document.getElementById('productDetails');

const totalPrice = document.getElementById('totalPrice');
const searchInput = document.getElementById('searchInput');
const searchBtn = document.getElementById('searchBtn');
const sortSelect = document.getElementById('sortSelect');

const cartBtn = document.getElementById('cartBtn');
    const profileBtn = document.getElementById('profileBtn');
    const profileModal = document.getElementById('profileModal');
    const closeProfileBtn = document.getElementById('closeProfileBtn');
    const saveProfileBtn = document.getElementById('saveProfileBtn');
    const profileName = document.getElementById('profileName');
    const profileSurname = document.getElementById('profileSurname');
    const profilePhone = document.getElementById('profilePhone');
    const addressesList = document.getElementById('addressesList');
    const addAddressBtn = document.getElementById('addAddressBtn');
    const newAddressInput = document.getElementById('newAddress');
    const ordersHistory = document.getElementById('ordersHistory');
    let profileEditing = false;

    // Профиль: открытие модала и загрузка данных
    if (profileBtn && profileModal) {
        profileBtn.addEventListener('click', async () => {
            try {
                openModalSafely(profileModal);
                // load profile from server or local
                const prof = await loadProfile();
                profileName && (profileName.value = prof.name || '');
                profileSurname && (profileSurname.value = prof.surname || '');
                profilePhone && (profilePhone.value = prof.phone || '');
                try { profilePhone && profilePhone.dispatchEvent && profilePhone.dispatchEvent(new Event('input')); } catch(e) {}
                // unauthorized hint: show when no name, email and phone
                const authHint = document.getElementById('profileAuthHint');
                if (authHint) {
                    const unauth = !((prof.name && prof.name.trim()) || (prof.email && prof.email.trim()) || (prof.phone && prof.phone.trim()));
                    authHint.style.display = unauth ? 'block' : 'none';
                }
                renderAddresses(prof.addresses || []);
                // set edit mode: if user has no stored profile data, open in edit mode
                setProfileEditMode(!((prof.name && prof.name.trim()) || (prof.email && prof.email.trim()) || (prof.phone && prof.phone.trim()) || (prof.addresses && prof.addresses.length)));
                // Pre-fetch orders so history renders reliably when user switches to that tab
                try {
                    const ordersContainer = document.getElementById('ordersHistory');
                    if (ordersContainer) {
                        ordersContainer.innerHTML = '<div class="orders-skeleton">' + Array.from({length:3}).map(()=>'<div class="order-skel"><div class="skel-line"></div></div>').join('') + '</div>';
                        const res = await fetch('/orders');
                        const orders = res.ok ? await res.json() : [];
                        renderOrdersHistory(orders);
                        ordersContainer.dataset.loaded = '1';
                    }
                } catch(e) { /* ignore prefetch errors */ }
                // default to Profile tab
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'tab-profile'));
                document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-profile'));
                // keep orders panel lazy-loaded but do not permanently hide it here
                // (visibility will be controlled when the Orders tab is opened)
                const ordersEl = document.getElementById('ordersHistory'); if (ordersEl) { try { ordersEl.style.display = ''; } catch(e){} }
            } catch (err) {
                console.warn('open profile failed', err);
            }
        });
    }
    if (closeProfileBtn && profileModal) closeProfileBtn.addEventListener('click', () => closeModalSafely(profileModal));

    // Toggle edit/save behavior: when not editing, button switches to edit mode; when editing, button saves
    function setProfileEditMode(editing) {
        profileEditing = !!editing;
        try {
            if (profileName) profileName.disabled = !profileEditing;
            if (profileSurname) profileSurname.disabled = !profileEditing;
            if (profilePhone) profilePhone.disabled = !profileEditing;
            if (newAddressInput) newAddressInput.disabled = !profileEditing;
            if (addAddressBtn) addAddressBtn.disabled = !profileEditing;
            if (addressesList) {
                // Keep "Сделать основным" buttons enabled so user can change primary without full edit mode
                addressesList.querySelectorAll('button').forEach(b => {
                    if (b.classList.contains('btn-set-default')) {
                        b.disabled = false;
                    } else {
                        b.disabled = !profileEditing;
                    }
                });
                // radio inputs for primary selection should remain interactive
                addressesList.querySelectorAll('input[name="profile-address-radio"]').forEach(r => r.disabled = false);
            }
            if (saveProfileBtn) saveProfileBtn.textContent = profileEditing ? 'Сохранить' : 'Редактировать профиль';
            const cancelBtn = document.getElementById('cancelProfileBtn'); if (cancelBtn) cancelBtn.style.display = profileEditing ? 'inline-block' : 'none';
            // Toggle visual editing class on modal so CSS can show muted inputs when not editing
            try { if (profileModal) profileModal.classList.toggle('editing', profileEditing); } catch(e) {}
        } catch (e) {}
    }

    if (saveProfileBtn) {
        saveProfileBtn.addEventListener('click', async (ev) => {
            try { ev && ev.stopPropagation && ev.stopPropagation(); } catch (e) {}
            // If currently not editing, switch to editing mode
            if (!profileEditing) { setProfileEditMode(true); return; }
            // Otherwise, collect data and save
            const payload = { name: profileName?.value || '', surname: profileSurname?.value || '', phone: profilePhone?.value || '', addresses: currentAddresses() };
            try { await saveProfile(payload); showNotification('Профиль сохранён', 'success'); setProfileEditMode(false); } catch (e) { showNotification('Ошибка сохранения профиля', 'error'); }
        });
    }
    // New address modal flow and tabbed profile UI
    const openAddAddressBtn = document.getElementById('openAddAddressBtn');
    const addressModal = document.getElementById('addressModal');
    const closeAddressModal = document.getElementById('closeAddressModal');
    const addrCity = document.getElementById('addrCity');
    const addrText = document.getElementById('addrText');
    const saveAddrBtn = document.getElementById('saveAddrBtn');
    const cancelAddrBtn = document.getElementById('cancelAddrBtn');
    const ordersSortSelect = document.getElementById('ordersSortSelect');
    // toggleOrdersVisibility removed — history should always be visible when tab opened
    const toggleOrdersVisibility = null;
    const openTabButtons = Array.from(document.querySelectorAll('.tab-btn'));
    const cancelProfileBtn = document.getElementById('cancelProfileBtn');

    // Open add-address modal
    if (openAddAddressBtn && addressModal) {
        openAddAddressBtn.addEventListener('click', () => {
            addrCity.value = '';
            addrText.value = '';
            addressModal.classList.add('active');
            addressModal.setAttribute('aria-hidden', 'false');
            addressModal.dataset.editId = '';
        });
    }
    if (closeAddressModal) closeAddressModal.addEventListener('click', () => { addressModal.classList.remove('active'); addressModal.setAttribute('aria-hidden','true'); });
    if (cancelAddrBtn) cancelAddrBtn.addEventListener('click', () => { addressModal.classList.remove('active'); addressModal.setAttribute('aria-hidden','true'); });

    // Save address from modal (add or edit)
    if (saveAddrBtn) saveAddrBtn.addEventListener('click', async () => {
        const city = (addrCity.value || '').trim();
        const text = (addrText.value || '').trim();
        if (!text && !city) { showNotification('Заполните город или адрес', 'warning'); return; }
        const list = currentAddresses();
        const id = addressModal.dataset.editId;
        const full = city ? (city + ', ' + text) : text;
        if (id) {
            // edit existing
            const newList = list.map(a => (String(a.id) === String(id) ? { ...a, text: full } : a));
            renderAddresses(newList);
            try { await saveProfile({ name: profileName?.value||localStorage.getItem('profile.name')||'', surname: profileSurname?.value||localStorage.getItem('profile.surname')||'', phone: profilePhone?.value||localStorage.getItem('profile.phone')||'', addresses: newList }); } catch(e) {}
        } else {
            const item = { id: 'addr-' + Date.now(), text: full, primary: list.length === 0 };
            list.push(item);
            renderAddresses(list);
            try { await saveProfile({ name: profileName?.value||localStorage.getItem('profile.name')||'', surname: profileSurname?.value||localStorage.getItem('profile.surname')||'', phone: profilePhone?.value||localStorage.getItem('profile.phone')||'', addresses: list }); } catch(e) {}
        }
        addressModal.classList.remove('active'); addressModal.setAttribute('aria-hidden','true');
        showNotification('Адрес сохранён', 'success');
    });

    // Enter key behaviors in address modal: allow quick paste like "Город, улица..." or press Enter to save
    if (addrText) {
        addrText.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = (addrText.value || '').trim();
                if (val && val.includes(',')) {
                    const parts = val.split(',').map(s=>s.trim());
                    if (parts.length > 1) {
                        try { addrCity.value = parts[0] || addrCity.value || ''; } catch(e){}
                        try { addrText.value = parts.slice(1).join(', ') || ''; } catch(e){}
                    }
                } else if (val && !(addrCity.value && addrCity.value.trim())) {
                    // If user typed only a city (no comma) and city field is empty — use it as city
                    try { addrCity.value = val; addrText.value = ''; } catch(e){}
                }
                // trigger save
                try { saveAddrBtn && saveAddrBtn.click(); } catch(e){}
            }
        });
    }
    if (addrCity) {
        addrCity.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addrText.focus(); } });
    }

    // Cancel profile edits: reload profile values and exit edit mode
    if (cancelProfileBtn) cancelProfileBtn.addEventListener('click', async () => {
        try {
            const prof = await loadProfile();
            if (profileName) profileName.value = prof.name || '';
            if (profileSurname) profileSurname.value = prof.surname || '';
            if (profilePhone) profilePhone.value = prof.phone || '';
            renderAddresses(prof.addresses || []);
            setProfileEditMode(false);
        } catch (e) { showNotification('Не удалось отменить изменения', 'error'); }
    });

    // Tab switching logic
    openTabButtons.forEach(btn => btn.addEventListener('click', async (e) => {
        const target = btn.dataset.tab;
        openTabButtons.forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === target));
        // when switching to orders, lazy-load orders
        if (target === 'tab-orders') {
            const container = document.getElementById('ordersHistory');
            if (container) container.style.display = '';
            if (container && !container.dataset.loaded) {
                container.innerHTML = '<div class="orders-skeleton">' + Array.from({length:3}).map(()=>'<div class="order-skel"><div class="skel-line"></div></div>').join('') + '</div>';
                try {
                    const res = await fetch('/orders');
                    const orders = res.ok ? await res.json() : [];
                    renderOrdersHistory(orders);
                    container.dataset.loaded = '1';
                    container.style.display = '';
                } catch (e) {
                    container.innerHTML = '<div class="empty-state">Ошибка загрузки истории</div>';
                    container.style.display = '';
                }
            }
        }
    }));

    // Orders sort and toggle
    if (ordersSortSelect) ordersSortSelect.addEventListener('change', async () => {
        const container = document.getElementById('ordersHistory');
        if (!container) return;
        try {
            const res = await fetch('/orders');
            let orders = res.ok ? await res.json() : [];
            switch (ordersSortSelect.value) {
                case 'old': orders = orders.reverse(); break;
                case 'price-high': orders = orders.sort((a,b) => ((b.totals?.total||0) - (a.totals?.total||0))); break;
                case 'price-low': orders = orders.sort((a,b) => ((a.totals?.total||0) - (b.totals?.total||0))); break;
                default: break;
            }
            renderOrdersHistory(orders);
        } catch (e) { showNotification('Ошибка сортировки заказов', 'error'); }
    });
    // history visibility toggle removed — do nothing here

    // Phone input mask: simple +7 (000) 000-00-00
    if (profilePhone) {
        profilePhone.addEventListener('input', (e) => {
            let v = e.target.value.replace(/\D/g,'');
            if (v.startsWith('8')) v = '7' + v.slice(1);
            if (!v) { e.target.value = ''; return; }
            if (v.length > 11) v = v.slice(0,11);
            let out = '+' + (v[0] || '7');
            if (v.length > 1) out += ' (' + (v.slice(1,4) || '') + ')';
            if (v.length >= 4) out += ' ' + (v.slice(4,7) || '');
            if (v.length >= 7) out += '-' + (v.slice(7,9) || '');
            if (v.length >= 9) out += '-' + (v.slice(9,11) || '');
            e.target.value = out;
        });
    }

    // Helper to try parse simple address text into city + rest
    function parseAddressText(text) {
        if (!text) return { city: '', address: text };
        const parts = text.split(',').map(s=>s.trim()).filter(Boolean);
        return { city: parts[0]||'', address: parts.slice(1).join(', ') || parts[0] || '' };
    }

    // Autofill checkout city/address from saved profile primary address (no address chooser)
    async function populateCheckoutAddressSelect() {
        try {
            const cityEl = document.getElementById('customerCity');
            const addressEl = document.getElementById('customerAddress');
            const nameEl = document.getElementById('customerName');
            const surnameEl = document.getElementById('customerSurname');
            const phoneEl = document.getElementById('customerPhone');
            if (!cityEl || !addressEl) return;
            const prof = await loadProfile();
            // Prefill basic customer details
            if (nameEl && (!nameEl.value || !nameEl.value.trim())) {
                const parts = (prof.name||'').split(' ');
                nameEl.value = parts[0] || prof.name || '';
            }
            if (surnameEl && (!surnameEl.value || !surnameEl.value.trim())) surnameEl.value = prof.surname || '';
            if (phoneEl && (!phoneEl.value || !phoneEl.value.trim())) phoneEl.value = prof.phone || '';
            // Fill primary address if available
            try {
                const primary = (prof.addresses||[]).find(a => a.primary) || (prof.addresses||[])[0];
                if (primary && primary.text) {
                    const parsed = parseAddressText(primary.text||'');
                    if (parsed.city) cityEl.value = parsed.city;
                    if (parsed.address) addressEl.value = parsed.address;
                }
            } catch (e) {}
            // Dispatch input events so masks/validation run when values are set programmatically
            try { [nameEl, surnameEl, phoneEl, cityEl, addressEl].forEach(el=>el && el.dispatchEvent && el.dispatchEvent(new Event('input'))); } catch(e) {}
        } catch (e) { /* ignore */ }
    }

    function renderOrdersHistory(orders) {
        if (!ordersHistory) return;
        if (!Array.isArray(orders) || !orders.length) {
            ordersHistory.innerHTML = '<div class="empty-state">📦 Заказов пока нет</div>';
            return;
        }

        // Split orders into completed (paid) and pending/other
        const completed = (orders || []).filter(o => {
            const raw = (o.payment && o.payment.status) ? String(o.payment.status).toLowerCase() : '';
            return raw.includes('succ') || raw.includes('paid') || raw.includes('succeeded');
        });
        const pending = (orders || []).filter(o => !completed.includes(o));

        const renderList = (list) => list.map(o => {
            const raw = (o.payment && o.payment.status) ? String(o.payment.status).toLowerCase() : '';
            let statusClass = 'pending';
            let statusLabel = '⏳ В ожидании';
            if (raw.includes('succ') || raw.includes('paid') || raw.includes('succeeded')) {
                statusClass = 'succeeded';
                statusLabel = '✓ Доставлено';
            }
            if (raw.includes('cancel') || raw.includes('canc')) {
                statusClass = 'canceled';
                statusLabel = '✘ Отменено';
            }
            if (raw.includes('process') || raw.includes('ship')) {
                statusClass = 'processing';
                statusLabel = '🚚 В пути';
            }
            const total = o.totals?.total || 0;
            const created = o.createdAt ? new Date(o.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
            // Count unique items by id to avoid duplicated entries inflating counts
            const itemsArr = Array.isArray(o.items) ? o.items : [];
            const byId = {};
            itemsArr.forEach(it => {
                const id = (it && (it.id || it.sku || it.productId)) ? String(it.id || it.sku || it.productId) : JSON.stringify(it);
                const qty = Number(it.quantity || it.qty || 1) || 0;
                byId[id] = (byId[id] || 0) + qty;
            });
            const itemsCount = Object.values(byId).reduce((s, v) => s + v, 0);
            return `
                <div class="order-card">
                    <div class="order-meta">
                        <div style="display:flex; align-items:center; gap:12px; justify-content:space-between;">
                            <div class="order-header">Заказ № ${o.id || ''}</div>
                            <div class="order-status ${statusClass}" style="font-weight:700; font-size:13px;">${statusLabel}</div>
                        </div>
                        <div style="color: var(--profile-text-dim); font-size: 13px;">📅 ${created}   |   💰 ${total} ₽</div>
                        <div style="color: var(--profile-text-dim); font-size: 13px;">📦 Товары: ${itemsCount} шт.</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:800; font-size:24px; color: var(--profile-accent); margin-bottom:12px;">${total} ₽</div>
                        <div class="order-actions">
                            <button class="btn-gradient" data-order="${o.id}" data-act="repeat" title="Добавить товары в корзину">🔁 Повторить заказ</button>
                            <button class="btn-gradient" data-order="${o.id}" data-act="details">📦 Отслеживание</button>
                        </div>
                    </div>
                </div>`;
        }).join('');

        let out = '';
        if (completed.length) {
            out += `<h4 style="margin-bottom:8px;">Оплаченные заказы</h4><div class="orders-list">${renderList(completed)}</div>`;
        }
        if (pending.length) {
            out += `<h4 style="margin:18px 0 8px;">Ожидающие / другие заказы</h4><div class="orders-list">${renderList(pending)}</div>`;
        }

        ordersHistory.innerHTML = out || '<div class="empty-state">📦 Заказов пока нет</div>';

        // attach actions
        ordersHistory.querySelectorAll('button[data-act]').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-order');
                const act = btn.getAttribute('data-act');
                if (act === 'repeat') repeatOrder(id);
                if (act === 'details') showOrderDetails(id);
            });
        });
    }

    function renderAddresses(addrs) {
        if (!addressesList) return;
        const list = (addrs||[]);
        if (!list.length) {
            addressesList.innerHTML = 'Адресов пока нет';
            localStorage.setItem('profile.addresses', JSON.stringify(list));
            return;
        }
        const html = list.map(a => {
            const id = a.id || ('addr-' + Date.now() + Math.floor(Math.random()*1000));
            a.id = id;
            const isPrimary = !!a.primary;
            const primaryBadge = isPrimary ? `<div class="address-badge">Основной</div>` : '';
            return `
                <div class="address-card" data-id="${id}">
                    <div class="addr-main">
                        ${primaryBadge}
                        <div>
                            <div class="addr-text">${(a.text||'').replace(/</g,'&lt;')}</div>
                            <div class="addr-meta">${isPrimary ? 'Используется по умолчанию' : ''}</div>
                        </div>
                    </div>
                    <div class="address-actions">
                        <button class="btn-small btn-set-default" data-id="${id}" ${isPrimary? 'disabled':''}>${isPrimary? 'Основной':'Сделать основным'}</button>
                        <button class="btn-small btn-edit-addr" data-id="${id}">Редактировать</button>
                        <button class="btn-small btn-delete-addr" data-id="${id}">Удалить</button>
                    </div>
                </div>`;
        }).join('');
        addressesList.innerHTML = html;
        // wire actions
        addressesList.querySelectorAll('.btn-set-default').forEach(b => b.addEventListener('click', (ev) => {
            try{ ev && ev.stopPropagation && ev.stopPropagation(); ev && ev.preventDefault && ev.preventDefault(); }catch(e){}
            const id = ev.currentTarget.dataset.id;
            const newList = (list||[]).map(x => ({ ...x, primary: String(x.id) === String(id) }));
            renderAddresses(newList);
            try { localStorage.setItem('profile.addresses', JSON.stringify(newList)); } catch (e) {}
        }));
            addressesList.querySelectorAll('.btn-set-default').forEach(b => b.addEventListener('click', async (ev) => {
                try{ ev && ev.stopPropagation && ev.stopPropagation(); ev && ev.preventDefault && ev.preventDefault(); }catch(e){}
                const id = ev.currentTarget.dataset.id;
                const newList = (list||[]).map(x => ({ ...x, primary: String(x.id) === String(id) }));
                renderAddresses(newList);
                try {
                    const prof = { name: profileName?.value||localStorage.getItem('profile.name')||'', surname: profileSurname?.value||localStorage.getItem('profile.surname')||'', phone: profilePhone?.value||localStorage.getItem('profile.phone')||'', addresses: newList };
                    await saveProfile(prof);
                } catch (e) { try { localStorage.setItem('profile.addresses', JSON.stringify(newList)); } catch(e){} }
            }));
        // Edit address
        addressesList.querySelectorAll('.btn-edit-addr').forEach(b => b.addEventListener('click', (ev) => {
            try{ ev && ev.stopPropagation && ev.stopPropagation(); ev && ev.preventDefault && ev.preventDefault(); }catch(e){}
            const id = ev.currentTarget.dataset.id;
            const addr = (list||[]).find(x => String(x.id) === String(id));
            if (!addr) return;
            // parse city and address
            const parts = (addr.text||'').split(',').map(s=>s.trim());
            const city = parts.length>1 ? parts[0] : '';
            const rest = parts.length>1 ? parts.slice(1).join(', ') : parts[0] || '';
            try { document.getElementById('addrCity').value = city; document.getElementById('addrText').value = rest; } catch(e){}
            const addressModalEl = document.getElementById('addressModal');
            if (addressModalEl) { addressModalEl.classList.add('active'); addressModalEl.setAttribute('aria-hidden','false'); addressModalEl.dataset.editId = id; }
        }));
        addressesList.querySelectorAll('.btn-delete-addr').forEach(b => b.addEventListener('click', (ev) => {
            try{ ev && ev.stopPropagation && ev.stopPropagation(); ev && ev.preventDefault && ev.preventDefault(); }catch(e){}
            const id = ev.currentTarget.dataset.id;
            const newList = (list||[]).filter(x => String(x.id) !== String(id));
            renderAddresses(newList);
            try {
                const prof = { name: profileName?.value||localStorage.getItem('profile.name')||'', surname: profileSurname?.value||localStorage.getItem('profile.surname')||'', phone: profilePhone?.value||localStorage.getItem('profile.phone')||'', addresses: newList };
                saveProfile(prof);
            } catch (e) { try { localStorage.setItem('profile.addresses', JSON.stringify(newList)); } catch(e){} }
        }));
        addressesList.querySelectorAll('input[name="profile-address-radio"]').forEach(r => r.addEventListener('change', (ev) => {
            try{ ev && ev.stopPropagation && ev.stopPropagation(); }catch(e){}
            const id = ev.currentTarget.dataset.id;
            const newList = (list||[]).map(x => ({ ...x, primary: String(x.id) === String(id) }));
            try {
                const prof = { name: profileName?.value||localStorage.getItem('profile.name')||'', surname: profileSurname?.value||localStorage.getItem('profile.surname')||'', phone: profilePhone?.value||localStorage.getItem('profile.phone')||'', addresses: newList };
                saveProfile(prof);
            } catch(e) { try { localStorage.setItem('profile.addresses', JSON.stringify(newList)); } catch(e){} }
        }));
        localStorage.setItem('profile.addresses', JSON.stringify(list));
    }
    function currentAddresses() { return JSON.parse(localStorage.getItem('profile.addresses') || '[]'); }

    async function loadProfile() {
        const local = { name: localStorage.getItem('profile.name')||'', surname: localStorage.getItem('profile.surname')||'', phone: localStorage.getItem('profile.phone')||'', addresses: currentAddresses() };
        try {
            const r = await fetch('/profile');
            if (r.ok) {
                try {
                    const body = await r.json();
                    return {
                            name: (preferLocal && local.name) ? local.name : ((body && body.name) ? body.name : local.name),
                            surname: (preferLocal && local.surname) ? local.surname : ((body && (body.surname !== undefined)) ? body.surname : local.surname),
                            phone: (preferLocal && local.phone) ? local.phone : ((body && body.phone) ? body.phone : local.phone),
                            addresses: (preferLocal && Array.isArray(local.addresses) && local.addresses.length) ? local.addresses : ((body && Array.isArray(body.addresses) && body.addresses.length) ? body.addresses : local.addresses)
                        };
                } catch (e) {
                    return local;
                }
            }
        } catch (e) {}
        return local;
    }
    async function saveProfile(p) {
        try { await fetch('/profile', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(p) }); } catch (e) {}
        localStorage.setItem('profile.name', p.name||''); localStorage.setItem('profile.surname', p.surname||''); localStorage.setItem('profile.phone', p.phone||''); localStorage.setItem('profile.addresses', JSON.stringify(p.addresses||[]));
    }

    function repeatOrder(orderId) {
        try {
            fetch('/orders').then(r=>r.json()).then(list=>{
                const o = (list||[]).find(x=>String(x.id)===String(orderId));
                if (!o || !Array.isArray(o.items)) return showNotification('Не удалось повторить заказ', 'warning');
                // Add items to cart
                o.items.forEach(item => {
                    // always use addToCart so per-size/per-color entries are preserved
                    for (let i=0;i<(item.quantity||1);i++) addToCart(item.id, { size: item.size, color: item.color });
                });
                saveCart();
                showNotification('Товары добавлены в корзину! Открываю оформление', 'success');
                // Close profile and open checkout (prefill) so user can quickly pay
                setTimeout(() => {
                    try { closeModalSafely(profileModal); } catch(e) {}
                    try {
                        const modal = document.getElementById('checkoutModal');
                        const checkoutItems = document.getElementById('checkoutItems');
                        const checkoutTotalEl = document.getElementById('checkoutTotal');
                        if (modal && checkoutItems) {
                            const subtotal = cart.reduce((sum, item) => sum + (item.price * (item.quantity || item.qty || 1)), 0);
                            checkoutItems.innerHTML = cart.map(item => {
                                const qty = item.quantity || item.qty || 1;
                                const price = item.price || 0;
                                return `\n                    <div class="checkout-item">\n                        <span class="checkout-item-name">${item.title}</span>\n                        <span class="checkout-item-qty">x${qty}</span>\n                        <span class="checkout-item-price">${(price*qty).toLocaleString()} ₽</span>\n                    </div>`;
                            }).join('');
                            if (checkoutTotalEl) checkoutTotalEl.textContent = subtotal.toLocaleString() + ' ₽';
                            try { populateCheckoutAddressSelect(); } catch (e) {}
                            try { setupCheckoutValidation && setupCheckoutValidation(); } catch(e){}
                            try { openModalSafely(modal, () => {}); } catch(e) { modal.classList.add('active'); }
                        }
                    } catch (e) { console.warn('Could not open checkout after repeat', e); }
                }, 300);
            });
        } catch (e) {
            showNotification('Ошибка повторения заказа', 'error');
        }
    }
    function showOrderDetails(orderId) {
        try {
            fetch('/orders').then(r=>r.json()).then(list=>{
                const o=(list||[]).find(x=>String(x.id)===String(orderId));
                if (!o) return showNotification('Заказ не найден', 'warning');
                
                // Build timeline based on status
                const raw = (o.payment && o.payment.status) ? String(o.payment.status).toLowerCase() : '';
                let stage = 1; // 1=ordered, 2=packing, 3=shipping, 4=delivered
                if (raw.includes('process') || raw.includes('pack')) stage = 2;
                if (raw.includes('ship') || raw.includes('transit')) stage = 3;
                if (raw.includes('succ') || raw.includes('deliv')) stage = 4;
                
                const stages = [
                    { icon: '📝', label: 'Заказ оформлен', active: stage >= 1 },
                    { icon: '📦', label: 'Упаковывается', active: stage >= 2 },
                    { icon: '🚚', label: 'В пути', active: stage >= 3 },
                    { icon: '✅', label: 'Доставлен', active: stage >= 4 }
                ];
                
                const timelineHTML = `
                    <div style="padding: 24px; background: var(--profile-card); border-radius: 14px; max-width: 600px; margin: 0 auto;">
                        <h3 style="color: #FFF; margin-bottom: 20px; text-align: center;">Отслеживание заказа № ${o.id}</h3>
                        <div style="display: flex; justify-content: space-between; align-items: center; position: relative; margin-bottom: 24px;">
                            <div style="position: absolute; top: 20px; left: 0; right: 0; height: 4px; background: rgba(255,255,255,0.1); z-index: 0;"></div>
                            ${stages.map((s, i) => `
                                <div style="position: relative; z-index: 1; text-align: center; flex: 1;">
                                    <div style="width: 40px; height: 40px; border-radius: 50%; background: ${s.active ? 'var(--profile-accent)' : 'rgba(255,255,255,0.1)'}; display: flex; align-items: center; justify-content: center; margin: 0 auto 8px; font-size: 20px; transition: all 0.3s ease; ${s.active ? 'box-shadow: 0 0 20px rgba(168, 85, 247, 0.6);' : ''}">${s.icon}</div>
                                    <div style="font-size: 12px; color: ${s.active ? '#FFF' : 'var(--profile-text-dim)'}; font-weight: ${s.active ? '600' : '400'};">${s.label}</div>
                                </div>
                            `).join('')}
                        </div>
                        <div style="text-align: center; margin-top: 20px;">
                            <button onclick="this.closest('[role=dialog]')?.remove()" style="padding: 10px 24px; background: var(--profile-accent); border: none; border-radius: 10px; color: #FFF; font-weight: 600; cursor: pointer;">Закрыть</button>
                        </div>
                    </div>
                `;
                
                // Create modal overlay
                const overlay = document.createElement('div');
                overlay.setAttribute('role', 'dialog');
                overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.85); display: flex; align-items: center; justify-content: center; z-index: 10000; backdrop-filter: blur(8px);';
                overlay.innerHTML = timelineHTML;
                overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
                document.body.appendChild(overlay);
            });
        } catch (e) {
            showNotification('Ошибка загрузки деталей', 'error');
        }
    }
const favoritesBtn = document.getElementById('favoritesBtn');
const compareBtn = null;

const closeCartBtn = document.getElementById('closeCartBtn');
const closeFavoritesBtn = document.getElementById('closeFavoritesBtn');
const closeCompareBtn = null;
const closeProductBtn = document.getElementById('closeProductBtn');
const closeCheckoutBtn = document.getElementById('closeCheckoutBtn');

const checkoutBtn = document.getElementById('checkoutBtn');
// nav buttons will be rendered dynamically from localStorage-configurable list
let navBtns = [];

const defaultNavButtons = [
    { category: 'all', label: 'Все товары' },
    { category: 'men', label: 'Мужское' },
    { category: 'women', label: 'Женское' },
    { category: 'kids', label: 'Детское' },
    { category: 'accessories', label: 'Аксессуары' },
    { category: 'shoes', label: 'Обувь' }
];

function loadNavButtons() {
    try {
        const raw = localStorage.getItem('navButtons');
        if (!raw) return defaultNavButtons.slice();
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return defaultNavButtons.slice();
        return parsed;
    } catch (e) { return defaultNavButtons.slice(); }
}
// Helper: compute product rating and counts from localStorage or product fields
function computeProductRating(productOrId) {
    let product = null;
    let id = productOrId;
    try {
        if (typeof productOrId === 'object') { product = productOrId; id = product.id; }
        else product = productsData.find(p => p.id == productOrId) || null;
    } catch(e) { product = null; }
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem('reviews') || '{}') || {}; } catch(e) { raw = {}; }
    let arr = (raw && raw[id]) ? raw[id] : [];
    try { console.debug('computeProductRating id', id, 'arr:', arr); } catch(e){}
    if (!Array.isArray(arr)) arr = [];
    const realCount = arr.length;
    let avg = 0;
    if (realCount) {
        let s = 0; arr.forEach(r => {
            let v = 0;
            try { v = Number(r.rating) || 0; } catch(e) { v = 0; }
            if (!Number.isFinite(v)) v = 0;
            v = Math.min(5, Math.max(1, Math.round(v) || 0));
            s += v;
        });
        avg = realCount ? Math.round((s / realCount) * 10) / 10 : 0;
    } else {
        avg = product && product.rating ? parseFloat(product.rating) : 0;
    }
    const displayCount = realCount || (product && (Number(product.reviewsCount) || Number(product.reviews) || Number(product.reviews_total) || Number(product.reviewsTotal)) ) || 0;
    return { avgRating: avg, realCount: realCount, displayCount };
}

// Sanitize stored reviews: ensure rating values are integers 1..5
function sanitizeStoredReviews() {
    try {
        const raw = JSON.parse(localStorage.getItem('reviews') || '{}');
        let changed = false;
        Object.keys(raw || {}).forEach(pid => {
            const arr = raw[pid];
            if (!Array.isArray(arr)) return;
            arr.forEach((r, idx) => {
                if (!r) return;
                let v = 5;
                try { v = Number(r.rating) || 0; } catch(e){ v = 0; }
                if (!Number.isFinite(v)) v = 0;
                v = Math.round(v);
                if (isNaN(v) || v < 1) v = 1;
                if (v > 5) v = 5;
                if (String(r.rating) !== String(v)) {
                    raw[pid][idx].rating = v;
                    changed = true;
                }
            });
        });
        if (changed) localStorage.setItem('reviews', JSON.stringify(raw));
    } catch (e) { /* ignore malformed storage */ }
}

function saveNavButtons(list) {
    try {
        localStorage.setItem('navButtons', JSON.stringify(list));
        // notify other tabs/pages
        window.dispatchEvent(new Event('storage'));
    } catch (e) { console.warn('Could not save navButtons', e); }
}

function renderNavButtons() {
    const nav = document.querySelector('.nav');
    if (!nav) return;
    const list = loadNavButtons();
    nav.innerHTML = list.map(b => `<button class="nav-btn ${b.category==='all' ? 'active' : ''}" data-category="${b.category}">${b.label}</button>`).join('');
    // refresh navBtns NodeList (as an Array)
    navBtns = Array.from(document.querySelectorAll('.nav-btn'));
}

// react to navButtons changes made in admin panel or other tabs
window.addEventListener('storage', (e) => {
    if (!e || !e.key) return;
    // navButtons or a dedicated last-update key
    if (e.key === 'navButtons' || e.key === 'navButtons_last_update') {
        try {
            console.debug('Storage event: navButtons update detected', e.key);
            renderNavButtons(); wireNavButtons();
        } catch (err) { /* ignore */ }
    }
    if (e.key === 'products') {
        try {
            productsData = JSON.parse(localStorage.getItem('products') || '[]');
            filteredProducts = [...productsData];
            // If admin changed products, remove any orphaned references
            cleanupOrphanedReferences();
            renderProducts();
            updateCounts();
        } catch (err) { console.warn('Failed to reload products from storage event', err); }
    }
    if (e.key === 'products_last_update') {
        try {
            console.debug('Storage event: products_last_update detected');
            productsData = JSON.parse(localStorage.getItem('products') || '[]');
            filteredProducts = [...productsData];
            cleanupOrphanedReferences();
            renderProducts();
            updateCounts();
        } catch (err) { console.warn('Failed to reload products on timestamp event', err); }
    }
});
const categoryTitle = document.getElementById('categoryTitle');
const currentCategorySpan = document.getElementById('currentCategory');

const resetFiltersBtn = document.getElementById('resetFilters');
const ratingFilters = document.querySelectorAll('.rating-filter');
const onSaleFilter = document.getElementById('onSaleFilter');
const freeShippingFilter = document.getElementById('freeShippingFilter');

// Инициализация
function init() {
    // show skeletons briefly then render products for nicer perceived performance
        // Загрузка товаров с сервера, если доступны, иначе локальные
        showLoadingSkeletons(600).then(async () => {
            try {
                // Prefer admin/local products when present in localStorage
                const local = JSON.parse(localStorage.getItem('products') || '[]');
                if (Array.isArray(local) && local.length) {
                    productsData = local;
                    filteredProducts = [...productsData];
                } else {
                    // No local products — try server
                    try {
                        const r = await fetch('/products');
                        if (r.ok) {
                            const serverProducts = await r.json();
                            if (Array.isArray(serverProducts) && serverProducts.length) {
                                productsData = serverProducts;
                                filteredProducts = [...productsData];
                            }
                        }
                    } catch (e) { /* fallback: remain empty */ }
                }
            } catch (e) { /* parsing localStorage failed — try server as fallback */
                try { const r = await fetch('/products'); if (r.ok) { const serverProducts = await r.json(); if (Array.isArray(serverProducts) && serverProducts.length) { productsData = serverProducts; filteredProducts = [...productsData]; } } } catch(_){}
            }
            // Sanitize stored reviews (fix malformed ratings) then remove references to deleted products before rendering
            try { sanitizeStoredReviews(); } catch(e) { /* ignore */ }
            cleanupOrphanedReferences();
            renderProducts();
        });
    updateCounts();
    // render nav buttons from admin-config or defaults and then attach listeners
    renderNavButtons();
    attachEventListeners();
    initBannerSlider();
    initHeaderHide();
    initSupportChat();
    initOverlayCleanup();
    // small visual polish: snow overlay and profile modal tweaks
    initSnow();
    initSliderCart();
    // only run blocker detector when explicitly enabled
    if (SHOW_UI_BLOCKERS) detectAndReportBlockers();
    else {
        // remove any previously injected debug UI if present
        try { document.getElementById('blockerDebugPanel')?.remove(); } catch (e) {}
        try { document.getElementById('devFixBtn')?.remove(); } catch (e) {}
    }
    // Init extra catalog UX
    /* Theme system: presets from user and applyTheme function. */
    const THEMES = {
        'Warm Sunset': {
            '--bg': '#1C1410',
            '--panel-bg': '#2a1f1a',
            '--gradient-1-from': '#FF8A3D',
            '--gradient-1-to': '#FF5E62',
            '--text-primary': '#FFD1B5',
            '--text-secondary': 'rgba(255,209,181,0.8)',
            '--btn-bg': 'linear-gradient(135deg,#FF8A3D,#FF5E62)',
            '--card-border': 'rgba(255,255,255,0.03)',
            '--shadow-strong': '0 12px 40px rgba(255,90,60,0.3)',
            '--glass-bg': 'rgba(28,20,16,0.6)'
        },
        'Purple Blaze': {
            '--bg': '#140A22',
            '--panel-bg': '#0f0716',
            '--gradient-1-from': '#B278FF',
            '--gradient-1-to': '#7D4CFF',
            '--text-primary': '#FFFFFF',
            '--text-secondary': '#CDB7FF',
            '--btn-bg': 'linear-gradient(135deg,#B278FF,#7D4CFF)',
            '--card-border': 'rgba(255,255,255,0.03)',
            '--shadow-strong': '0 12px 40px rgba(124,72,255,0.18)',
            '--glass-bg': 'rgba(20,10,34,0.56)'
        },
        'Golden Sunrise': {
            '--bg': '#FFF8E6',
            '--panel-bg': '#FFF3DF',
            '--gradient-1-from': '#FFE99D',
            '--gradient-1-to': '#FFD464',
            '--text-primary': '#5A4A32',
            '--text-secondary': 'rgba(90,74,50,0.8)',
            '--btn-bg': 'linear-gradient(135deg,#FFE99D,#FFD464)',
            '--card-border': 'rgba(0,0,0,0.06)',
            '--shadow-strong': '0 12px 40px rgba(255,210,110,0.12)',
            '--glass-bg': 'rgba(255,248,230,0.8)'
        },
        'Ocean': {
            '--bg': '#0B1C2D',
            '--panel-bg': '#071422',
            '--gradient-1-from': '#00B2FF',
            '--gradient-1-to': '#0051FF',
            '--text-primary': '#FFFFFF',
            '--text-secondary': '#87B6FF',
            '--btn-bg': 'linear-gradient(135deg,#00B2FF,#0051FF)',
            '--card-border': 'rgba(255,255,255,0.03)',
            '--shadow-strong': '0 12px 40px rgba(0,178,255,0.12)',
            '--glass-bg': 'rgba(11,28,45,0.6)'
        },
        'Purple Neon': {
            '--bg': '#131122',
            '--panel-bg': '#0e0d14',
            '--gradient-1-from': '#C738FF',
            '--gradient-1-to': '#8A00DC',
            '--text-primary': '#FFFFFF',
            '--text-secondary': '#E3C1FF',
            '--btn-bg': 'linear-gradient(135deg,#C738FF,#8A00DC)',
            '--card-border': 'rgba(255,255,255,0.03)',
            '--shadow-strong': '0 12px 40px rgba(199,56,255,0.18)',
            '--glass-bg': 'rgba(19,17,34,0.6)'
        },
        'Green Fresh': {
            '--bg': '#112217',
            '--panel-bg': '#0e2419',
            '--gradient-1-from': '#98FFB5',
            '--gradient-1-to': '#39E18A',
            '--text-primary': '#E8FFFA',
            '--text-secondary': '#C2FFD7',
            '--btn-bg': 'linear-gradient(135deg,#98FFB5,#39E18A)',
            '--card-border': 'rgba(255,255,255,0.02)',
            '--shadow-strong': '0 12px 40px rgba(56,200,140,0.12)',
            '--glass-bg': 'rgba(17,34,23,0.55)'
        }
    };

    function applyTheme(name) {
        try {
            const theme = THEMES[name];
            if (!theme) return;
            Object.keys(theme).forEach(k => document.documentElement.style.setProperty(k, theme[k]));
            localStorage.setItem('shopTheme', name);
        } catch (e) { console.warn('applyTheme failed', e); }
    }

    // Apply saved or default theme on init
    try { const saved = localStorage.getItem('shopTheme') || 'Purple Blaze'; applyTheme(saved); } catch(e){}
    initQuickChips();
    initSearchAutocomplete();
    initBrandFilter();
    initBackToTop();
    updateSortLabel();
}

/* Insert skeleton placeholders and wait for given ms before resolving */
function showLoadingSkeletons(ms = 500) {
    return new Promise((resolve) => {
        if (!productsGrid) return resolve();
        const count = 6; // placeholders
        productsGrid.innerHTML = '';
        const container = document.createElement('div');
        container.className = 'skeleton-grid';
        for (let i = 0; i < count; i++) {
            const card = document.createElement('div'); card.className = 'skeleton-card';
            card.innerHTML = `<div class="skeleton-img"></div><div class="skeleton-line" style="width:70%"></div><div class="skeleton-line" style="width:40%"></div>`;
            container.appendChild(card);
        }
        productsGrid.appendChild(container);
        setTimeout(resolve, ms);
    });
}

/* Quick filter chips: wire to applyFilters */
const quickChips = [
    { id: 'new', label: 'Новинки' },
    { id: 'sale', label: 'Скидки' },
    { id: 'free', label: 'Бесплатная доставка' }
];
let activeChips = new Set();

function initQuickChips() {
    const container = document.getElementById('quickFilterChips');
    if (!container) return;
    container.innerHTML = '';
    quickChips.forEach(ch => {
        const b = document.createElement('button');
        b.className = 'chip';
        b.textContent = ch.label;
        b.dataset.id = ch.id;
        b.addEventListener('click', () => {
            if (activeChips.has(ch.id)) { activeChips.delete(ch.id); b.classList.remove('active'); }
            else { activeChips.add(ch.id); b.classList.add('active'); }
            applyFilters();
        });
        container.appendChild(b);
    });
}

// integrate chips into existing filters
const origApplyFilters = applyFilters;
function applyFilters() {
    // use existing logic but also apply chips
    // first run original logic (which uses filteredProducts)
    // We'll duplicate basic filtering here to include chips since original function was defined later
    filteredProducts = [...productsData];
    if (currentCategory !== 'all') filteredProducts = filteredProducts.filter(p => p.category === currentCategory);
    // search
    const searchQuery = (searchInput && searchInput.value) ? searchInput.value.toLowerCase().trim() : '';
    if (searchQuery) {
        filteredProducts = filteredProducts.filter(p =>
            (p.title || '').toLowerCase().includes(searchQuery) ||
            (p.brand || '').toLowerCase().includes(searchQuery) ||
            (p.description || '').toLowerCase().includes(searchQuery)
        );
    }
    // chips
    if (activeChips.size > 0) {
        if (activeChips.has('new')) filteredProducts = filteredProducts.filter(p => p.isNew);
        if (activeChips.has('sale')) filteredProducts = filteredProducts.filter(p => p.oldPrice > p.price);
        if (activeChips.has('free')) filteredProducts = filteredProducts.filter(p => p.freeShipping);
    }
    // sizes filter: collect selected sizes and keep products that have ANY of the selected sizes
    try {
        const selectedSizes = Array.from(document.querySelectorAll('.size-filter')).filter(cb=>cb.checked).map(cb=>String(cb.value).trim()).filter(Boolean);
        if (selectedSizes.length > 0) {
            const matchesSize = (product) => {
                // normalize product sizes to array of strings
                let sizes = [];
                if (Array.isArray(product.sizes) && product.sizes.length) sizes = product.sizes.map(s=>String(s).trim());
                else if (product.size) {
                    if (Array.isArray(product.size)) sizes = product.size.map(s=>String(s).trim());
                    else sizes = String(product.size).split(',').map(s=>s.trim()).filter(Boolean);
                }
                // also check variants or options where size may be stored
                if ((!sizes || sizes.length===0) && product.variants && Array.isArray(product.variants)) {
                    product.variants.forEach(v => { if (v.size) sizes.push(String(v.size).trim()); });
                }
                if (!sizes || sizes.length === 0) return false; // product has no size info -> do not match
                // product matches if any selected size is present in the product sizes
                return selectedSizes.some(ss => sizes.some(sz => sz.toLowerCase() === ss.toLowerCase()));
            };
            filteredProducts = filteredProducts.filter(p => matchesSize(p));
        }
    } catch (e) { console.warn('size filter failed', e); }
    // rating, onSale, freeShipping from checkboxes still apply
    const selectedRatings = Array.from(ratingFilters).filter(cb => cb.checked).map(cb => parseFloat(cb.value));
    if (selectedRatings.length > 0) { const minRating = Math.min(...selectedRatings); filteredProducts = filteredProducts.filter(p => p.rating >= minRating); }
    if (onSaleFilter && onSaleFilter.checked) filteredProducts = filteredProducts.filter(p => p.oldPrice > p.price);
    if (freeShippingFilter && freeShippingFilter.checked) filteredProducts = filteredProducts.filter(p => p.freeShipping);

    // Sorting
    const sortValue = sortSelect ? sortSelect.value : 'popular';
    switch (sortValue) {
        case 'price-asc': filteredProducts.sort((a,b)=>a.price-b.price); break;
        case 'price-desc': filteredProducts.sort((a,b)=>b.price-a.price); break;
        case 'rating': filteredProducts.sort((a,b)=>b.rating-a.rating); break;
        case 'new': filteredProducts.sort((a,b)=>(b.isNew?1:0)-(a.isNew?1:0)); break;
        case 'discount': filteredProducts.sort((a,b)=>(((b.oldPrice-b.price)/b.oldPrice)*100)-(((a.oldPrice-a.price)/a.oldPrice)*100)); break;
        default: filteredProducts.sort((a,b)=>b.reviews-a.reviews);
    }

    renderProducts();
}

/* Autocomplete for search */
function initSearchAutocomplete() {
    if (!searchInput) return;
    let dropdown = null;
    function close() { if (dropdown) { dropdown.remove(); dropdown = null; } }
    function openList(items) {
        close();
        dropdown = document.createElement('div');
        dropdown.className = 'search-autocomplete';
        dropdown.style.position = 'absolute';
        dropdown.style.background = 'var(--light-color)';
        dropdown.style.color = 'var(--text-color)';
        dropdown.style.border = '1px solid rgba(0,0,0,0.06)';
        dropdown.style.borderRadius = '8px';
        dropdown.style.boxShadow = '0 10px 30px rgba(0,0,0,0.15)';
        dropdown.style.marginTop = '6px';
        dropdown.style.minWidth = searchInput.offsetWidth + 'px';
        dropdown.style.zIndex = 3500;
        items.slice(0,6).forEach(it => {
            const row = document.createElement('div');
            row.textContent = it.title || it.name || it;
            row.style.padding = '8px 10px';
            row.style.cursor = 'pointer';
            row.addEventListener('click', () => { searchInput.value = it.title || it.name || it; applyFilters(); close(); });
            dropdown.appendChild(row);
        });
        searchInput.parentElement.style.position = 'relative';
        searchInput.parentElement.appendChild(dropdown);
    }

    searchInput.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        if (!q) { close(); return; }
        const matches = productsData.filter(p => (p.title||'').toLowerCase().includes(q) || (p.brand||'').toLowerCase().includes(q));
        if (matches.length) openList(matches);
        else close();
    });
    document.addEventListener('click', (e)=>{ if (!e.target.closest('.search-bar')) close(); });
}

/* Back to top button */
function initBackToTop() {
    const btn = document.getElementById('backToTop');
    if (!btn) return;
    window.addEventListener('scroll', () => {
        try {
            const productsSection = document.getElementById('productsSection');
            const anyModalOpen = !!document.querySelector('.modal.active');
            const onProductsPage = productsSection && productsSection.classList.contains('active');
            // show only when user is on main products section and no modal overlays are open
            if (onProductsPage && !anyModalOpen && window.pageYOffset > 300) btn.classList.add('show'); else btn.classList.remove('show');
        } catch (e) { if (window.pageYOffset > 300) btn.classList.add('show'); else btn.classList.remove('show'); }
    }, { passive: true });
    btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
}

/* Remove stuck full-screen loaders after a short delay to restore interaction on phones/local dev
   Only removes common loader elements that should not persist after DOM is ready. */
function initOverlayCleanup() {
    // Run after a short delay; guards ensure we don't remove legitimate modals opened by user
    setTimeout(() => {
        try {
            const selectors = ['#app-loader', '.page-loader'];
            selectors.forEach(sel => {
                document.querySelectorAll(sel).forEach(el => {
                    // only remove if still visible and covers viewport
                    const s = getComputedStyle(el);
                    if (s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity || '1') > 0) {
                        el.remove();
                        console.info('Removed stuck overlay', sel);
                    }
                });
            });
        } catch (e) { /* ignore */ }
    }, 2200);
}

// Баннер-слайдер
function initBannerSlider() {
    const slides = document.querySelectorAll('.banner-slide');
    const dots = document.querySelectorAll('.dot');
    const prevBtn = document.querySelector('.prev-btn');
    const nextBtn = document.querySelector('.next-btn');
    const sliderEl = document.querySelector('.banner-slider');
    function showSlide(n) {
        slides.forEach(slide => slide.classList.remove('active'));
        dots.forEach(dot => dot.classList.remove('active'));

        currentSlide = (n + slides.length) % slides.length;
        slides[currentSlide].classList.add('active');
        dots[currentSlide].classList.add('active');
        // ensure smooth background position reset for parallax
        slides.forEach(s => s.style.backgroundPosition = '50% 50%');
    }

    prevBtn.addEventListener('click', () => { showSlide(currentSlide - 1); startAutoplay(); });
    nextBtn.addEventListener('click', () => { showSlide(currentSlide + 1); startAutoplay(); });

    dots.forEach((dot, index) => {
        dot.addEventListener('click', () => { showSlide(index); startAutoplay(); });
    });

    // Автоматическая прокрутка (pause on hover, restart on interaction)
    let autoplayInterval = null;
    function startAutoplay() {
        stopAutoplay();
        autoplayInterval = setInterval(() => showSlide(currentSlide + 1), 5000);
    }
    function stopAutoplay() { if (autoplayInterval) { clearInterval(autoplayInterval); autoplayInterval = null; } }

    // start autoplay by default
    startAutoplay();

    // pause when user hovers the slider
    if (sliderEl) {
        sliderEl.addEventListener('mouseenter', () => stopAutoplay());
        sliderEl.addEventListener('mouseleave', () => startAutoplay());
    }

    // Parallax subtle movement on mouse over
    if (sliderEl) {
        sliderEl.addEventListener('mousemove', (e) => {
            const r = sliderEl.getBoundingClientRect();
            const px = (e.clientX - r.left) / r.width; // 0..1
            const py = (e.clientY - r.top) / r.height; // 0..1
            const moveX = (px - 0.5) * 6; // -3..3
            const moveY = (py - 0.5) * 6; // -3..3
            const active = slides[currentSlide];
            if (active) {
                active.style.backgroundPosition = `${50 + moveX}% ${50 + moveY}%`;
            }
        });
        sliderEl.addEventListener('mouseleave', () => {
            const active = slides[currentSlide];
            if (active) active.style.backgroundPosition = '50% 50%';
        });
    }
}

// --- Global slider cart and toast utilities (ensure available before init) ---
if (typeof window.toggleSliderCart !== 'function') {
    window.toggleSliderCart = function(open) {
        const slider = document.getElementById('sliderCart');
        if (!slider) return;
        if (open) { slider.classList.add('open'); try { lockBodyScroll(); } catch(_){} }
        else { slider.classList.remove('open'); try { unlockBodyScroll(); } catch(_){} }
    };
}

if (typeof window.renderSliderCart !== 'function') {
    window.renderSliderCart = function() {
        const container = document.getElementById('sliderCartItems');
        const totalEl = document.getElementById('sliderTotalPrice');
        if (!container) return;
        if (!Array.isArray(cart) || cart.length === 0) {
            container.innerHTML = `<div class="empty-cart"><h3>Корзина пуста</h3><p>Добавьте товары из каталога</p></div>`;
            if (totalEl) totalEl.textContent = '0 ₽';
            return;
        }
        container.innerHTML = '';
            let total = 0;
            cart.forEach(item => {
                const selected = !!item.selected;
                if (selected) total += item.price * item.quantity;
                const row = document.createElement('div'); row.className = 'cart-item-row';
                row.innerHTML = `
                    <div class="cart-row-left"><input type="checkbox" class="cart-select-slider" data-key="${item.cartKey||''}" ${selected ? 'checked' : ''}></div>
                    <img src="${item.image}" class="cart-item-image" />
                    <div class="cart-item-info"><div class="cart-item-title">${item.title}</div><div class="cart-item-meta">${formatPrice(item.price)}</div>
                        <div class="cart-item-controls"><div class="qty-control"><button class="dec" data-key="${item.cartKey||''}">-</button><span class="qty">${item.quantity}</span><button class="inc" data-key="${item.cartKey||''}">+</button></div><button class="remove" data-key="${item.cartKey||''}">Удалить</button></div>
                    </div>`;
                container.appendChild(row);
            });
        if (totalEl) totalEl.textContent = formatPrice(total);
        // wire handlers
        container.querySelectorAll('.dec').forEach(b => b.addEventListener('click', (e) => { const key = e.currentTarget.dataset.key; updateQuantity(key, -1); window.renderSliderCart(); }));
        container.querySelectorAll('.inc').forEach(b => b.addEventListener('click', (e) => { const key = e.currentTarget.dataset.key; updateQuantity(key, 1); window.renderSliderCart(); }));
        container.querySelectorAll('.remove').forEach(b => b.addEventListener('click', (e) => { const key = e.currentTarget.dataset.key; removeFromCart(key); window.renderSliderCart(); }));
    };
}

if (typeof window.initSliderCart !== 'function') {
    window.initSliderCart = function() {
        if (document.getElementById('sliderCart')) return;
        const slider = document.createElement('aside');
        slider.id = 'sliderCart';
        slider.className = 'slider-cart';
        slider.innerHTML = `
            <div class="slider-cart-inner">
                <div class="slider-cart-header"><h3>Корзина</h3><button class="slider-cart-close" aria-label="Закрыть">✕</button></div>
                <div class="slider-cart-body"><div id="sliderCartItems"></div></div>
                <div class="slider-cart-footer"><div class="slider-total">Итого: <strong id="sliderTotalPrice">0 ₽</strong></div><div class="slider-actions"><button id="sliderCheckout" class="btn-primary">Оформить</button></div></div>
            </div>`;
        document.body.appendChild(slider);
        slider.querySelector('.slider-cart-close').addEventListener('click', () => window.toggleSliderCart(false));
        slider.querySelector('#sliderCheckout').addEventListener('click', () => { window.toggleSliderCart(false); openCheckout(); });
    };
}

if (typeof window.showToast !== 'function') {
    window.showToast = function(message, type='info', timeout=2200) {
        let wrap = document.getElementById('shopToastWrap');
        if (!wrap) { wrap = document.createElement('div'); wrap.id = 'shopToastWrap'; wrap.className = 'shop-toast-wrap'; document.body.appendChild(wrap); }
        const t = document.createElement('div'); t.className = 'shop-toast ' + (type||''); t.textContent = message;
        wrap.appendChild(t);
        requestAnimationFrame(()=> t.classList.add('show'));
        setTimeout(()=> { t.classList.remove('show'); setTimeout(()=> t.remove(), 400); }, timeout);
    };
}

// Simple snow overlay initializer (non-blocking, pointer-events:none)
function initSnow() {
    try {
        // respect user preference to disable snow
        if (localStorage.getItem('pref.disableSnow') === '1') return;
        if (document.getElementById('shop-snow')) return;
        const style = document.createElement('style');
        style.id = 'shop-snow-styles';
        style.textContent = `
            .shop-snow { position:fixed; left:0; top:0; width:100%; height:100%; pointer-events:none; overflow:hidden; z-index:1 !important; }
            .shop-snow .snowflake { position:absolute; top:-10%; color:#fff; user-select:none; pointer-events:none; opacity:0.9; filter:drop-shadow(0 2px 6px rgba(0,0,0,0.35)); }
            @keyframes fall { 0% { transform: translateY(-10vh) rotate(0deg); opacity:0.9 } 100% { transform: translateY(110vh) rotate(360deg); opacity:0.85 } }
        `;
        document.head.appendChild(style);

        const container = document.createElement('div');
        container.id = 'shop-snow';
        container.className = 'shop-snow';
        container.style.zIndex = '1';
        const flakes = 28;
        for (let i = 0; i < flakes; i++) {
            const fl = document.createElement('div');
            fl.className = 'snowflake';
            fl.style.left = (Math.random() * 100) + '%';
            const size = 6 + Math.random() * 18;
            fl.style.fontSize = size + 'px';
            fl.style.opacity = (0.3 + Math.random() * 0.7).toString();
            const delay = Math.random() * 10;
            const dur = 8 + Math.random() * 12;
            fl.style.animation = `fall ${dur}s linear ${delay}s infinite`;
            fl.textContent = '❄';
            container.appendChild(fl);
        }
        document.body.appendChild(container);
        // add small profile modal style overrides
        if (!document.getElementById('shop-profile-styles')) {
            const pstyle = document.createElement('style');
            pstyle.id = 'shop-profile-styles';
            pstyle.textContent = `
                /* ===== New Premium Profile Styles ===== */
                :root {
                    --profile-bg: #0B0F19;
                    --profile-card: #111827;
                    --profile-card-light: #1E2330;
                    --profile-accent: #A855F7;
                    --profile-accent-2: #F97316;
                    --profile-text: #F3F4F6;
                    --profile-text-dim: #9CA3AF;
                    --profile-border: rgba(255,255,255,0.08);
                    --gradient-purple-pink: linear-gradient(90deg, #8B5CF6, #EC4899);
                    --gradient-dark-purple: linear-gradient(145deg, #0D1221, #2A1F4A);
                    --shadow-lg: 0 4px 15px rgba(0,0,0,0.25);
                    --shadow-glow: 0 0 20px rgba(168, 85, 247, 0.3);
                }

                #profileModal .modal-content {
                    background: var(--profile-bg);
                    border-radius: 20px;
                    max-width: 980px;
                    padding: 0;
                    overflow: hidden;
                }

                #profileModal .modal-body {
                    padding: 32px;
                    background: var(--gradient-dark-purple);
                }

                #profileModal .close-btn {
                    position: absolute;
                    right: 20px;
                    top: 20px;
                    background: rgba(255,255,255,0.08);
                    border: none;
                    width: 40px;
                    height: 40px;
                    border-radius: 50%;
                    font-size: 20px;
                    cursor: pointer;
                    color: var(--profile-text);
                    transition: all 0.3s ease;
                    z-index: 10;
                }

                #profileModal .close-btn:hover {
                    background: var(--profile-accent);
                    transform: rotate(90deg) scale(1.1);
                    box-shadow: var(--shadow-glow);
                }

                /* Profile Card Sections */
                .profile-section {
                    background: var(--profile-card);
                    border-radius: 14px;
                    padding: 24px;
                    margin-bottom: 24px;
                    box-shadow: var(--shadow-lg);
                    border: 1px solid var(--profile-border);
                    animation: fadeSlideUp 0.4s ease-out;
                }

                .profile-section-title {
                    font-size: 20px;
                    font-weight: 700;
                    color: #FFFFFF;
                    margin-bottom: 20px;
                    display: flex;
                    align-items: center;
                    gap: 10px;
                }

                .profile-section-title i {
                    color: var(--profile-accent);
                    font-size: 22px;
                }

                /* Form Fields */
                .profile-form-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 16px;
                }

                .profile-form-field {
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                }

                .profile-form-field label {
                    font-size: 13px;
                    color: var(--profile-text-dim);
                    font-weight: 600;
                    text-transform: uppercase;
                    letter-spacing: 0.5px;
                }

                .profile-form-field input {
                    padding: 12px 16px;
                    background: rgba(255,255,255,0.04);
                    border: 1px solid var(--profile-border);
                    border-radius: 10px;
                    color: var(--profile-text);
                    font-size: 15px;
                    transition: all 0.3s ease;
                }

                .profile-form-field input:focus {
                    outline: none;
                    border-color: var(--profile-accent);
                    background: rgba(255,255,255,0.06);
                    box-shadow: 0 0 0 3px rgba(168, 85, 247, 0.1);
                }

                /* Order Card Styles */
                .order-card {
                    background: var(--profile-card-light);
                    border-radius: 14px;
                    padding: 20px;
                    margin-bottom: 16px;
                    border: 1px solid var(--profile-border);
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    transition: all 0.3s ease;
                    animation: fadeSlideUp 0.3s ease-out;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.15);
                }

                .order-card:hover {
                    transform: translateY(-4px) scale(1.02);
                    box-shadow: var(--shadow-lg), var(--shadow-glow);
                    border-color: var(--profile-accent);
                }

                .order-meta {
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                }

                .order-header {
                    font-size: 16px;
                    font-weight: 700;
                    color: #FFFFFF;
                }

                .order-meta .status {
                    display: inline-block;
                    padding: 4px 12px;
                    border-radius: 12px;
                    font-size: 12px;
                    font-weight: 600;
                    text-transform: uppercase;
                }

                .status.pending { background: #F97316; color: #FFF; }
                .status.processing { background: #3B82F6; color: #FFF; }
                .status.succeeded { background: #10B981; color: #FFF; }
                .status.canceled { background: #6B7280; color: #FFF; }

                .order-actions {
                    display: flex;
                    gap: 10px;
                    flex-wrap: wrap;
                }

                .order-actions button {
                    padding: 8px 16px;
                    border-radius: 10px;
                    border: none;
                    font-weight: 600;
                    cursor: pointer;
                    transition: all 0.3s ease;
                    font-size: 13px;
                }

                .btn-gradient {
                    background: var(--gradient-purple-pink);
                    color: #FFF;
                    box-shadow: 0 4px 12px rgba(168, 85, 247, 0.3);
                }

                .btn-gradient:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 6px 20px rgba(168, 85, 247, 0.5);
                }

                /* Animations */
                @keyframes fadeSlideUp {
                    from {
                        opacity: 0;
                        transform: translateY(20px);
                    }
                    to {
                        opacity: 1;
                        transform: translateY(0);
                    }
                }

                @keyframes glowPulse {
                    0%, 100% { box-shadow: 0 0 10px rgba(168, 85, 247, 0.3); }
                    50% { box-shadow: 0 0 20px rgba(168, 85, 247, 0.6); }
                }

                /* Address Items */
                .addr-item {
                    background: rgba(255,255,255,0.03);
                    border: 1px solid var(--profile-border);
                    border-radius: 10px;
                    padding: 12px 16px;
                    margin-bottom: 10px;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    transition: all 0.3s ease;
                }

                .addr-item:hover {
                    background: rgba(255,255,255,0.06);
                    border-color: var(--profile-accent);
                }

                .addr-radio {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    color: var(--profile-text);
                    cursor: pointer;
                }

                .addr-actions {
                    display: flex;
                    gap: 8px;
                }

                .btn-small {
                    padding: 6px 12px;
                    border-radius: 8px;
                    border: 1px solid var(--profile-border);
                    background: rgba(255,255,255,0.04);
                    color: var(--profile-text);
                    font-size: 12px;
                    cursor: pointer;
                    transition: all 0.3s ease;
                }

                .btn-small:hover {
                    background: var(--profile-accent);
                    border-color: var(--profile-accent);
                    color: #FFF;
                }

                /* Save Button */
                #profileModal .modal-actions {
                    display: flex;
                    gap: 12px;
                    justify-content: flex-end;
                    margin-top: 24px;
                }

                #profileModal .modal-actions button {
                    padding: 12px 28px;
                    border-radius: 12px;
                    border: none;
                    font-weight: 700;
                    font-size: 15px;
                    cursor: pointer;
                    transition: all 0.3s ease;
                }

                #saveProfileBtn {
                    background: var(--gradient-purple-pink);
                    color: #FFF;
                    box-shadow: 0 4px 15px rgba(168, 85, 247, 0.4);
                }

                #saveProfileBtn:hover {
                    transform: translateY(-3px);
                    box-shadow: 0 6px 25px rgba(168, 85, 247, 0.6);
                    animation: glowPulse 2s ease-in-out infinite;
                }

                /* Responsive */
                @media (max-width: 768px) {
                    .profile-form-grid {
                        grid-template-columns: 1fr;
                    }
                    .order-card {
                        flex-direction: column;
                        align-items: flex-start;
                        gap: 12px;
                    }
                }
            `;
            document.head.appendChild(pstyle);
        }
    } catch (e) { console.warn('initSnow failed', e); }
}

/* Header auto-hide on scroll */
function initHeaderHide(){
    const header = document.querySelector('.header');
    if (!header) return;
    let lastY = window.pageYOffset;
    let ticking = false;
    window.addEventListener('scroll', () => {
        const currentY = window.pageYOffset;
        if (!ticking) {
            window.requestAnimationFrame(() => {
                if (currentY > lastY && currentY > 20) {
                    // hide full header
                    header.classList.add('header--hidden');
                    // also hide header-top for a sleeker 'шторка' effect (settings/profile/cart)
                    const headerTop = header.querySelector('.header-top');
                    if (headerTop) headerTop.classList.add('header-top--hidden');
                    const headerActions = header.querySelector('.header-actions');
                    if (headerActions) headerActions.classList.add('header-actions--hidden');
                } else {
                    header.classList.remove('header--hidden');
                    const headerTop = header.querySelector('.header-top');
                    if (headerTop) headerTop.classList.remove('header-top--hidden');
                    const headerActions = header.querySelector('.header-actions');
                    if (headerActions) headerActions.classList.remove('header-actions--hidden');
                }
                lastY = currentY <= 0 ? 0 : currentY;
                ticking = false;
            });
            ticking = true;
        }
    }, { passive: true });
}

/* Detect elements that cover header buttons and make them non-interactive.
   Runs on load, resize and scroll to handle dynamic overlays. */
function initHeaderInteractionFix() {
    const buttons = Array.from(document.querySelectorAll('.header-btn'));
    if (!buttons.length) return;

    const disabled = new Set();

    function checkAndFix() {
        buttons.forEach(btn => {
            const rect = btn.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            // element at the center
            const topEl = document.elementFromPoint(cx, cy);
            if (!topEl) return;
            if (btn.contains(topEl) || topEl === btn) {
                // nothing blocking
                return;
            }
            // find the nearest ancestor that is not the button
            let blocker = topEl;
            // ignore harmless small elements (like icons inside button)
            if (blocker && blocker !== document.body) {
                try {
                    const s = getComputedStyle(blocker);
                    const zi = parseInt(s.zIndex) || 0;
                    // if blocker is visible and sits above
                    if ((s.position === 'fixed' || s.position === 'absolute') && zi > 50 && s.pointerEvents !== 'none') {
                        // Be conservative: only disable when blocker substantially overlaps the button
                        const br = blocker.getBoundingClientRect();
                        const interLeft = Math.max(br.left, rect.left);
                        const interTop = Math.max(br.top, rect.top);
                        const interRight = Math.min(br.right, rect.right);
                        const interBottom = Math.min(br.bottom, rect.bottom);
                        const interWidth = Math.max(0, interRight - interLeft);
                        const interHeight = Math.max(0, interBottom - interTop);
                        const intersectionArea = interWidth * interHeight;
                        const btnArea = rect.width * rect.height;
                        const coversBtnPct = btnArea > 0 ? (intersectionArea / btnArea) : 0;

                        const coversLargePortionOfViewport = (br.width >= window.innerWidth * 0.85) || (br.height >= window.innerHeight * 0.6);

                        // Only auto-disable if the blocker covers >60% of the button area OR it's a large full-screen-ish element
                        if (coversBtnPct > 0.6 || coversLargePortionOfViewport) {
                            blocker.style.pointerEvents = 'none';
                            disabled.add(blocker);
                            console.info('Temporarily disabled pointer-events for blocker:', blocker, 'coverage:', coversBtnPct.toFixed(2));
                        }
                    }
                } catch (e) { /* ignore cross-origin or style errors */ }
            }
        });
    }

    let timer = null;
    function scheduleCheck() {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            checkAndFix();
            // re-enable after 6s to avoid permanent changes
            setTimeout(() => {
                disabled.forEach(el => {
                    try { el.style.pointerEvents = ''; } catch (e) {}
                });
                disabled.clear();
            }, 6000);
        }, 250);
    }

    // run once and on events
    scheduleCheck();
    window.addEventListener('resize', scheduleCheck, { passive: true });
    window.addEventListener('scroll', scheduleCheck, { passive: true });
    document.addEventListener('click', scheduleCheck);
}

// call the interaction fixer when DOM loaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHeaderInteractionFix);
} else {
    initHeaderInteractionFix();
}

// Quick top-area overlay cleanup: aggressively handle common full-screen loaders
// by disabling pointer-events when they cover the header area so header buttons remain clickable.
function quickClearTopBlockers() {
    try {
        const header = document.querySelector('.header');
        if (!header) return;
        const headerRect = header.getBoundingClientRect();
        const selectors = ['.page-loader', '#app-loader', '.modal-backdrop', '.overlay', '.user-style-modal'];
        selectors.forEach(sel => {
            document.querySelectorAll(sel).forEach(el => {
                try {
                    const s = getComputedStyle(el);
                    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity||'1') <= 0) return;
                    const r = el.getBoundingClientRect();
                    // compute intersection with header
                    const interLeft = Math.max(r.left, headerRect.left);
                    const interTop = Math.max(r.top, headerRect.top);
                    const interRight = Math.min(r.right, headerRect.right);
                    const interBottom = Math.min(r.bottom, headerRect.bottom);
                    const interW = Math.max(0, interRight - interLeft);
                    const interH = Math.max(0, interBottom - interTop);
                    const interArea = interW * interH;
                    const headerArea = headerRect.width * headerRect.height;
                    const coversHeader = headerArea > 0 ? (interArea / headerArea) : 0;

                    // if element covers significant portion of header or is full-screen, disable pointer-events
                    const fullScreenish = r.width >= window.innerWidth * 0.9 && r.height >= window.innerHeight * 0.85;
                    if (coversHeader > 0.2 || fullScreenish) {
                        el.dataset._prevPointer = el.style.pointerEvents || '';
                        el.style.pointerEvents = 'none';
                        console.warn('quickClearTopBlockers: disabled pointer-events for', sel, el);
                    }
                } catch (e) { /* ignore */ }
            });
        });
    } catch (e) { /* ignore */ }
}

// Run quick cleanup immediately after DOM ready and again shortly after to catch late loaders
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        quickClearTopBlockers();
        setTimeout(quickClearTopBlockers, 1200);
    });
} else {
    quickClearTopBlockers();
    setTimeout(quickClearTopBlockers, 1200);
}

// Dev helper: create a floating fix button to trigger blocker detection and auto-disable
function createDevFixButton() {
    if (document.getElementById('devFixBtn')) return;
    const btn = document.createElement('button');
    btn.id = 'devFixBtn';
    btn.className = 'dev-fix-btn';
    btn.textContent = 'Fix header';
    btn.title = 'Detect and disable elements covering header (dev)';
    btn.addEventListener('click', () => {
        try {
            const disabled = disableHeaderBlockers({ highlight: true, autoReenableAfter: 8000 });
            console.info('disableHeaderBlockers disabled', disabled.length, 'elements');
        } catch (e) { console.error(e); }
    });
    document.body.appendChild(btn);
}

// Disable elements that overlap header; options: highlight and auto re-enable
function disableHeaderBlockers(opts = { highlight: false, autoReenableAfter: 8000 }) {
    const results = [];
    try {
        const header = document.querySelector('.header');
        if (!header) return results;
        const headerRect = header.getBoundingClientRect();
        const candidates = Array.from(document.querySelectorAll('body *'));
        candidates.forEach(el => {
            if (el === header) return;
            if (el.id === 'devFixBtn') return;
            try {
                const s = getComputedStyle(el);
                if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity||'1') <= 0) return;
                if (!(s.position === 'fixed' || s.position === 'absolute' || s.position === 'sticky')) return;
                const zi = parseInt(s.zIndex) || 0;
                const r = el.getBoundingClientRect();
                const intersects = !(r.right < headerRect.left || r.left > headerRect.right || r.bottom < headerRect.top || r.top > headerRect.bottom);
                if (intersects && zi >= 20) {
                    // disable pointer-events
                    el.dataset._prevPointer = el.style.pointerEvents || '';
                    el.style.pointerEvents = 'none';
                    if (opts.highlight) el.classList.add('blocker-highlight');
                    results.push(el);
                }
            } catch (e) { }
        });
        if (opts.autoReenableAfter && results.length) {
            setTimeout(() => {
                results.forEach(el => {
                    try { el.style.pointerEvents = el.dataset._prevPointer || ''; el.classList.remove('blocker-highlight'); } catch (e) {}
                });
            }, opts.autoReenableAfter);
        }
    } catch (e) { }
    return results;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { if (SHOW_UI_BLOCKERS) createDevFixButton(); });
} else {
    if (SHOW_UI_BLOCKERS) createDevFixButton();
}

// Capture pointerdown in header area and forward clicks to underlying nav/header buttons
function initHeaderProxyClicks() {
    function onPointerDown(e) {
        try {
            const header = document.querySelector('.header');
            if (!header) return;
            const pt = { x: e.clientX, y: e.clientY };
            const headerRect = header.getBoundingClientRect();
            // only act when click is inside header bounds
            if (pt.x < headerRect.left || pt.x > headerRect.right || pt.y < headerRect.top || pt.y > headerRect.bottom) return;

            const stack = (document.elementsFromPoint) ? document.elementsFromPoint(pt.x, pt.y) : [document.elementFromPoint(pt.x, pt.y)];
            if (!stack || !stack.length) return;

            // find first actionable target in stack
            const actionable = stack.find(el => el && (el.classList && (el.classList.contains('nav-btn') || el.classList.contains('header-btn'))));
            if (actionable) {
                // If the top element already is the actionable one, let normal flow continue
                const top = stack[0];
                if (top === actionable) return;

                // Otherwise, prevent the overlay from stopping the click and invoke the actionable element
                e.preventDefault();
                e.stopPropagation();
                // simulate a click on actionable
                actionable.focus && actionable.focus();
                actionable.click && actionable.click();
                console.info('Header proxy forwarded click to', actionable);
            }
        } catch (err) { /* ignore */ }
    }

    document.addEventListener('pointerdown', onPointerDown, true);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHeaderProxyClicks);
} else {
    initHeaderProxyClicks();
}

// Additional aggressive capture-phase click forwarder: ensures clicks on header area trigger underlying buttons
function initHeaderClickForwarder() {
    // Aggressive header click forwarder is disabled because it can intercept
    // clicks intended for page content (e.g. product cards) when header
    // overlays are present. If you need this behavior, re-enable manually.
    return;

    function onCaptureClick(e) {
        try {
            const header = document.querySelector('.header');
            if (!header) return;
            const pt = { x: e.clientX, y: e.clientY };
            // if click outside header, ignore
            const hr = header.getBoundingClientRect();
            if (pt.x < hr.left || pt.x > hr.right || pt.y < hr.top || pt.y > hr.bottom) return;

            const stack = (document.elementsFromPoint) ? document.elementsFromPoint(pt.x, pt.y) : [document.elementFromPoint(pt.x, pt.y)];
            if (!stack || !stack.length) return;

            // find first header/nav button in stack
            const actionable = stack.find(el => el && el.matches && (el.matches('.nav-btn') || el.matches('.header-btn')));
            if (!actionable) return;

            // if the topmost element is the actionable, let it proceed normally
            if (stack[0] === actionable) return;

            // Otherwise, prevent the original click and trigger actionable
            e.stopPropagation();
            e.preventDefault();
            // some overlays may block focus/click; use dispatchEvent to simulate natural click
            const evt = new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y });
            actionable.dispatchEvent(evt);
            // Also call .click() as a fallback
            try { actionable.click && actionable.click(); } catch (err) {}
            console.info('Forwarded header click to', actionable);
        } catch (err) { /* ignore */ }
    }

    // use capture phase to run before targets
    document.addEventListener('click', onCaptureClick, true);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHeaderClickForwarder);
} else {
    initHeaderClickForwarder();
}

/* Detailed blocker detector and debug panel
   - lists fixed/absolute elements that overlap the header area
   - allows temporary disabling of pointer-events or removal
   - auto-disables blockers after detection to restore interaction
*/
function detectAndReportBlockers() {
    const panelId = 'blockerDebugPanel';
    if (document.getElementById(panelId)) return;

    const header = document.querySelector('.header');
    if (!header) return;

    const panel = document.createElement('div');
    panel.id = panelId;
    panel.innerHTML = '<h4>UI Blockers</h4><div class="blocker-controls"><button id="bdAutoDisable">Auto-disable blocking elements</button><button id="bdClose">Закрыть</button></div><div id="bdList"></div>';
    document.body.appendChild(panel);

    const listEl = panel.querySelector('#bdList');
    const autoBtn = panel.querySelector('#bdAutoDisable');
    const closeBtn = panel.querySelector('#bdClose');

    function findBlockers() {
        listEl.innerHTML = '';
        const headerRect = header.getBoundingClientRect();
        const candidates = Array.from(document.querySelectorAll('body *'));
        const blockers = [];

        candidates.forEach(el => {
            if (el === panel || panel.contains(el)) return;
            if (el === document.documentElement || el === document.body) return;
            try {
                const s = getComputedStyle(el);
                if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity||'1') <= 0) return;
                if (!(s.position === 'fixed' || s.position === 'absolute')) return;
                const zi = parseInt(s.zIndex) || 0;
                // ignore known small helpers
                const r = el.getBoundingClientRect();
                // check intersection with header area
                const intersects = !(r.right < headerRect.left || r.left > headerRect.right || r.bottom < headerRect.top || r.top > headerRect.bottom);
                if (intersects && zi >= 20) {
                    blockers.push({ el, zi, rect: r, pos: s.position });
                }
            } catch (e) { }
        });

        if (!blockers.length) {
            const ok = document.createElement('div');
            ok.textContent = 'No obvious blockers detected.';
            ok.style.padding = '6px';
            listEl.appendChild(ok);
            return blockers;
        }

        blockers.forEach((b, idx) => {
            const row = document.createElement('div');
            row.className = 'blocker-item';
            const meta = document.createElement('div'); meta.className = 'meta';
            meta.innerHTML = `<b>${b.el.tagName.toLowerCase()}${b.el.id?('#'+b.el.id):''} ${b.el.className?'.'+b.el.className.split(' ').join('.') : ''}</b><span>z-index: ${b.zi} • ${Math.round(b.rect.width)}x${Math.round(b.rect.height)} @ ${Math.round(b.rect.top)},${Math.round(b.rect.left)}</span>`;
            const btnDisable = document.createElement('button'); btnDisable.textContent = 'Disable';
            const btnRemove = document.createElement('button'); btnRemove.textContent = 'Remove';

            btnDisable.addEventListener('click', () => {
                try {
                    b.el.dataset._prevPointer = b.el.style.pointerEvents || '';
                    b.el.style.pointerEvents = 'none';
                    btnDisable.textContent = 'Disabled';
                } catch (e) { console.warn(e); }
            });

            btnRemove.addEventListener('click', () => {
                try { b.el.remove(); row.remove(); } catch (e) { console.warn(e); }
            });

            const actions = document.createElement('div');
            actions.appendChild(btnDisable);
            actions.appendChild(btnRemove);

            row.appendChild(meta);
            row.appendChild(actions);
            listEl.appendChild(row);
        });

        return blockers;
    }

    function autoDisable() {
        const found = findBlockers();
        if (!found || !found.length) return;
        found.forEach(b => {
            try {
                b.el.dataset._prevPointer = b.el.style.pointerEvents || '';
                b.el.style.pointerEvents = 'none';
                console.info('Auto-disabled pointer-events for', b.el);
            } catch (e) {}
        });
        // re-enable after 8s
        setTimeout(() => {
            found.forEach(b => {
                try { b.el.style.pointerEvents = b.el.dataset._prevPointer || ''; } catch (e) {}
            });
        }, 8000);
    }

    autoBtn.addEventListener('click', autoDisable);
    closeBtn.addEventListener('click', () => panel.remove());

    // run detection on load and on interactions
    findBlockers();
    setTimeout(findBlockers, 1200);
    window.addEventListener('resize', findBlockers, { passive: true });
    window.addEventListener('scroll', findBlockers, { passive: true });
}

/* Support chat widget (front-end) */
function initSupportChat(){
    // Inject chat HTML
    if (document.getElementById('supportChat')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'support-chat';
    wrapper.id = 'supportChat';
    wrapper.innerHTML = `
        <div class="support-panel" id="supportPanel" style="display:none;">
            <div class="support-header">
                <div>Поддержка</div>
                <button id="closeSupport" class="close-btn">&times;</button>
            </div>
            <div class="support-messages" id="supportMessages"></div>
            <div class="support-input">
                <input id="supportInput" placeholder="Напишите сообщение..." />
                <button id="supportSend" class="btn-primary">Отправить</button>
            </div>
        </div>
        <button class="support-btn" id="openSupport" title="Чат поддержки"><i class="fas fa-comments"></i></button>
    `;
    document.body.appendChild(wrapper);

    const openBtn = document.getElementById('openSupport');
    const panel = document.getElementById('supportPanel');
    const closeBtn = document.getElementById('closeSupport');
    const sendBtn = document.getElementById('supportSend');
    const input = document.getElementById('supportInput');
    const messagesBox = document.getElementById('supportMessages');

    function renderMessages(){
        const list = JSON.parse(localStorage.getItem('supportMessages') || '[]');
        messagesBox.innerHTML = '';
        list.forEach(m => {
            const el = document.createElement('div');
            el.className = 'support-msg ' + (m.from === 'me' ? 'me' : 'admin');
            el.innerHTML = `<div class="bubble">${escapeHtml(m.text)}</div>`;
            messagesBox.appendChild(el);
        });
        messagesBox.scrollTop = messagesBox.scrollHeight;
    }

    function escapeHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

    openBtn.addEventListener('click', () => { panel.style.display = 'flex'; renderMessages(); });
    closeBtn.addEventListener('click', () => panel.style.display = 'none');

    sendBtn.addEventListener('click', sendMessage);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMessage(); });

    function sendMessage(){
        const text = input.value && input.value.trim();
        if (!text) return;
        const msg = { from: 'me', text: text, time: Date.now() };
        const list = JSON.parse(localStorage.getItem('supportMessages') || '[]');
        list.push(msg);
        localStorage.setItem('supportMessages', JSON.stringify(list));
        renderMessages();
        input.value = '';

        // send to server (if available)
        try {
            fetch('/api/support-message', {
                method: 'POST',
                headers: {'Content-Type':'application/json'},
                body: JSON.stringify({ name: 'Пользователь', email: '', message: text })
            }).catch(() => {/* ignore network errors */});
        } catch (e) { /* ignore */ }
    }
}

// Отрисовка товаров
function renderProducts() {
    // Clear previous grid timers to avoid orphaned intervals
    try {
        Array.from(document.querySelectorAll('.product-card')).forEach(card => {
            try { if (card && card.dataset && card.dataset._gridTimer) { clearInterval(Number(card.dataset._gridTimer)); card.dataset._gridTimer = ''; } } catch(e){}
        });
    } catch(e){}
    productsGrid.innerHTML = '';
    
    if (filteredProducts.length === 0) {
        productsGrid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; padding: 50px; color: #9ca3af;"><i class="fas fa-box-open" style="font-size: 64px; margin-bottom: 20px; display: block;"></i><h3>Товары не найдены</h3><p>Попробуйте изменить параметры поиска</p></div>';
        return;
    }
    
    filteredProducts.forEach(product => {
        const discount = Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100);
        const inCart = cart.some(item => item.id === product.id);
        const inFavorites = favorites.includes(product.id);
        // compare feature removed
        const inCompare = false;
        
        const productCard = document.createElement('div');
        productCard.className = 'product-card';
        // determine rating and counts using shared helper for consistency
        const ratingInfo = computeProductRating(product);
        const avgRating = ratingInfo.avgRating;
        const realReviewsCount = ratingInfo.realCount;
        const displayReviewsCount = ratingInfo.displayCount;
        // choose thumbnail: prefer product.images array/CSV then fallback to product.image
        let thumbSrc = product.image || 'https://via.placeholder.com/400x400?text=No+image';
        try {
            if (Array.isArray(product.images) && product.images.length) {
                const first = product.images[0];
                if (typeof first === 'string') thumbSrc = first;
                else if (first && typeof first === 'object') thumbSrc = first.url || first.src || first.image || thumbSrc;
            } else if (typeof product.images === 'string' && product.images.trim()) {
                thumbSrc = product.images.split(',')[0].trim();
            }
        } catch (e) { /* ignore */ }

        productCard.innerHTML = `
            <div class="product-actions">
                <button class="action-btn favorite ${inFavorites ? 'active' : ''}" data-id="${product.id}" title="В избранное">
                    <i class="fas fa-heart"></i>
                </button>
            </div>
            ${product.isNew ? '<div class="badge new-badge">Новинка</div>' : ''}
            ${product.freeShipping ? '<div class="badge shipping-badge">Бесплатная доставка</div>' : ''}
            <img src="${thumbSrc}" loading="lazy" alt="${product.title}" class="product-image" data-id="${product.id}">
            <div class="product-info">
                <div class="product-category">${getCategoryName(product.category)}</div>
                <div class="product-title">${product.title}</div>
                <div class="product-rating">
                    <div class="stars-inline">${renderStarsHTML(avgRating)}</div>
                    <span class="rating-number">${avgRating.toFixed(1)}</span>
                    ${ displayReviewsCount > 0 ? `<div class="rating-count">${displayReviewsCount} отзыв${displayReviewsCount%10===1 && displayReviewsCount%100!==11 ? '' : (displayReviewsCount%10>=2 && displayReviewsCount%10<=4 && (displayReviewsCount%100<10 || displayReviewsCount%100>=20) ? 'а' : 'ов')}</div>` : '' }
                </div>
                <div class="product-price">
                    <span class="current-price">${formatPrice(product.price)}</span>
                    <span class="old-price">${formatPrice(product.oldPrice)}</span>
                    <span class="discount">-${discount}%</span>
                </div>
                <button class="add-to-cart-btn ${inCart ? 'in-cart' : ''}" data-id="${product.id}">
                    ${inCart ? '✓ В корзине' : 'В корзину'}
                </button>
            </div>
        `;
        
        // Обработчики событий
        productCard.querySelector('.add-to-cart-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            addToCart(product.id);
        });

        productCard.querySelector('.favorite').addEventListener('click', (e) => {
            e.stopPropagation();
            toggleFavorite(product.id);
        });

        // compare feature fully removed

        // attach click handlers (open details) before DOM operations
        const imgEl = productCard.querySelector('.product-image');
        const titleEl = productCard.querySelector('.product-title');
        if (imgEl) imgEl.addEventListener('click', (e) => { e.stopPropagation(); showProductDetails(product.id); });
        if (titleEl) titleEl.addEventListener('click', (e) => { e.stopPropagation(); showProductDetails(product.id); });

        // append card to grid before DOM operations
        productsGrid.appendChild(productCard);

        // Setup grid autoplay carousel for product cards (4s, smooth fade) if multiple images
        try {
            // build images array similar to product detail
            let imgs = [];
            if (Array.isArray(product.images) && product.images.length) {
                imgs = product.images.map(i => (typeof i === 'string') ? i : (i && (i.url||i.src||i.image)) || null).filter(Boolean);
            } else if (typeof product.images === 'string' && product.images.trim()) {
                imgs = product.images.split(',').map(s=>s.trim()).filter(Boolean);
            } else if (product.image) imgs = [product.image];
            if (!imgs.length) imgs = [product.image || 'https://via.placeholder.com/400x400?text=No+image'];

            const imgEl = productCard.querySelector('.product-image');
            if (imgs.length > 1 && imgEl) {
                // ensure transition
                try { imgEl.style.transition = 'opacity 600ms ease'; } catch(e){}
                // start index at current src position
                let idx = imgs.indexOf(imgEl.src) >= 0 ? imgs.indexOf(imgEl.src) : 0;
                // clear any existing timer on this card
                try { if (productCard.dataset._gridTimer) { clearInterval(Number(productCard.dataset._gridTimer)); productCard.dataset._gridTimer = ''; } } catch(e){}
                const id = setInterval(() => {
                    try {
                        idx = (idx + 1) % imgs.length;
                        const next = imgs[idx];
                        try { imgEl.style.opacity = '0'; } catch(e){}
                        setTimeout(() => {
                            try {
                                imgEl.onload = () => { try { imgEl.style.opacity = '1'; } catch(e){} };
                                imgEl.src = next;
                            } catch(e){}
                        }, 120);
                    } catch(e){}
                }, 4000);
                productCard.dataset._gridTimer = String(id);
                // clear interval when card removed (guard)
                const obs = new MutationObserver(() => {
                    if (!document.body.contains(productCard)) {
                        try { clearInterval(Number(productCard.dataset._gridTimer)); } catch(e){}
                        try { obs.disconnect(); } catch(e){}
                    }
                });
                obs.observe(document.body, { childList: true, subtree: true });
            }
        } catch(e) { console.warn('grid carousel failed', e); }
        
    });
}

// Helper to render star icons for a rating (supports half star)
function renderStarsHTML(rating) {
    const full = Math.floor(rating);
    const half = (rating - full) >= 0.5 ? 1 : 0;
    const empty = 5 - full - half;
    let html = '';
    for (let i=0;i<full;i++) html += '<i class="fas fa-star" aria-hidden="true"></i>';
    if (half) html += '<i class="fas fa-star-half-alt" aria-hidden="true"></i>';
    for (let i=0;i<empty;i++) html += '<i class="far fa-star" aria-hidden="true"></i>';
    return `<span class="stars-inline-inner">${html}</span>`;
}

// Показать детали товара (расширенная модалка с галереей, вариантами, рекомендациями и таймером)
function showProductDetails(productId) {
    const product = productsData.find(p => p.id === productId);
    if (!product) return;

    // Declare selectedSize and selectedColor at function scope so renderDetailCartControls can access them
    let selectedSize = null;
    let selectedColor = null;

    const discount = product.oldPrice ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100) : 0;
    const inCart = cart.some(item => item.id === productId);
    const inFavorites = favorites.includes(productId);

    // Prepare images array (normalize string/CSV or array)
    let images = [];
    try {
        if (Array.isArray(product.images) && product.images.length) images = product.images.map(i => {
            if (!i) return null;
            if (typeof i === 'string') return i;
            if (typeof i === 'object') return i.url || i.src || i.image || null;
            return null;
        }).filter(Boolean);
        else if (typeof product.images === 'string' && product.images.trim()) images = product.images.split(',').map(s=>s.trim()).filter(Boolean);
        else if (product.image) images = [product.image];
    } catch (e) { images = [product.image || 'https://via.placeholder.com/600x600?text=No+image']; }
    if (!images || !images.length) images = [product.image || 'https://via.placeholder.com/600x600?text=No+image'];
    // Use shared helper to compute rating and counts
    const ratingInfo = computeProductRating(product);
    const avgRating = ratingInfo.avgRating;
    const realReviewsCount = ratingInfo.realCount;
    const displayReviewsCount = ratingInfo.displayCount;
    // record view for history
    try {
        const recent = JSON.parse(localStorage.getItem('recentlyViewed') || '[]');
        recent.push({ id: productId, time: Date.now() });
        localStorage.setItem('recentlyViewed', JSON.stringify(recent.slice(-200)));
    } catch (e) { }

    productDetails.innerHTML = `
        <div class="product-detail-layout">
            <div class="product-gallery">
                <div class="main-image">
                    <img src="${images[0]}" loading="lazy" alt="${product.title}" id="pdMainImage">
                    <button class="zoom-btn" id="pdZoomBtn" title="Увеличить изображение"><i class="fas fa-search-plus"></i></button>
                </div>
                <div class="thumbs" id="pdThumbs">
                    ${images.map(src => `<div class="thumb"><img src="${src}" loading="lazy" alt="thumb"></div>`).join('')}
                </div>
                <div style="margin-top:8px;">
                    <button class="btn-secondary" id="pdToggleReviews"><i class="fas fa-comments"></i> Отзывы</button>
                </div>
            </div>
            <div class="product-detail-info">
                <div class="product-category">${getCategoryName(product.category)} • ${product.brand || ''}</div>
                <h2 class="product-title-detail">${product.title}</h2>
                <div class="product-rating-wrapper">
                    <div class="stars-large">${renderStarsHTML(avgRating)}</div>
                    ${ displayReviewsCount > 0 ? `<span class="rating-count"><strong class="rating-number">${avgRating || '0'}</strong> / 5 • <a href="#pdReviews" class="review-link">${displayReviewsCount} отзыв${displayReviewsCount%10===1 && displayReviewsCount%100!==11 ? '' : (displayReviewsCount%10>=2 && displayReviewsCount%10<=4 && (displayReviewsCount%100<10 || displayReviewsCount%100>=20) ? 'а' : 'ов')}</a></span>` : '' }
                </div>
                <p class="product-description">${product.description || ''}</p>

                <div class="product-variants">
                    ${ (product.colors && Array.isArray(product.colors) && product.colors.length) ? `
                    <div class="variant-row">
                        <label>Цвет:</label>
                        <div class="colors" id="pdColors">
                            <!-- color swatches -->
                        </div>
                        <span class="color-name" id="pdColorName"></span>
                    </div>
                    ` : '' }
                    <!-- Gender selector removed per UI update -->
                    <div class="variant-row">
                        <label>Размер:</label>
                        <div class="sizes" id="pdSizes">
                            <!-- size buttons -->
                        </div>
                        <button class="size-guide-btn" id="pdSizeGuide" title="Таблица размеров"><i class="fas fa-ruler"></i></button>
                    </div>
                </div>

                <div class="product-price-section">
                    <div class="product-price-large">
                        <span class="current-price">${formatPrice(product.price || 0)}</span>
                        ${product.oldPrice ? `<span class="old-price-strike">${formatPrice(product.oldPrice)}</span>` : ''}
                    </div>
                    ${product.oldPrice ? `<div class="discount-badge"><i class="fas fa-tag"></i> Скидка ${discount}%<span class="savings">Экономия ${formatPrice(product.oldPrice - product.price)}</span></div>` : ''}
                </div>

                <div class="sale-timer" id="pdSaleTimer" aria-live="polite"></div>

                ${product.freeShipping ? '<div class="shipping-info"><i class="fas fa-truck"></i> Бесплатная доставка</div>' : ''}

                <div class="product-actions-detail">
                    <button class="btn-primary add-to-cart-detail" data-id="${product.id}">
                        <i class="fas fa-shopping-cart"></i>
                        ${inCart ? 'В корзине' : 'Добавить в корзину'}
                    </button>
                    <button class="btn-buy-now" id="pdBuyNow" data-id="${product.id}">
                        <i class="fas fa-bolt"></i>
                        Купить в 1 клик
                    </button>
                    <button class="action-btn-large favorite ${inFavorites ? 'active' : ''}" data-id="${product.id}" title="В избранное">
                        <i class="fas fa-heart"></i>
                    </button>
                </div>

                <div class="recommendations" id="pdRecommendations">
                    <h4>Рекомендуем</h4>
                    <div class="rec-grid" id="pdRecGrid"></div>
                </div>
                <div class="product-reviews" id="pdReviews">
                    <h4>Отзывы</h4>
                    <div class="pd-summary" id="pdReviewSummary" style="display:flex;gap:12px;align-items:center;margin-bottom:12px;flex-wrap:wrap;">
                        <div class="avg-rating-block">
                            <div class="avg-number"><span id="pdAvgRating">0</span>/5</div>
                            <div class="stars-avg" id="pdAvgStars"></div>
                        </div>
                        <div style="color:var(--muted-color); font-size:14px;">На основе <span id="pdTotalReviews">0</span> отзывов</div>
                        <div id="pdReviewBreakdown" style="display:flex;flex-direction:column;gap:6px;margin-left:12px;width:220px;max-width:40%;"></div>
                        <div style="margin-left:auto; display:flex; gap:8px; align-items:center;flex-wrap:wrap;">
                            <!-- review small controls removed per user request -->
                        </div>
                    </div>
                    <div id="pdReviewsList">Загрузка отзывов...</div>
                    <div style="text-align:center;margin-top:8px;"><button class="btn-secondary" id="pdLoadMore" style="display:none;">Показать ещё</button></div>

                    <form id="pdReviewForm" class="pd-review-form" onsubmit="return false;" style="margin-top:14px; display:none;">
                        <div style="display:flex;gap:8px;align-items:center;">
                            <div id="pdReviewStars" style="display:flex;gap:6px;">
                                <button type="button" class="star-btn" data-value="1">★</button>
                                <button type="button" class="star-btn" data-value="2">★</button>
                                <button type="button" class="star-btn" data-value="3">★</button>
                                <button type="button" class="star-btn" data-value="4">★</button>
                                <button type="button" class="star-btn" data-value="5">★</button>
                            </div>
                            <div style="color:var(--muted-color);font-size:13px;">Ваша оценка</div>
                        </div>
                        <textarea id="pdReviewText" placeholder="Напишите, что вам понравилось или не понравилось" rows="3"></textarea>
                        <div class="pd-review-actions" style="display:flex;justify-content:flex-end;align-items:center;">
                            <button type="button" class="btn-primary" id="pdSubmitReview">Отправить отзыв</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    `;

    // inject styles for the modal if not present
    if (!document.getElementById('product-detail-styles')) {
        const style = document.createElement('style');
        style.id = 'product-detail-styles';
        style.textContent = `
            /* Center product detail layout inside product modal */
            #productModal .modal-content, #productModal .modal-body { display:flex; justify-content:center; }
            #productModal .modal-content { padding: 18px; }
            /* Use single scrollbar on modal body; avoid inner scroll */
            #productModal .modal-body { max-height: 86vh; overflow:auto; }
            #productModal .modal-body::-webkit-scrollbar { width: 12px; }
            #productModal .modal-body::-webkit-scrollbar-track { background: rgba(255,255,255,0.06); border-radius: 10px; }
            #productModal .modal-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.22); border-radius: 10px; border: 2px solid rgba(0,0,0,0.4); }
            #productModal .modal-body::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.32); }
            .product-detail-layout { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; max-width:1120px; width:calc(100% - 40px); margin:0 auto; align-items:start; }
            /* Inner column should not scroll to avoid double scrollbars */
            .product-detail-info { max-height: unset; overflow: visible; }
            .product-gallery { display:flex; flex-direction:column; gap:12px; }
            .product-gallery .main-image { position:relative; border-radius: 12px; overflow: hidden; background: transparent; cursor: zoom-in; }
            .product-gallery .main-image img { width:100%; height:auto; max-height: calc(100vh - 300px); object-fit:cover; display:block; transition: transform 0.3s ease; filter: contrast(1.06) saturate(1.08); }
            .product-gallery .main-image:hover img { transform: scale(1.05); filter: contrast(1.08) saturate(1.12); }
            .zoom-btn { position:absolute; top:12px; right:12px; width:40px; height:40px; border-radius:50%; background:rgba(0,0,0,0.6); border:none; color:#fff; font-size:16px; cursor:pointer; backdrop-filter:blur(8px); opacity:0; transition: opacity 0.3s ease, transform 0.2s ease; z-index:10; }
            .main-image:hover .zoom-btn { opacity:1; }
            .zoom-btn:hover { transform: scale(1.1); background:rgba(0,0,0,0.8); }
            .thumbs { display:flex; gap:8px; margin-top:8px; overflow:auto; }
            .thumb { width:72px; height:72px; border-radius:8px; overflow:hidden; cursor:pointer; border:2px solid transparent; transition: all 0.3s ease; }
            .thumb img { width:100%; height:100%; object-fit:cover; display:block; filter: contrast(1.05) saturate(1.06); }
            .thumb:hover { border-color: rgba(255,255,255,0.08); transform: translateY(-2px); }
            .thumb.active { border-color: rgba(255,255,255,0.12); transform: translateY(-4px); box-shadow: 0 4px 12px rgba(0,0,0,0.3); }

            .product-detail-info { display:flex; flex-direction:column; gap:18px; position:relative; z-index:3; }
            .product-title-detail { font-size:26px; font-weight:700; margin:0; text-shadow: 0 2px 4px rgba(0,0,0,0.3); }
            .product-rating-wrapper { display:flex; align-items:center; gap:10px; }
            .stars-large { font-size:20px; color:#ffd166; }
            .rating-count { color:rgba(255,255,255,0.7); font-size:14px; }
            .review-link { color:var(--primary-color); text-decoration:none; transition: color 0.2s ease; }
            .review-link:hover { color:var(--primary-hover); text-decoration:underline; }
            .product-description { color:rgba(255,255,255,0.85); line-height:1.6; background:rgba(255,255,255,0.02); padding:12px; border-radius:8px; }
            
            .product-variants { display:flex; flex-direction:column; gap:16px; }
            .product-variants .variant-row { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
            .product-variants label { font-weight:600; min-width:80px; }
            .color-name { font-size:14px; color:var(--muted-color); font-style:italic; }
            .colors { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
            .swatch { width:42px; height:42px; border-radius:50%; border:2px solid rgba(255,255,255,0.06); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; transition: all 0.3s ease; }
            .swatch:hover { border-color: rgba(255,255,255,0.12); transform: translateY(-2px) scale(1.05); }
            .swatch.selected { box-shadow: 0 0 0 3px rgba(255,255,255,0.2), 0 6px 18px rgba(0,0,0,0.25); transform: translateY(-4px) scale(1.1); }
            
            .sizes { display:flex; gap:8px; flex-wrap:wrap; }
            .size-btn { padding:10px 16px; font-size:15px; border-radius:8px; border:1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); cursor:pointer; color:#fff; transition: all 0.3s ease; font-weight:500; }
            .size-btn:hover { border-color: rgba(255,255,255,0.15); background: rgba(255,255,255,0.04); transform: translateY(-2px); }
            .size-btn.selected { background: linear-gradient(90deg,var(--gradient-1-from),var(--gradient-1-to)); color: #fff; border-color:transparent; box-shadow: 0 4px 12px rgba(0,0,0,0.3); }
            .size-guide-btn { padding:8px 12px; border-radius:8px; border:1px solid rgba(255,255,255,0.06); background:transparent; color:#fff; cursor:pointer; transition: all 0.3s ease; }
            .size-guide-btn:hover { background:rgba(255,255,255,0.04); transform:scale(1.05); }
            
            #pdToggleReviews { padding:10px 16px; border-radius:10px; border:1px solid rgba(255,255,255,0.06); background:transparent; cursor:pointer; transition: all 0.3s ease; display:flex; align-items:center; gap:6px; font-weight:500; }
            #pdToggleReviews:hover { background: rgba(255,255,255,0.04); border-color: rgba(255,255,255,0.12); transform: translateY(-2px); }
            
            /* Gender controls removed */

            .product-price-section { display:flex; flex-direction:column; gap:10px; background: linear-gradient(135deg, rgba(255,255,255,0.03), rgba(255,255,255,0.01)); padding:16px; border-radius:12px; border:1px solid rgba(255,255,255,0.06); }
            .product-price-large { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
            .product-price-large .current-price { font-size:32px; font-weight:800; color:#10b981; text-shadow: 0 2px 4px rgba(16, 185, 129, 0.3); }
            .old-price-strike { color:#9ca3af; text-decoration:line-through; font-size:20px; opacity:0.7; }
            .discount-badge { display:inline-flex; align-items:center; gap:8px; padding:8px 14px; background: linear-gradient(135deg, #ef4444, #dc2626); border-radius:8px; color:#fff; font-weight:600; font-size:14px; box-shadow: 0 4px 12px rgba(239, 68, 68, 0.4); }
            .discount-badge i { font-size:16px; }
            .savings { margin-left:8px; font-size:12px; opacity:0.9; }
            .sale-timer { color: var(--danger-color); font-weight:600; font-size:15px; animation: pulse 2s ease-in-out infinite; }
            @keyframes pulse { 0%, 100% { opacity:1; } 50% { opacity:0.7; } }
            
            .product-actions-detail { display:flex; gap:12px; align-items:stretch; flex-wrap:wrap; }
            .add-to-cart-detail, .btn-buy-now { flex:1; min-width:180px; padding:14px 20px; border-radius:12px; font-size:16px; font-weight:600; display:flex; align-items:center; justify-content:center; gap:8px; cursor:pointer; transition: all 0.3s ease; border:none; }
            .add-to-cart-detail { background: linear-gradient(90deg, var(--gradient-1-from), var(--gradient-1-to)); color:#fff; }
            .add-to-cart-detail:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(0,0,0,0.3); }
            .btn-buy-now { background: linear-gradient(135deg, #f59e0b, #d97706); color:#fff; }
            .btn-buy-now:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(245, 158, 11, 0.4); }
            .action-btn-large { width:56px; height:56px; border-radius:12px; border:1px solid rgba(255,255,255,0.08); background:rgba(255,255,255,0.02); color:#fff; font-size:20px; cursor:pointer; transition: all 0.3s ease; display:flex; align-items:center; justify-content:center; }
            .action-btn-large:hover { background:rgba(255,255,255,0.06); transform: scale(1.05); }
            .action-btn-large.active { background: linear-gradient(135deg, #ef4444, #dc2626); color:#fff; border-color:transparent; }

            .recommendations { margin-top:20px; }
            .rec-grid { display:grid; grid-template-columns: repeat(auto-fill, minmax(140px,1fr)); gap:12px; margin-top:8px; }
            .rec-card { background: linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01)); border-radius:8px; padding:8px; cursor:pointer; display:flex; flex-direction:column; gap:8px; }
            .rec-card img { width:100%; height:100px; object-fit:cover; border-radius:6px; }
            .rec-card .title { font-size:13px; font-weight:600; }

            @media (max-width:768px) { .product-detail-layout { grid-template-columns: 1fr; } .product-gallery .main-image img { height:320px; } }

            /* Reviews inside product detail */
            .product-reviews { margin-top:18px; display:none; }
            .pd-review-form { display:flex; flex-direction:column; gap:8px; margin-top:10px; }
            .pd-review-form textarea { width:100%; min-height:80px; padding:10px; border-radius:8px; border:1px solid rgba(255,255,255,0.06); background: rgba(0,0,0,0.4); color:#fff; }
            .pd-review-photos input { color: #fff; }
            .pd-review-actions { display:flex; justify-content:flex-end; }
            .pd-review-card { padding:10px; border-radius:8px; background: rgba(255,255,255,0.02); margin-bottom:10px; }
            .pd-review-meta { color: rgba(255,255,255,0.8); font-size:13px; margin-bottom:8px; }
            .pd-review-text { color: rgba(255,255,255,0.9); margin-bottom:8px; }
            .pd-review-photos-list { display:flex; gap:8px; }
            .pd-review-photos-list img { width:84px; height:84px; object-fit:cover; border-radius:6px; }

            /* Enhanced review visuals */
            #pdReviewBreakdown { font-size:13px; color:var(--muted-color); }
            .pd-break-row { display:flex; align-items:center; gap:8px; }
            .pd-break-label { width:34px; text-align:right; color:var(--muted-color); }
            .pd-break-bar { flex:1; height:10px; background:rgba(255,255,255,0.04); border-radius:6px; overflow:hidden; }
            .pd-break-fill { height:100%; background: linear-gradient(90deg, var(--gradient-1-from), var(--gradient-1-to)); border-radius:6px; }
            .pd-break-count { width:36px; text-align:right; color:var(--muted-color); font-size:13px; }

            .pd-review-card { padding:14px; border-radius:12px; background: linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01)); box-shadow: 0 8px 30px rgba(2,6,20,0.5); margin-bottom:12px; }
            .pd-review-meta { color: rgba(255,255,255,0.85); font-size:13px; margin-bottom:8px; display:flex; align-items:center; gap:8px; }
            .pd-review-stars { color: #ffd166; font-weight:700; }
            .pd-review-text { color: rgba(255,255,255,0.95); font-size:15px; line-height:1.45; margin-bottom:10px; }
            .pd-review-photos-list img { width:90px; height:90px; border-radius:8px; box-shadow:0 8px 30px rgba(2,6,20,0.4); cursor:zoom-in; }

            /* star buttons for review input */
            .star-btn { font-size:18px; padding:6px 8px; border-radius:6px; border:1px solid rgba(255,255,255,0.04); background:transparent; color:rgba(255,255,255,0.45); cursor:pointer; }
            .star-btn.selected { color:#ffd166; background: rgba(255,209,102,0.06); border-color: rgba(255,209,102,0.12); }

            /* selects and load more */
            #pdSortReviews, #pdFilterRating { background: rgba(255,255,255,0.02); padding:8px 10px; border-radius:8px; border:1px solid rgba(255,255,255,0.04); color:inherit; }
            #pdLoadMore { padding:10px 14px; border-radius:10px; background: linear-gradient(90deg,var(--gradient-1-from),var(--gradient-1-to)); border:none; color:#fff; cursor:pointer; }

            /* ensure the right column scrolls nicely inside modal */
            .product-detail-info { max-height: 82vh; overflow:auto; padding-right:8px; }
            .product-detail-info::-webkit-scrollbar { width:8px; }
            .product-detail-info::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.06); border-radius:6px; }

            /* Detail cart controls */
            .pd-cart-controls { display:flex; gap:12px; align-items:center; }
            .pd-cart-controls .qty-control { display:inline-flex; gap:8px; align-items:center; background: rgba(255,255,255,0.02); padding:6px; border-radius:8px; }
            .pd-cart-controls .qty-control button { width:36px; height:36px; border-radius:8px; border:none; background: rgba(255,255,255,0.04); color:#fff; font-size:18px; cursor:pointer; }
            .pd-cart-controls .pd-go-to-cart .btn-primary { padding:10px 14px; }


            /* Reviews inside product detail */
            .product-reviews { margin-top:18px; }
            .pd-review-form { display:flex; flex-direction:column; gap:8px; margin-top:10px; }
            .pd-review-form textarea { width:100%; min-height:80px; padding:10px; border-radius:8px; border:1px solid rgba(255,255,255,0.06); background: rgba(0,0,0,0.4); color:#fff; }
            .pd-review-photos input { color: #fff; }
            .pd-review-actions { display:flex; justify-content:flex-end; }
            .pd-review-card { padding:10px; border-radius:8px; background: rgba(255,255,255,0.02); margin-bottom:10px; }
            .pd-review-meta { color: rgba(255,255,255,0.8); font-size:13px; margin-bottom:8px; }
            .pd-review-text { color: rgba(255,255,255,0.9); margin-bottom:8px; }
            .pd-review-photos-list { display:flex; gap:8px; }
            .pd-review-photos-list img { width:84px; height:84px; object-fit:cover; border-radius:6px; }

            /* Detail cart controls */
            .pd-cart-controls { display:flex; gap:12px; align-items:center; }
            .pd-cart-controls .qty-control { display:inline-flex; gap:8px; align-items:center; background: rgba(255,255,255,0.02); padding:6px; border-radius:8px; }
            .pd-cart-controls .qty-control button { width:36px; height:36px; border-radius:8px; border:none; background: rgba(255,255,255,0.04); color:#fff; font-size:18px; cursor:pointer; }
            .pd-cart-controls .pd-go-to-cart .btn-primary { padding:10px 14px; }
        `;
        document.head.appendChild(style);
    }

    // Gallery interactions
    const mainImg = productDetails.querySelector('#pdMainImage');
    const thumbs = Array.from(productDetails.querySelectorAll('#pdThumbs .thumb'));
    thumbs.forEach((t, idx) => {
        t.addEventListener('click', () => {
            thumbs.forEach(x => x.classList.remove('active'));
            t.classList.add('active');
            const img = t.querySelector('img');
            if (img && mainImg) {
                // fade-out -> change src -> fade-in
                try { mainImg.style.opacity = '0'; } catch(e){}
                const nextSrc = img.src;
                // after small delay change src so fade looks smooth
                setTimeout(() => {
                    mainImg.onload = () => { try { mainImg.style.opacity = '1'; } catch(e){} };
                    mainImg.src = nextSrc;
                }, 80);
            }
        });
    });
    if (thumbs[0]) thumbs[0].classList.add('active');

    // Removed modal autoplay: carousel autoplay for product cards implemented on main grid instead

    // Reviews toggle button: show/hide reviews and form
    const toggleReviewsBtn = productDetails.querySelector('#pdToggleReviews');
    if (toggleReviewsBtn) {
        // make button more visible
        toggleReviewsBtn.classList.add('btn-primary');
        toggleReviewsBtn.style.fontWeight = '700';
        toggleReviewsBtn.style.borderRadius = '10px';
        toggleReviewsBtn.style.padding = '10px 14px';

        // find review blocks and remember original positions so we can restore them
        const reviewsEl = productDetails.querySelector('#pdReviews');
        const formEl = productDetails.querySelector('#pdReviewForm');
        try {
            if (reviewsEl) {
                reviewsEl.style.display = 'none';
                reviewsEl._origParent = reviewsEl.parentElement;
                reviewsEl._origNext = reviewsEl.nextElementSibling;
            }
            if (formEl) {
                formEl.style.display = 'none';
                formEl._origParent = formEl.parentElement;
                formEl._origNext = formEl.nextElementSibling;
            }
        } catch (e) { /* ignore */ }

        toggleReviewsBtn.addEventListener('click', () => {
            try {
                if (!reviewsEl) return;
                const isHidden = reviewsEl.style.display === 'none';

                if (isHidden) {
                    // Move reviews (and form) directly under the reviews button inside the gallery
                    const gallery = toggleReviewsBtn.closest('.product-gallery');
                    if (gallery) {
                        // insert reviews right after the button's parent node so it appears under the button
                        const afterEl = toggleReviewsBtn.parentElement;
                        if (afterEl) {
                            afterEl.insertAdjacentElement('afterend', reviewsEl);
                            if (formEl) reviewsEl.insertAdjacentElement('afterend', formEl);
                        }
                    }

                    // mark as floating (CSS will style this variant)
                    try { reviewsEl.classList.add('reviews-floating'); if (formEl) formEl.classList.add('reviews-floating'); } catch (e) {}

                    reviewsEl.style.display = '';
                    if (formEl) formEl.style.display = '';

                    // render and ensure the reviews are visible under the button
                    try { renderReviews(product.id); } catch (e) {}
                    // scroll so the reviews panel is visible just under the button
                    try { reviewsEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch(e) {}
                } else {
                    // hide and move back to original position
                    reviewsEl.style.display = 'none';
                    if (formEl) formEl.style.display = 'none';

                    try {
                        if (reviewsEl._origParent) {
                            if (reviewsEl._origNext) reviewsEl._origParent.insertBefore(reviewsEl, reviewsEl._origNext);
                            else reviewsEl._origParent.appendChild(reviewsEl);
                        }
                        if (formEl && formEl._origParent) {
                            if (formEl._origNext) formEl._origParent.insertBefore(formEl, formEl._origNext);
                            else formEl._origParent.appendChild(formEl);
                        }
                        try { reviewsEl.classList.remove('reviews-floating'); if (formEl) formEl.classList.remove('reviews-floating'); } catch (e) {}
                    } catch (e) { /* ignore restore errors */ }
                }
            } catch (err) { console.warn('pdToggleReviews failed', err); }
        });
        // if user clicks the inline review link, open and scroll
        const reviewLink = productDetails.querySelector('.review-link');
        if (reviewLink) {
            reviewLink.addEventListener('click', (ev) => {
                ev.preventDefault();
                try {
                    // if hidden, open via toggle
                    const isHidden = reviewsEl && (reviewsEl.style.display === 'none');
                    if (isHidden) toggleReviewsBtn.click();
                    setTimeout(() => { try { reviewsEl && reviewsEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch(e){} }, 120);
                } catch (e) {}
            });
        }
    }

    // Colors
    const colorsEl = productDetails.querySelector('#pdColors');
    if (colorsEl) {
        const colors = Array.isArray(product.colors) ? product.colors : (product.color ? [product.color] : []);
        colors.forEach(c => {
            const sw = document.createElement('button'); sw.className = 'swatch'; sw.title = typeof c === 'string' ? c : (c.name || '');
            sw.style.background = (typeof c === 'string') ? c : (c.hex || '#ddd');
            sw.addEventListener('click', () => {
                productDetails.querySelectorAll('.swatch').forEach(s => s.classList.remove('selected'));
                sw.classList.add('selected'); selectedColor = c;
                // if color provides an image, swap main
                if (c.image) mainImg.src = c.image;
            });
            colorsEl.appendChild(sw);
        });
        // pick first element swatch (avoid text/comment nodes)
        const firstSwatch = colorsEl.querySelector('.swatch');
        if (firstSwatch) { firstSwatch.classList.add('selected'); selectedColor = colors[0]; }
    }

    // Sizes
    const sizesEl = productDetails.querySelector('#pdSizes');
    if (sizesEl) {
        const sizes = Array.isArray(product.sizes) ? product.sizes : (product.size ? [product.size] : []);
        sizes.forEach(sz => {
            const b = document.createElement('button'); b.className = 'size-btn'; b.textContent = sz;
            // support optional disabled sizes array on product: product.unavailableSizes
            const unavailable = Array.isArray(product.unavailableSizes) && product.unavailableSizes.indexOf(sz) !== -1;
            if (unavailable) {
                b.classList.add('disabled');
                b.setAttribute('aria-disabled','true');
            } else {
                b.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (b.classList.contains('selected')) return; // idempotent: keep selected when clicked again
                    productDetails.querySelectorAll('.size-btn').forEach(x => x.classList.remove('selected'));
                    b.classList.add('selected');
                    selectedSize = sz;
                    // Update cart controls when size changes
                    renderDetailCartControls(product.id);
                });
            }
            sizesEl.appendChild(b);
        });
        // choose first available size by default
        try {
            const first = sizesEl.querySelector('.size-btn:not(.disabled)');
            if (first) { first.classList.add('selected'); selectedSize = first.textContent; }
        } catch (e) {}
    }

    // Gender selector removed

    // Sale countdown
    const timerEl = productDetails.querySelector('#pdSaleTimer');
    if (timerEl) {
        // clear previous timer if any
        if (productModal.dataset._saleTimer) { clearInterval(productModal.dataset._saleTimer); productModal.dataset._saleTimer = '' }
        if (product.saleEnds) {
            function updateTimer() {
                const end = new Date(product.saleEnds).getTime();
                const now = Date.now();
                let diff = Math.max(0, end - now);
                if (diff <= 0) { timerEl.textContent = 'Акция закончилась'; clearInterval(interval); return; }
                const h = String(Math.floor(diff / 3600000)).padStart(2,'0');
                const m = String(Math.floor((diff % 3600000) / 60000)).padStart(2,'0');
                const s = String(Math.floor((diff % 60000) / 1000)).padStart(2,'0');
                timerEl.textContent = `До конца акции ${h}:${m}:${s}`;
            }
            updateTimer();
            const interval = setInterval(updateTimer, 1000);
            productModal.dataset._saleTimer = interval;
        } else {
            timerEl.textContent = '';
        }
    }

    // Recommendations
    const recGrid = productDetails.querySelector('#pdRecGrid');
    if (recGrid) {
        recGrid.innerHTML = '';
        const recIds = Array.isArray(product.recommendations) ? product.recommendations : [];
        const recs = recIds.map(id => productsData.find(p => p.id === id)).filter(Boolean).slice(0,6);
        // fallback: show top-selling (by reviews)
        if (!recs.length) {
            const others = productsData.filter(p => p.id !== productId).sort((a,b)=>b.reviews-a.reviews).slice(0,6);
            others.forEach(p => recs.push(p));
        }
        recs.forEach(r => {
            const card = document.createElement('div'); card.className = 'rec-card';
            card.innerHTML = `<img src="${r.image}" loading="lazy" alt="${r.title}"><div class="title">${r.title}</div><div class="price">${formatPrice(r.price)}</div>`;
            card.addEventListener('click', () => showProductDetails(r.id));
            recGrid.appendChild(card);
        });
    }

    // action handlers
    const addBtn = productDetails.querySelector('.add-to-cart-detail');
    if (addBtn) addBtn.addEventListener('click', (e) => { 
        e.stopPropagation();
        try { console.log('DEBUG: modal addBtn clicked', { productId: product.id, selectedSize: selectedSize, selectedColor: selectedColor }); } catch(e){}
        addToCart(product.id, { size: selectedSize, color: selectedColor });
        try { renderDetailCartControls(product.id); } catch(e) { console.warn('renderDetailCartControls not available in this scope', e); }
    });
    const favBtn = productDetails.querySelector('.favorite');
    if (favBtn) favBtn.addEventListener('click', function(){ toggleFavorite(product.id); this.classList.toggle('active'); });

    // Zoom button handler
    const zoomBtn = productDetails.querySelector('#pdZoomBtn');
    if (zoomBtn) {
        zoomBtn.addEventListener('click', () => {
            const mainImgEl = productDetails.querySelector('#pdMainImage');
            if (mainImgEl && mainImgEl.src) {
                openReviewLightbox(mainImgEl.src);
            }
        });
    }

    // enhance pdSortReviews select: add option to show only reviews with photos
    const sortSel = productDetails.querySelector('#pdSortReviews');
    const filterSel = productDetails.querySelector('#pdFilterRating');
    if (sortSel) {
        // add an option for "с фото" if not present
        if (![...sortSel.options].some(o => o.value === 'with_photos')) {
            const opt = document.createElement('option'); opt.value = 'with_photos'; opt.text = 'С фото';
            sortSel.appendChild(opt);
        }
        sortSel.addEventListener('change', () => {
            const v = sortSel.value;
            if (v === 'with_photos') renderReviews(product.id, { withPhotos: true });
            else renderReviews(product.id, { sort: v, page: 1 });
        });
    }
    if (filterSel) {
        filterSel.addEventListener('change', () => {
            renderReviews(product.id, { page: 1 });
        });
    }

    // Buy in 1 click handler
    const buyNowBtn = productDetails.querySelector('#pdBuyNow');
    if (buyNowBtn) {
        buyNowBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            addToCart(product.id, { size: selectedSize, color: selectedColor });
            setTimeout(() => {
                closeModalSafely(productModal);
                const cartModal = document.getElementById('cartModal');
                openModalSafely(cartModal, renderCart);
            }, 300);
        });
    }

    // Color hover handler to show color name
    const colorNameEl = productDetails.querySelector('#pdColorName');
    if (colorNameEl) {
        const colorSwatches = productDetails.querySelectorAll('.swatch');
        colorSwatches.forEach(sw => {
            sw.addEventListener('mouseenter', () => {
                const colorName = sw.getAttribute('title');
                if (colorName) colorNameEl.textContent = colorName;
            });
            sw.addEventListener('mouseleave', () => {
                colorNameEl.textContent = '';
            });
        });
    }

    // Size guide handler
    const sizeGuideBtn = productDetails.querySelector('#pdSizeGuide');
    if (sizeGuideBtn) {
        sizeGuideBtn.addEventListener('click', () => {
            alert('Таблица размеров:\n\nS: 44-46\nM: 48-50\nL: 52-54\nXL: 56-58\nXXL: 60-62');
        });
    }

    // Review filter handlers
    // Apply filters only by rating and sort (removed photo/positive filters)
    const applyReviewFilters = () => {
        const minRating = parseInt(productDetails.querySelector('#pdFilterRating')?.value || '0');
        const sort = productDetails.querySelector('#pdSortReviews')?.value || 'new';
        renderReviews(product.id, { sort, min: minRating });
    };

    // render cart controls inside detail modal
    function renderDetailCartControls(pid) {
        const wrapper = productDetails.querySelector('.product-actions-detail');
        if (!wrapper) return;
        
        // Check if item with current size/color is in cart
        const keyForCurrent = `${pid}::${selectedSize||''}::${selectedColor||''}`;
        let existing = cart.find(i => String(i.cartKey || '') === String(keyForCurrent));
        
        if (!existing) {
            // Show add button
            wrapper.innerHTML = `<button class="btn-primary add-to-cart-detail" data-id="${pid}"><i class="fas fa-shopping-cart"></i> Добавить в корзину</button>
                <button class="action-btn-large favorite ${favorites.includes(pid)?'active':''}" data-id="${pid}"><i class="fas fa-heart"></i></button>`;
            
            const addBtn = wrapper.querySelector('.add-to-cart-detail');
            if (addBtn) addBtn.addEventListener('click', (e) => { 
                e.stopPropagation(); 
                
                // Show "Added" feedback
                addBtn.innerHTML = '<i class="fas fa-check"></i> Добавлено';
                addBtn.style.background = 'linear-gradient(135deg, #10b981, #059669)';
                addBtn.disabled = true;
                
                // Add to cart with selected size and color
                addToCart(pid, { size: selectedSize, color: selectedColor });
                
                // Switch to +/- controls after short delay
                setTimeout(() => {
                    renderDetailCartControls(pid);
                }, 600);
            });
            
            const favBtn = wrapper.querySelector('.favorite'); 
            if (favBtn) favBtn.addEventListener('click', function(e){ 
                e.stopPropagation(); 
                toggleFavorite(pid); 
                this.classList.toggle('active'); 
            });
            return;
        }
        
        // Show quantity controls + "Go to cart" button
        wrapper.innerHTML = `
            <div class="pd-cart-controls">
                <div class="qty-control">
                    <button class="pd-decrease" aria-label="Уменьшить">−</button>
                    <span class="pd-qty">${existing.quantity}</span>
                    <button class="pd-increase" aria-label="Увеличить">+</button>
                </div>
                <div class="pd-go-to-cart">
                    <button type="button" class="btn-primary" id="pdGoToCart">Перейти в корзину</button>
                </div>
            </div>
        `;
        
        const dec = wrapper.querySelector('.pd-decrease');
        const inc = wrapper.querySelector('.pd-increase');
        const qtyEl = wrapper.querySelector('.pd-qty');
        const go = wrapper.querySelector('#pdGoToCart');
        
        if (dec) dec.addEventListener('click', (e) => { 
            e.stopPropagation(); 
            updateQuantity(keyForCurrent, -1); 
            const it = cart.find(i=>String(i.cartKey||'')===String(keyForCurrent)); 
            if (it) qtyEl.textContent = it.quantity; 
            else renderDetailCartControls(pid); 
        });
        
        if (inc) inc.addEventListener('click', (e) => { 
            e.stopPropagation(); 
            updateQuantity(keyForCurrent, 1); 
            const it = cart.find(i=>String(i.cartKey||'')===String(keyForCurrent)); 
            if (it) qtyEl.textContent = it.quantity; 
        });
        
        if (go) go.addEventListener('click', (e) => {
            e.stopPropagation();
            try {
                ensureModalStructure(cartModal);
                openModalSafely(cartModal, renderCart);
            } catch(e){ console.warn(e); }
        });
    }

    // Initially render detail cart controls depending on cart state
    renderDetailCartControls(product.id);

    // Reviews: load, render, submit
    function loadReviews(pid) {
        try {
            const raw = JSON.parse(localStorage.getItem('reviews') || '{}');
            return raw[pid] || [];
        } catch (e) { return []; }
    }
    function saveReview(pid, review) {
        try {
            // normalize rating to integer 1..5 before saving
            try { review.rating = Math.min(5, Math.max(1, parseInt(review.rating) || 5)); } catch(e){ review.rating = 5; }
            const raw = JSON.parse(localStorage.getItem('reviews') || '{}');
            raw[pid] = raw[pid] || [];
            raw[pid].unshift(review);
            localStorage.setItem('reviews', JSON.stringify(raw));
            // also try to POST to server if endpoint exists
            try { fetch('/reviews', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ productId: pid, review }) }).catch(()=>{}); } catch(e){}
        } catch(e){}
    }

    // Enhanced reviews renderer with sorting, filtering and pagination
    function renderReviews(pid, opts = {}) {
        const listEl = productDetails.querySelector('#pdReviewsList');
        if (!listEl) return;
        const sortSel = productDetails.querySelector('#pdSortReviews');
        const filterSel = productDetails.querySelector('#pdFilterRating');
        const loadMoreBtn = productDetails.querySelector('#pdLoadMore');
        const avgEl = productDetails.querySelector('#pdAvgRating');
        const totalEl = productDetails.querySelector('#pdTotalReviews');
        const avgStarsEl = productDetails.querySelector('#pdAvgStars');

        let reviews = loadReviews(pid) || [];
        try { console.debug('renderReviews pid', pid, 'reviews raw:', JSON.parse(localStorage.getItem('reviews')||'{}')[pid], 'loaded:', reviews); } catch(e){}
        const total = reviews.length;

        // compute average and breakdown
        const breakdown = [0,0,0,0,0]; // index 0 for 1*, 4 for 5*
        let sum = 0;
        reviews.forEach(r => {
            let v = 5;
            try { v = Number(r.rating) || 5; } catch(e) { v = 5; }
            if (!Number.isFinite(v)) v = 5;
            v = Math.min(5, Math.max(1, Math.round(v)));
            sum += v;
            breakdown[v-1] = (breakdown[v-1]||0)+1;
        });
        const avg = reviews.length ? (sum / reviews.length) : 0;
        if (avgEl) avgEl.textContent = avg ? avg.toFixed(1) : '0';
        if (totalEl) totalEl.textContent = String(total);

        // render average stars using shared helper for consistent visuals
        if (avgStarsEl) {
            try { avgStarsEl.innerHTML = renderStarsHTML(avg); } catch(e) { avgStarsEl.textContent = avg ? avg.toFixed(1) : '0'; }
        }

        // render breakdown into the breakdown container
        try {
            const breakdownEl = productDetails.querySelector('#pdReviewBreakdown');
            if (breakdownEl) {
                const lines = [];
                for (let s=5; s>=1; s--) {
                    const cnt = breakdown[s-1] || 0;
                    const pct = total ? Math.round((cnt/total)*100) : 0;
                    lines.push(`<div class="pd-break-row"><div class="pd-break-label">${s}★</div><div class="pd-break-bar"><div class="pd-break-fill" style="width:${pct}%;"></div></div><div class="pd-break-count">${cnt}</div></div>`);
                }
                breakdownEl.innerHTML = lines.join('');
            }
        } catch (e) { /* ignore */ }

        // apply filter
        const filterVal = filterSel ? filterSel.value : 'all';
        if (filterVal && filterVal !== 'all') {
            const min = parseInt(filterVal) || 1;
            reviews = reviews.filter(r => (r.rating?parseInt(r.rating):5) >= min);
        }

        // apply additional filters (with photos, positive only)
        if (opts.withPhotos) {
            reviews = reviews.filter(r => r.photos && r.photos.length > 0);
        }
        if (opts.min && opts.min > 0) {
            reviews = reviews.filter(r => (r.rating?parseInt(r.rating):5) >= opts.min);
        }

        // apply sort
        const sortVal = opts.sort || (sortSel ? sortSel.value : 'new');
        if (sortVal === 'new') reviews.sort((a,b)=>b.time - a.time);
        else if (sortVal === 'old') reviews.sort((a,b)=>a.time - b.time);
        else if (sortVal === 'rating_desc') reviews.sort((a,b)=> (b.rating||5) - (a.rating||5));
        else if (sortVal === 'rating_asc') reviews.sort((a,b)=> (a.rating||5) - (b.rating||5));

        // render all reviews into a scrollable list (legacy pagination removed)
        const pageReviews = reviews;

        if (!pageReviews.length) {
            listEl.innerHTML = '<div class="empty-cart"><h4>Пока нет отзывов</h4><p>Будьте первым, кто оставит отзыв.</p></div>';
            if (loadMoreBtn) loadMoreBtn.style.display = 'none';
            return;
        }

        listEl.innerHTML = pageReviews.map(r => {
            const name = escapeHtml(r.name||'Покупатель');
            const date = new Date(r.time).toLocaleString();
            const rating = r.rating?parseInt(r.rating):5;
            const starsHtml = renderStarsHTML(rating);
            const photosHtml = (r.photos||[]).length ? `<div class="pd-review-photos-list">${r.photos.map(p=>`<img class="pd-review-photo" src="${p}" alt="photo" />`).join('')}</div>` : '';
            return `<div class="pd-review-card"><div class="pd-review-meta"><strong>${name}</strong> · <span class="pd-review-date">${date}</span> · <span class="pd-review-stars">${starsHtml}</span></div><div class="pd-review-text">${escapeHtml(r.text||'')}</div>${photosHtml}</div>`;
        }).join('');

        // load more visibility
        // We'll render all reviews into a scrollable list; hide the legacy "load more" button
        if (listEl) {
            listEl.style.maxHeight = '48vh';
            listEl.style.overflow = 'auto';
        }
        if (loadMoreBtn) loadMoreBtn.style.display = 'none';

        // wire photo lightbox handlers
        Array.from(listEl.querySelectorAll('.pd-review-photo')).forEach(img => {
            img.style.cursor = 'zoom-in';
            img.addEventListener('click', (e) => openReviewLightbox(e.currentTarget.src));
        });
    }

    // star rating selection handlers
    const starBtns = Array.from(productDetails.querySelectorAll('#pdReviewStars .star-btn'));
    if (starBtns.length) {
        starBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                starBtns.forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
            });
        });
    }

    const submitBtn = productDetails.querySelector('#pdSubmitReview');
    if (submitBtn) {
        submitBtn.addEventListener('click', async () => {
            const text = (productDetails.querySelector('#pdReviewText')||{value:''}).value.trim();
            const ratingEl = productDetails.querySelector('#pdReviewStars');
            let rating = 5;
            try {
                if (ratingEl) {
                    const sels = Array.from(ratingEl.querySelectorAll('.star-btn.selected'));
                    if (sels && sels.length) {
                        rating = Math.max(...sels.map(s => parseInt(s.dataset.value) || 0));
                    } else {
                        const sel = ratingEl.querySelector('.star-btn.selected');
                        if (sel) rating = parseInt(sel.dataset.value) || 5;
                    }
                }
            } catch(e){}
            // Allow empty text — require only a rating
            if (!rating || rating < 1 || rating > 5) return showNotification('Выберите оценку', 'warning');
            const photos = [];
            const review = { name: (localStorage.getItem('profile.name')||'Покупатель'), text, photos, time: Date.now(), rating };
            try { console.debug('Saving review for', product.id, 'rating', rating, 'review:', review); } catch(e){}
            saveReview(product.id, review);
            // sanitize stored reviews (fix malformed values) and refresh renders
            try { sanitizeStoredReviews(); } catch(e){}
            // re-render first page with fresh data
            renderReviews(product.id, { page: 1 });
            // update product detail summary and product list so averages/summaries sync
            try {
                const ratingInfo = computeProductRating(product);
                // reviews summary block
                const pdAvgEl = productDetails.querySelector('#pdAvgRating');
                const pdStarsEl = productDetails.querySelector('#pdAvgStars');
                const pdTotalEl = productDetails.querySelector('#pdTotalReviews');
                if (pdAvgEl) pdAvgEl.textContent = ratingInfo.avgRating ? ratingInfo.avgRating.toFixed(1) : '0';
                if (pdStarsEl) pdStarsEl.innerHTML = renderStarsHTML(ratingInfo.avgRating);
                if (pdTotalEl) pdTotalEl.textContent = String(ratingInfo.displayCount || 0);
                // header rating (near title)
                const headerStars = productDetails.querySelector('.product-rating-wrapper .stars-large');
                const headerRatingNumber = productDetails.querySelector('.product-rating-wrapper .rating-number');
                const headerRatingCount = productDetails.querySelector('.product-rating-wrapper .rating-count');
                if (headerStars) headerStars.innerHTML = renderStarsHTML(ratingInfo.avgRating);
                if (headerRatingNumber) headerRatingNumber.textContent = ratingInfo.avgRating ? ratingInfo.avgRating.toFixed(1) : '0';
                if (headerRatingCount) headerRatingCount.innerHTML = `${ratingInfo.displayCount} отзыв${ratingInfo.displayCount%10===1 && ratingInfo.displayCount%100!==11 ? '' : (ratingInfo.displayCount%10>=2 && ratingInfo.displayCount%10<=4 && (ratingInfo.displayCount%100<10 || ratingInfo.displayCount%100>=20) ? 'а' : 'ов')}`;
            } catch(e){}
            try { renderProducts(); } catch(e){}
            // clear form
            const ta = productDetails.querySelector('#pdReviewText'); if (ta) ta.value='';
            const fi = productDetails.querySelector('#pdReviewPhotos'); if (fi) fi.value='';
            // clear rating
            try { ratingEl.querySelectorAll('.star-btn').forEach(b=>b.classList.remove('selected')); } catch(e){}
            showNotification('Спасибо! Отзыв добавлен', 'success');
        });
    }

    // initial reviews render
    renderReviews(product.id, { page: 1 });

    // Wire review UI controls (sort/filter/load more, stars, cancel)
    try {
        const sortSel = productDetails.querySelector('#pdSortReviews');
        const filterSel = productDetails.querySelector('#pdFilterRating');
        const loadMoreBtn = productDetails.querySelector('#pdLoadMore');
        const starsWrap = productDetails.querySelector('#pdReviewStars');
        const cancelBtn = productDetails.querySelector('#pdCancelReview');

        if (sortSel) sortSel.addEventListener('change', () => renderReviews(product.id, { page: 1 }));
        if (filterSel) filterSel.addEventListener('change', () => renderReviews(product.id, { page: 1 }));
        // legacy load-more button removed — scrolling will show all loaded reviews

        if (starsWrap) {
            starsWrap.querySelectorAll('.star-btn').forEach(b => {
                b.addEventListener('click', () => {
                    starsWrap.querySelectorAll('.star-btn').forEach(x => x.classList.remove('selected'));
                    b.classList.add('selected');
                    // highlight previous stars
                    const v = parseInt(b.dataset.value || '5');
                    starsWrap.querySelectorAll('.star-btn').forEach(x => { if (parseInt(x.dataset.value) <= v) x.classList.add('selected'); });
                });
            });
        }
        if (cancelBtn) cancelBtn.addEventListener('click', () => {
            try { productDetails.querySelector('#pdReviewText').value = ''; productDetails.querySelector('#pdReviewPhotos').value = ''; productDetails.querySelectorAll('#pdReviewStars .star-btn').forEach(b=>b.classList.remove('selected')); } catch(e){}
        });
    } catch (e) { console.warn('wire reviews controls failed', e); }

    // Ensure we clear timer on modal close
    const closeHandler = () => {
        if (productModal.dataset._saleTimer) { try { clearInterval(productModal.dataset._saleTimer); } catch(e){} productModal.dataset._saleTimer = ''; }
        productModal.removeEventListener('transitionend', closeHandler);
    };

    // Lightbox for review images
    function openReviewLightbox(src) {
        try {
            let lb = document.getElementById('reviewLightbox');
            if (lb) lb.remove();
            lb = document.createElement('div'); lb.id = 'reviewLightbox'; lb.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);display:flex;align-items:center;justify-content:center;z-index:200000;cursor:zoom-out;';
            const img = document.createElement('img'); img.src = src; img.style.maxWidth = '92%'; img.style.maxHeight = '92%'; img.style.borderRadius = '10px'; img.style.boxShadow='0 20px 60px rgba(0,0,0,0.6)';
            lb.appendChild(img);
            lb.addEventListener('click', () => { try { lb.remove(); } catch(e){} });
            document.body.appendChild(lb);
        } catch (e) { console.warn('lightbox failed', e); }
    }

    // Use safe modal opening so header is hidden and body scroll locked
    try { openModalSafely(productModal); } catch (e) { productModal.classList.add('active'); }
}

// Добавить в корзину
function addToCart(productId, opts = {}) {
    let size = opts.size || null;
    const color = opts.color || null;
    const product = productsData.find(p => String(p.id) === String(productId));
    if (!product) return;

    // Determine default size if none provided: prefer first entry in `product.sizes`,
    // then `product.size`, then first variant size. Support sizes as strings or objects.
    function extractFirstSizeFromArray(arr) {
        if (!Array.isArray(arr) || arr.length === 0) return null;
        const v = arr[0];
        if (!v) return null;
        if (typeof v === 'string') return v.trim() || null;
        if (typeof v === 'object') return (v.size || v.value || v.label || '').toString().trim() || null;
        return null;
    }
    if (!size) {
        if (Array.isArray(product.sizes) && product.sizes.length) {
            size = extractFirstSizeFromArray(product.sizes) || null;
        } else if (product.size) {
            if (Array.isArray(product.size)) size = extractFirstSizeFromArray(product.size) || null;
            else size = String(product.size).split(',').map(s=>s.trim()).filter(Boolean)[0] || null;
        } else if (Array.isArray(product.variants) && product.variants.length) {
            const first = product.variants[0];
            if (first) size = (first.size || first.option || first.variant || '').toString().trim() || null;
        }
    }
    // choose a sensible thumbnail for the cart item (prefer images array, then images CSV, then image)
    let img = product && product.image ? product.image : '';
    try {
        if (Array.isArray(product.images) && product.images.length) {
            const first = product.images[0];
            img = (typeof first === 'string') ? first : (first && (first.url||first.src||first.image)) || img;
        } else if (typeof product.images === 'string' && product.images.trim()) {
            img = product.images.split(',')[0].trim();
        }
    } catch (e) {}

    const cartKey = `${productId}::${size||''}::${color||''}`;
    let existingItem = cart.find(item => item.cartKey === cartKey);

    if (existingItem) {
        existingItem.quantity = (existingItem.quantity || 0) + 1;
    } else {
        const newItem = Object.assign({}, product, {
            image: img,
            quantity: 1,
            selected: true,
            size: size || null,
            color: color || null,
            cartKey
        });
        cart.push(newItem);
    }

    saveCart();
    updateCounts();
    // pulse cart button to draw attention
    try {
        const cb = document.getElementById('cartBtn');
        if (cb) {
            cb.classList.add('pulse');
            setTimeout(() => cb.classList.remove('pulse'), 1400);
        }
    } catch (e) {}
    renderProducts();
    showNotification('Товар добавлен в корзину', 'success');
    // No longer re-render detail cart controls, button stays as "Add to Cart"
}

// Избранное
function toggleFavorite(productId) {
    const index = favorites.indexOf(productId);
    if (index > -1) {
        favorites.splice(index, 1);
        showNotification('Удалено из избранного', 'info');
    } else {
        favorites.push(productId);
        showNotification('Добавлено в избранное', 'success');
    }
    saveFavorites();
    updateCounts();
    renderProducts();
}

// Сравнение
// compare feature removed
function toggleCompare(productId) { /* no-op */ }

// Удалить из корзины
function removeFromCart(cartKey) {
    if (!cartKey) return;
    cart = cart.filter(item => String(item.cartKey || '') !== String(cartKey));
    saveCart();
    updateCounts();
    renderCart();
    renderProducts();
}

// Изменить количество
function updateQuantity(cartKey, delta) {
    if (!cartKey) return;
    const item = cart.find(it => String(it.cartKey || '') === String(cartKey));
    if (item) {
        item.quantity = (item.quantity || 0) + delta;
        if (item.quantity <= 0) {
            removeFromCart(cartKey);
        } else {
            saveCart();
            renderCart();
        }
    }
}

// Pending payments reconciliation: keep track of payments started by client
function loadPendingPayments() {
    try { return JSON.parse(localStorage.getItem('pendingPayments') || '[]'); } catch(e) { return []; }
}
function savePendingPayments(list) {
    try { localStorage.setItem('pendingPayments', JSON.stringify(list || [])); } catch(e) {}
}
async function reconcilePendingPayments() {
    try {
        const pending = loadPendingPayments();
        if (!pending || !pending.length) return;
        const res = await fetch('/orders');
        if (!res.ok) return;
        const orders = await res.json();
        let changed = false;
        const remainingPending = [];
        for (const p of pending) {
            const found = (orders||[]).find(o => (o.payment && o.payment.id && p.paymentId && String(o.payment.id) === String(p.paymentId)) || (p.orderId && String(o.id) === String(p.orderId)));
            if (found && found.payment && String(found.payment.status).toLowerCase().includes('succ')) {
                // remove paid items from cart by matching ids and quantities
                try {
                                    for (const it of (p.items||[])) {
                                    const cartItem = cart.find(c => String(c.id) === String(it.id));
                                    if (!cartItem) continue;
                                                    // decrement matching cart entry by cartKey (match id + size if present)
                                                        try {
                                                            if (it.size) {
                                                                const key = `${it.id}::${it.size||''}::${it.color||''}`;
                                                                const ci = cart.find(c => String(c.cartKey||'') === String(key));
                                                                if (ci) {
                                                                    ci.quantity = (ci.quantity || 0) - (it.quantity || 1);
                                                                    if ((ci.quantity || 0) <= 0) cart = cart.filter(c => String(c.cartKey||'') !== String(key));
                                                                }
                                                            } else {
                                                                // match any cart item with same product id (no size)
                                                                const ci = cart.find(c => String(c.id) === String(it.id) && !c.size);
                                                                if (ci) {
                                                                    ci.quantity = (ci.quantity || 0) - (it.quantity || 1);
                                                                    if ((ci.quantity || 0) <= 0) cart = cart.filter(c => !(String(c.id) === String(it.id) && !c.size));
                                                                }
                                                            }
                                                        } catch(e) { console.warn('reconcile pending decrement failed', e); }
                                }
                    saveCart(); updateCounts(); changed = true; showNotification('Оплаченные товары удалены из корзины', 'success');
                } catch(e) { console.warn('reconcile removal failed', e); }
            } else {
                // keep pending if not yet succeeded
                remainingPending.push(p);
            }
        }
        savePendingPayments(remainingPending);
        return changed;
    } catch (e) { console.warn('reconcilePendingPayments failed', e); }
}

// run reconciliation early after app load
try { window.addEventListener('load', () => { setTimeout(() => { try { reconcilePendingPayments(); } catch(e){} }, 500); }); } catch(e) {}

// Отрисовка корзины
function renderCart() {
    if (cart.length === 0) {
        cartItems.innerHTML = `
            <div class="empty-cart">
                <i class="fas fa-shopping-cart"></i>
                <h3>Корзина пуста</h3>
                <p>Добавьте товары из каталога</p>
            </div>
        `;
        try {
            const el = document.getElementById('totalPrice');
            if (el) {
                const num = el.querySelector('.total-num');
                if (num) num.textContent = '0';
            }
        } catch(e){}
        return;
    }
    
    // Header with select-all control
    cartItems.innerHTML = `<div class="cart-controls-row"><label class="select-all"><input type="checkbox" id="cartSelectAll" ${cart.every(i=>i.selected) ? 'checked' : ''}/> Выбрать всё</label></div>`;

    // Render items and compute selected total
    let total = 0;
    cart.forEach(item => {
        const itemQty = item.quantity || 0;
        const selected = !!item.selected;
        if (selected) total += (item.price || 0) * itemQty;

        const sizeHtml = item.size ? `<div class="cart-item-size">Размер: ${escapeHtml(String(item.size))}</div>` : '';
        const colorHtml = item.color ? `<div class="cart-item-color">Цвет: ${escapeHtml(typeof item.color === 'string' ? item.color : (item.color.name || ''))}</div>` : '';

        const cartItem = document.createElement('div');
        cartItem.className = 'cart-item-card';
        cartItem.innerHTML = `
            <div class="cart-select-col"><input type="checkbox" class="cart-select" data-key="${item.cartKey || ''}" ${selected ? 'checked' : ''}></div>
            <div class="cart-thumb-wrap">
                <img src="${item.image}" alt="${escapeHtml(item.title)}" class="cart-thumb">
            </div>
            <div class="cart-body">
                <div class="cart-row">
                    <div class="cart-title">${escapeHtml(item.title)}</div>
                    <div class="cart-price">${formatPrice(item.price)}</div>
                </div>
                ${sizeHtml}
                ${colorHtml}
                <div class="cart-row controls-row">
                    <div class="qty-box">
                        <button type="button" class="qty-btn dec" data-key="${item.cartKey || ''}">−</button>
                        <div class="qty-num">${itemQty}</div>
                        <button type="button" class="qty-btn inc" data-key="${item.cartKey || ''}">+</button>
                    </div>
                    <div class="cart-actions">
                        <button type="button" class="remove-btn danger" data-key="${item.cartKey || ''}">Удалить</button>
                    </div>
                </div>
            </div>
        `;

        cartItems.appendChild(cartItem);
    });
    
    try {
        const el = document.getElementById('totalPrice');
        if (el) {
            const num = el.querySelector('.total-num');
            if (num) num.textContent = String(Math.round(total).toLocaleString());
        }
    } catch(e){}
    // enable/disable checkout button depending on whether any items are selected
    try {
        const anySelected = Array.isArray(cart) && cart.some(i => i.selected);
        if (checkoutBtn) checkoutBtn.disabled = !anySelected;
    } catch (e) {}
    
    // Обработчики событий
    document.querySelectorAll('.qty-btn.inc').forEach(btn => {
        btn.addEventListener('click', (e) => {
            try { e.stopPropagation(); e.preventDefault(); } catch (_) {}
            const key = e.currentTarget.dataset.key;
            updateQuantity(key, 1);
            renderCart();
        });
    });
    document.querySelectorAll('.qty-btn.dec').forEach(btn => {
        btn.addEventListener('click', (e) => {
            try { e.stopPropagation(); e.preventDefault(); } catch (_) {}
            const key = e.currentTarget.dataset.key;
            updateQuantity(key, -1);
            renderCart();
        });
    });

    document.querySelectorAll('.remove-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            try { e.stopPropagation(); e.preventDefault(); } catch (_) {}
            const key = e.currentTarget.dataset.key;
            removeFromCart(key);
            renderCart();
        });
    });

    // Selection handlers
    try {
        const selectAll = document.getElementById('cartSelectAll');
        if (selectAll) {
            selectAll.addEventListener('change', (e) => {
                const checked = !!e.currentTarget.checked;
                cart.forEach(i => i.selected = checked);
                saveCart();
                renderCart();
            });
        }
        document.querySelectorAll('.cart-select').forEach(cb => cb.addEventListener('change', (e) => {
            try { e.stopPropagation(); } catch(_) {}
            const key = e.currentTarget.dataset.key;
            const it = cart.find(x => String(x.cartKey || '') === String(key));
            if (it) it.selected = !!e.currentTarget.checked;
            saveCart();
            renderCart();
        }));
    } catch(e) {}

    // ensure snow overlay exists inside cart modal content
    try {
        const cartContent = document.querySelector('#cartModal .modal-content');
        if (cartContent && !cartContent.querySelector('.cart-snow')) {
            const snowWrap = document.createElement('div');
            snowWrap.className = 'cart-snow';
            // create small number of flakes for modal
            for (let i=0;i<20;i++){
                const fl = document.createElement('div'); fl.className='snowflake'; fl.textContent='❄';
                fl.style.left = Math.random()*100+'%';
                const size = 4 + Math.random()*6; fl.style.fontSize = size+'px';
                const delay = Math.random()*6; const dur = 4 + Math.random()*3;
                fl.style.animation = `fall ${dur}s linear ${delay}s infinite`;
                snowWrap.appendChild(fl);
            }
            cartContent.appendChild(snowWrap);
        }
    } catch(e) {}
}

// Отрисовка избранного
function renderFavorites() {
    if (favorites.length === 0) {
        favoritesItems.innerHTML = `
            <div class="empty-cart">
                <i class="fas fa-heart"></i>
                <h3>Избранное пусто</h3>
                <p>Добавьте товары, чтобы не потерять их</p>
            </div>
        `;
        return;
    }

    favoritesItems.innerHTML = '';
    favorites.forEach(productId => {
        const product = productsData.find(p => p.id === productId);
        if (!product) return;

        const favoriteItem = document.createElement('div');
        favoriteItem.className = 'cart-item';
        const inCart = cart.some(ci => String(ci.id) === String(product.id));
        favoriteItem.innerHTML = `
            <img src="${product.image}" alt="${product.title}" class="cart-item-image">
            <div class="cart-item-info">
                <div class="cart-item-title">${product.title}</div>
                <div class="cart-item-price">${formatPrice(product.price)}</div>
                <div class="cart-item-controls">
                    <button class="btn-primary add-to-cart-from-fav ${inCart ? 'in-cart' : ''}" data-id="${product.id}" data-in-cart="${inCart?1:0}">${inCart ? 'Перейти в корзину' : 'В корзину'}</button>
                    <button class="remove-btn" data-id="${product.id}">Удалить</button>
                </div>
            </div>
        `;

        favoritesItems.appendChild(favoriteItem);
    });

    document.querySelectorAll('.add-to-cart-from-fav').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e && e.stopPropagation && e.stopPropagation();
            e && e.preventDefault && e.preventDefault();
            const id = e.target.dataset.id;
            const wasInCart = (e.target.dataset.inCart === '1') || cart.some(ci => String(ci.id) === String(id));
            if (wasInCart) {
                try { closeModalSafely(favoritesModal); } catch (err) {}
                try { openModalSafely(cartModal, renderCart); } catch (err) { openModalSafely(cartModal); }
            } else {
                addToCart(id);
                // re-render favorites so button updates to "Перейти в корзину"
                renderFavorites();
            }
        });
    });

    // scope event listeners to favorites list to avoid accidental modal-close bubbling
    favoritesItems.querySelectorAll('.remove-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e && e.stopPropagation && e.stopPropagation();
            e && e.preventDefault && e.preventDefault();
            const id = parseInt(e.target.dataset.id);
            toggleFavorite(id);
            renderFavorites();
        });
    });
}

// Отрисовка сравнения
// compare feature removed
function renderCompare() { /* no-op */ }

// Сохранение данных
function saveCart() {
    try {
        localStorage.setItem('cart', JSON.stringify(cart));
    } catch (e) {
        console.error('Failed to save cart:', e);
    }
}

function saveFavorites() {
    localStorage.setItem('favorites', JSON.stringify(favorites));
}

function saveCompare() { /* no-op */ }

// Обновить счетчики
function updateCounts() {
    cartCount.textContent = cart.reduce((sum, item) => sum + item.quantity, 0);
    favoritesCount.textContent = favorites.length;
    if (compareCount) compareCount.textContent = compare.length;
}

// Remove references to products that no longer exist (admin deleted)
function cleanupOrphanedReferences() {
    try {
        const existingIds = new Set((productsData || []).map(p => String(p.id)));
        // Cart: remove items whose id not in products
        const beforeCartLen = cart.length;
        cart = cart.filter(item => existingIds.has(String(item.id)));
        if (cart.length !== beforeCartLen) {
            saveCart();
            showNotification('В корзине удалены отсутствующие товары', 'info');
        }
        // Favorites
        const beforeFav = favorites.length;
        favorites = favorites.filter(id => existingIds.has(String(id)));
        if (favorites.length !== beforeFav) { saveFavorites(); }
        // Compare
        const beforeComp = compare.length;
        compare = compare.filter(id => existingIds.has(String(id)));
        if (compare.length !== beforeComp) { saveCompare(); }
        // Update UI
        updateCounts();
        try { renderCart(); renderFavorites(); renderCompare(); } catch (e) {}
    } catch (e) { console.warn('cleanupOrphanedReferences failed', e); }
}

// Фильтрация по категории
function filterByCategory(category, btnEl) {
    currentCategory = category;
    applyFilters();

    navBtns.forEach(btn => btn.classList.remove('active'));
    try {
        if (btnEl) btnEl.classList.add('active');
        else {
            const found = Array.from(navBtns).find(b => b.dataset.category === category);
            if (found) found.classList.add('active');
        }
    } catch (e) { /* ignore */ }

    const categoryNames = {
        all: 'Все товары',
        men: 'Мужское',
        women: 'Женское',
        kids: 'Детское',
        accessories: 'Аксессуары',
        shoes: 'Обувь',
        electronics: 'Электроника',
        clothing: 'Одежда',
        home: 'Дом и сад',
        beauty: 'Красота',
        sports: 'Спорт',
        books: 'Книги'
    };

    categoryTitle.textContent = categoryNames[category];
    currentCategorySpan.textContent = categoryNames[category];
}

// Применить фильтры
function applyFilters() {
    filteredProducts = [...productsData];
    
    // Фильтр по категории
    if (currentCategory !== 'all') {
        filteredProducts = filteredProducts.filter(p => p.category === currentCategory);
    }
    
    // Фильтр по цене (отключён)
    // Цена фильтры удалены по запросу — все товары показываются без ценового ограничения
    
    // Поиск
    const searchQuery = searchInput.value.toLowerCase().trim();
    if (searchQuery) {
        filteredProducts = filteredProducts.filter(p => 
            p.title.toLowerCase().includes(searchQuery) ||
            p.brand.toLowerCase().includes(searchQuery) ||
            p.description.toLowerCase().includes(searchQuery)
        );
    }

    // Фильтр по брендам (отключён)
    // Бренд-фильтр удалён по запросу

    // Фильтр по рейтингу
    const selectedRatings = Array.from(ratingFilters)
        .filter(cb => cb.checked)
        .map(cb => parseFloat(cb.value));
    if (selectedRatings.length > 0) {
        const minRating = Math.min(...selectedRatings);
        filteredProducts = filteredProducts.filter(p => p.rating >= minRating);
    }

    // Фильтр со скидкой
    if (onSaleFilter && onSaleFilter.checked) {
        filteredProducts = filteredProducts.filter(p => p.oldPrice > p.price);
    }

    // Фильтр бесплатной доставки
    if (freeShippingFilter && freeShippingFilter.checked) {
        filteredProducts = filteredProducts.filter(p => p.freeShipping);
    }

    // chips (quick filter buttons)
    if (typeof activeChips !== 'undefined' && activeChips.size > 0) {
        if (activeChips.has('new')) filteredProducts = filteredProducts.filter(p => p.isNew);
        if (activeChips.has('sale')) filteredProducts = filteredProducts.filter(p => p.oldPrice > p.price);
        if (activeChips.has('free')) filteredProducts = filteredProducts.filter(p => p.freeShipping);
    }

    // sizes filter: keep products that have ANY of selected sizes
    try {
        const selectedSizes = Array.from(document.querySelectorAll('.size-filter')).filter(cb=>cb.checked).map(cb=>String(cb.value).trim()).filter(Boolean);
        if (selectedSizes.length > 0) {
            const matchesSize = (product) => {
                let sizes = [];
                if (Array.isArray(product.sizes) && product.sizes.length) sizes = product.sizes.map(s=>String(s).trim());
                else if (product.size) {
                    if (Array.isArray(product.size)) sizes = product.size.map(s=>String(s).trim());
                    else sizes = String(product.size).split(',').map(s=>s.trim()).filter(Boolean);
                }
                if ((!sizes || sizes.length===0) && product.variants && Array.isArray(product.variants)) {
                    product.variants.forEach(v => { if (v.size) sizes.push(String(v.size).trim()); });
                }
                if (!sizes || sizes.length === 0) return false;
                return selectedSizes.some(ss => sizes.some(sz => sz.toLowerCase() === ss.toLowerCase()));
            };
            filteredProducts = filteredProducts.filter(p => matchesSize(p));
        }
    } catch (e) { console.warn('size filter failed', e); }

    // colors filter: match ANY selected color
    try {
        const selectedColors = Array.from(document.querySelectorAll('.color-filter')).filter(cb=>cb.checked).map(cb=>String(cb.value).trim()).filter(Boolean);
        if (selectedColors.length > 0) {
            filteredProducts = filteredProducts.filter(p => {
                let colors = [];
                if (Array.isArray(p.colors) && p.colors.length) colors = p.colors.map(c=>String(c).trim());
                else if (p.color) {
                    if (Array.isArray(p.color)) colors = p.color.map(c=>String(c).trim());
                    else colors = String(p.color).split(',').map(s=>s.trim()).filter(Boolean);
                }
                if ((!colors || colors.length===0) && p.variants && Array.isArray(p.variants)) {
                    p.variants.forEach(v => { if (v.color) colors.push(String(v.color).trim()); });
                }
                if (!colors || colors.length === 0) return false;
                return selectedColors.some(sc => colors.some(c => c.toLowerCase() === sc.toLowerCase()));
            });
        }
    } catch (e) { console.warn('color filter failed', e); }
    
    // Сортировка
    const sortValue = sortSelect.value;
    switch (sortValue) {
        case 'price-asc':
            filteredProducts.sort((a, b) => a.price - b.price);
            break;
        case 'price-desc':
            filteredProducts.sort((a, b) => b.price - a.price);
            break;
        case 'rating':
            filteredProducts.sort((a, b) => b.rating - a.rating);
            break;
        case 'new':
            filteredProducts.sort((a, b) => (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0));
            break;
        case 'discount':
            filteredProducts.sort((a, b) => {
                const discountA = ((a.oldPrice - a.price) / a.oldPrice) * 100;
                const discountB = ((b.oldPrice - b.price) / b.oldPrice) * 100;
                return discountB - discountA;
            });
            break;
        default:
            filteredProducts.sort((a, b) => b.reviews - a.reviews);
    }
    
    renderProducts();
}

// Сброс фильтров
function resetFilters() {
    // clear rating, sale and shipping filters
    ratingFilters.forEach(cb => cb.checked = false);
    if (onSaleFilter) onSaleFilter.checked = false;
    if (freeShippingFilter) freeShippingFilter.checked = false;
    // also clear size and color filters (and quick chips and search)
    try { document.querySelectorAll('.size-filter').forEach(cb => cb.checked = false); } catch(e) {}
    try { document.querySelectorAll('.color-filter').forEach(cb => cb.checked = false); } catch(e) {}
    try { activeChips = new Set(); document.querySelectorAll('#quickFilterChips .chip').forEach(c => c.classList.remove('active')); } catch(e) {}
    try { if (searchInput) searchInput.value = ''; } catch(e) {}
    sortSelect.value = 'popular';
    applyFilters();
    showNotification('Фильтры сброшены', 'info');
}

// Обработчики событий
function attachEventListeners() {
    // Навигация по категориям (wire only once via wireNavButtons)
    wireNavButtons();

    // Быстрые категории (плитки) — делегируем к существующим .nav-btn если они есть,
    // но визуально нав-панель скрыта, поэтому плитки выступают основным элементом.
    document.querySelectorAll('.quick-cat').forEach(cat => {
        cat.addEventListener('click', () => {
            const category = cat.dataset.category;
            // Try to find corresponding nav button and trigger its handler for consistent behavior
            const navBtn = document.querySelector(`.nav-btn[data-category="${category}"]`);
            if (navBtn) {
                navBtn.click();
            } else {
                // Fallback: apply filters directly
                currentCategory = category;
                applyFilters();
                // Update header/category UI
                navBtns.forEach(btn => btn.classList.remove('active'));
                const found = Array.from(navBtns).find(btn => btn.dataset.category === category);
                if (found) found.classList.add('active');
                const categoryNames = {
                    electronics: 'Электроника',
                    clothing: 'Одежда',
                    home: 'Дом и сад',
                    beauty: 'Красота',
                    sports: 'Спорт',
                    books: 'Книги',
                    men: 'Мужское',
                    women: 'Женское',
                    kids: 'Детское',
                    accessories: 'Аксессуары',
                    shoes: 'Обувь'
                };
                categoryTitle.textContent = categoryNames[category] || category;
                currentCategorySpan.textContent = categoryNames[category] || category;
                window.scrollTo({ top: document.querySelector('.filters-section').offsetTop - 100, behavior: 'smooth' });
            }
        });
    });
    
    // Поиск
    searchBtn.addEventListener('click', applyFilters);
    searchInput.addEventListener('keyup', (e) => {
        if (e.key === 'Enter') applyFilters();
    });
    searchInput.addEventListener('input', applyFilters);
    
    // Сортировка
    sortSelect.addEventListener('change', applyFilters);
    
    // Фильтры рейтинга
    // Render rating checkboxes with star visuals and wire change
    ratingFilters.forEach(filter => {
        try {
            const v = parseFloat(filter.value) || 0;
            const lbl = document.querySelector(`label[for="${filter.id}"]`);
            if (lbl) {
                lbl.innerHTML = renderStarsHTML(v) + ' <span class="rating-label">' + (v.toFixed ? v.toFixed(0) : String(v)) + '</span>';
            }
        } catch (e) {}
        filter.addEventListener('change', applyFilters);
    });
    if (onSaleFilter) onSaleFilter.addEventListener('change', applyFilters);
    if (freeShippingFilter) freeShippingFilter.addEventListener('change', applyFilters);

    // Сброс фильтров
    if (resetFiltersBtn) resetFiltersBtn.addEventListener('click', resetFilters);
    // Size & color filters should trigger applyFilters on change
    try {
        document.querySelectorAll('.size-filter').forEach(cb => cb.addEventListener('change', applyFilters));
        document.querySelectorAll('.color-filter').forEach(cb => cb.addEventListener('change', applyFilters));
    } catch (e) { /* ignore */ }
    
    // Модальные окна
    // Кнопка корзины: возвращаем прежний вид (модальное окно)
    cartBtn && cartBtn.addEventListener('click', (e) => { e.stopPropagation(); try{ e.stopImmediatePropagation(); }catch{}; ensureModalStructure(cartModal); toggleModal(cartModal, renderCart, cartBtn); try{ window._lastOpenedModalAt = Date.now(); }catch{} });
    favoritesBtn && favoritesBtn.addEventListener('click', (e) => { e.stopPropagation(); try{ e.stopImmediatePropagation(); }catch{}; ensureModalStructure(favoritesModal); toggleModal(favoritesModal, renderFavorites, favoritesBtn); try{ window._lastOpenedModalAt = Date.now(); }catch{} });
    // compare button removed
    // Profile button is handled earlier with a richer handler (loads profile data).
    // Removed duplicate lightweight opener to avoid conflicting behavior.
    
    // Use a safe close helper to avoid immediate accidental closes (e.g. doubled forwarded clicks)
    function closeModalSafely(modalEl) {
        if (!modalEl) return;
        try {
            const openedAt = parseInt(modalEl.dataset._openedAt || '0');
            if (openedAt && Date.now() - openedAt < 250) {
                // ignore rapid close attempts right after opening
                return;
            }
        } catch (e) { /* ignore parsing issues */ }
        // NOTE: do not auto-save here — profile changes should only persist when user clicks "Сохранить"
        modalEl.classList.remove('active');
        clearActiveHeaderButtons();
        try { modalEl.dataset._openedAt = ''; } catch (e) {}
        // After closing, if no other modal is active, unlock body scroll and restore header
        setTimeout(() => {
            try {
                const any = document.querySelector('.modal.active');
                if (!any) {
                    unlockBodyScroll();
                    setHeaderPanelsHidden(false);
                    // Show snow again when all modals are closed
                    const snowEl = document.getElementById('shop-snow');
                    if (snowEl) snowEl.style.display = '';
                }
            } catch (e) { /* ignore */ }
        }, 260);
    }

    // Safe open helper: closes others, locks scroll, sets open timestamp, hides header/nav
    function openModalSafely(modalEl, renderFn) {
        if (!modalEl) return;
        try {
            // Close other modals to avoid stacking
            closeAllModalsExcept(modalEl);
            // If the user style picker (separate non-modal) is open, close it so it doesn't overlap
            try { closeUserStyleModalIfAny(); } catch (e) {}
            // Lock page scroll and compensate for scrollbar to avoid layout jump
            lockBodyScroll();
            // Hide snow when modal opens
            const snowEl = document.getElementById('shop-snow');
            if (snowEl) snowEl.style.display = 'none';
            // Open
            modalEl.classList.add('active');
            modalEl.dataset._openedAt = String(Date.now());
            // Optional render function
            if (typeof renderFn === 'function') {
                try { renderFn(); } catch (e) { /* ignore render errors */ }
            }
            // Position modal below header and hide top nav for clarity
            setHeaderPanelsHidden(true);
        } catch (e) { /* ignore */ }
    }
    // expose globally to ensure availability across scopes
    try { window.openModalSafely = openModalSafely; } catch (e) {}

    closeCartBtn && closeCartBtn.addEventListener('click', () => closeModalSafely(cartModal));
    closeFavoritesBtn && closeFavoritesBtn.addEventListener('click', () => closeModalSafely(favoritesModal));
    closeProductBtn && closeProductBtn.addEventListener('click', () => closeModalSafely(productModal));
    closeCheckoutBtn && closeCheckoutBtn.addEventListener('click', () => closeModalSafely(checkoutModal));
    const cancelCheckoutBtnEl = document.getElementById('cancelCheckoutBtn');
    if (cancelCheckoutBtnEl) cancelCheckoutBtnEl.addEventListener('click', () => {
        try {
            const form = document.getElementById('checkoutForm');
            const submit = form ? form.querySelector('button[type="submit"]') : null;
            if (submit) submit.disabled = false;
            // ensure modal closes
            closeModalSafely(checkoutModal);
        } catch(e){}
    });
    
    [cartModal, favoritesModal, productModal, profileModal, checkoutModal].forEach(modal => {
        if (!modal) return;
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                closeModalSafely(modal);
            }
        });
    });

    // ensure each modal has a close button and consistent body wrapper
    [cartModal, favoritesModal, productModal, profileModal, checkoutModal].forEach(m => ensureModalStructure(m));

    // Slider-cart: create right-side slide-in cart and wire open/close
    function initSliderCart() {
        if (document.getElementById('sliderCart')) return;
        try {
            const slider = document.createElement('aside');
            slider.id = 'sliderCart';
            slider.className = 'slider-cart';
            slider.innerHTML = `
                <div class="slider-cart-inner">
                    <div class="slider-cart-header"><h3>Корзина</h3><button class="slider-cart-close" aria-label="Закрыть">✕</button></div>
                    <div class="slider-cart-body"><div id="sliderCartItems"></div></div>
                    <div class="slider-cart-footer"><div class="slider-total">Итого: <strong id="sliderTotalPrice">0 ₽</strong></div><div class="slider-actions"><button id="sliderCheckout" class="btn-primary">Оформить</button></div></div>
                </div>`;
            document.body.appendChild(slider);

            // close button
            slider.querySelector('.slider-cart-close').addEventListener('click', () => toggleSliderCart(false));
            // checkout button
            slider.querySelector('#sliderCheckout').addEventListener('click', () => { toggleSliderCart(false); openCheckout(); });

            // wire cart button to open slider
            if (cartBtn) {
                cartBtn.removeEventListener('click', () => { ensureModalStructure(cartModal); toggleModal(cartModal, renderCart, cartBtn); });
                cartBtn.addEventListener('click', (e) => { e.stopPropagation(); try{ e.stopImmediatePropagation(); }catch{}; renderSliderCart(); toggleSliderCart(true); try{ window._lastOpenedModalAt = Date.now(); }catch{} });
            }
        } catch (e) { console.warn('initSliderCart failed', e); }
    }

    function toggleSliderCart(open) {
        const slider = document.getElementById('sliderCart');
        if (!slider) return;
        if (open) {
            slider.classList.add('open');
            lockBodyScroll();
        } else {
            slider.classList.remove('open');
            unlockBodyScroll();
        }
    }

    function renderSliderCart() {
        const container = document.getElementById('sliderCartItems');
        const totalEl = document.getElementById('sliderTotalPrice');
        if (!container) return;
        if (!Array.isArray(cart) || cart.length === 0) {
            container.innerHTML = `<div class="empty-cart"><h3>Корзина пуста</h3><p>Добавьте товары из каталога</p></div>`;
            if (totalEl) totalEl.textContent = '0 ₽';
            return;
        }
        container.innerHTML = '';
        let total = 0;
        cart.forEach(item => {
                const itemQty = item.quantity || 0;
                total += (item.price || 0) * itemQty;
                const row = document.createElement('div'); row.className = 'cart-item-row';
                row.innerHTML = `
                    <img src="${item.image}" class="cart-item-image" />
                    <div class="cart-item-info"><div class="cart-item-title">${item.title}</div><div class="cart-item-meta">${formatPrice(item.price)}</div>
                        <div class="cart-item-sizes-small">${item.size ? escapeHtml(String(item.size)) + ' x' + itemQty : ''}</div>
                        <div class="cart-item-controls"><div class="qty-control"><button class="dec" data-key="${item.cartKey||''}">-</button><span class="qty">${itemQty}</span><button class="inc" data-key="${item.cartKey||''}">+</button></div><button class="remove" data-key="${item.cartKey||''}">Удалить</button></div>
                    </div>`;
            container.appendChild(row);
        });
        if (totalEl) totalEl.textContent = formatPrice(total);
        // wire handlers
        container.querySelectorAll('.dec').forEach(b => b.addEventListener('click', (e) => { const key = e.currentTarget.dataset.key; updateQuantity(key, -1); renderSliderCart(); }));
        container.querySelectorAll('.inc').forEach(b => b.addEventListener('click', (e) => { const key = e.currentTarget.dataset.key; updateQuantity(key, 1); renderSliderCart(); }));
        container.querySelectorAll('.remove').forEach(b => b.addEventListener('click', (e) => { const key = e.currentTarget.dataset.key; removeFromCart(key); renderSliderCart(); }));
        // slider selection handlers
        try {
            container.querySelectorAll('.cart-select-slider').forEach(cb => cb.addEventListener('change', (e) => {
                const key = e.currentTarget.dataset.key;
                const it = cart.find(x => String(x.cartKey||'') === String(key));
                if (it) it.selected = !!e.currentTarget.checked;
                saveCart();
                renderSliderCart();
                renderCart();
            }));
        } catch(e) {}
    }

    // Lightweight toast for add-to-cart visual confirmation
    function showToast(message, type='info', timeout=2200) {
        try {
            let wrap = document.getElementById('shopToastWrap');
            if (!wrap) { wrap = document.createElement('div'); wrap.id = 'shopToastWrap'; wrap.className = 'shop-toast-wrap'; document.body.appendChild(wrap); }
            const t = document.createElement('div'); t.className = 'shop-toast ' + (type||''); t.textContent = message;
            wrap.appendChild(t);
            requestAnimationFrame(()=> t.classList.add('show'));
            setTimeout(()=> { t.classList.remove('show'); setTimeout(()=> t.remove(), 400); }, timeout);
        } catch (e) { console.warn('toast failed', e); }
    }

    // enhance existing addToCart to show toast and render slider
    const origAddToCart = addToCart;
    addToCart = function(productId, opts) {
        origAddToCart(productId, opts);
        try { showToast('Товар добавлен в корзину', 'success'); renderSliderCart(); } catch (e) {}
        try { if (typeof renderDetailCartControls === 'function') renderDetailCartControls(productId); } catch (e) { /* ignore */ }
    };
    // Checkout form submit handling (prevent native submit redirect)
    const checkoutForm = document.getElementById('checkoutForm');
    if (checkoutForm) {
        // Ensure there is a submit button and it triggers form submission
        try {
            const submitBtn = checkoutForm.querySelector('button[type="submit"]') || checkoutForm.querySelector('input[type="submit"]');
            if (submitBtn) {
                submitBtn.addEventListener('click', (ev) => {
                    // If native submit isn't firing, enforce requestSubmit
                    setTimeout(() => {
                        try { checkoutForm.requestSubmit ? checkoutForm.requestSubmit() : checkoutForm.submit(); } catch (_) {}
                    }, 0);
                });
            }
        } catch (_) {}
        checkoutForm.addEventListener('submit', async (e) => {
            console.log('DEBUG: checkoutForm submit handler fired');
            e.preventDefault();
            // disable submit to prevent double-submit; do NOT change button text or add loader
            const submitBtn = checkoutForm.querySelector('button[type="submit"]');
            const cancelBtn = document.getElementById('cancelCheckoutBtn');
            if (submitBtn) { submitBtn.disabled = true; }
            // keep cancel enabled so user can close modal while request is in progress
            if (cancelBtn) cancelBtn.disabled = false;
            // Prefer shop-script's handler if available
            if (typeof handleCheckout === 'function') {
                try { handleCheckout(e); } catch (err) { console.warn('handleCheckout error', err); }
                // restore button state just in case
                if (submitBtn) { submitBtn.disabled = false; }
                if (cancelBtn) cancelBtn.disabled = false;
                return;
            }

            // Fallback: try to create payment via server and redirect to YooKassa
                        try {
                            console.log('DEBUG: fallback checkout processing');
                        const name = document.getElementById('customerName')?.value || '';
                        const surname = document.getElementById('customerSurname')?.value || '';
                        const rawPhone = document.getElementById('customerPhone')?.value || '';
                        // email removed from checkout per request
                        const city = document.getElementById('customerCity')?.value || '';
                        const address = document.getElementById('customerAddress')?.value || '';
                        // postcode removed per request
                        const comment = document.getElementById('orderComment')?.value || '';

                        if (!name || !city || !address) {
                            showNotification('Пожалуйста, заполните обязательные поля', 'warning');
                            // restore buttons
                            if (submitBtn) { submitBtn.disabled = false; }
                            if (cancelBtn) cancelBtn.disabled = false;
                            return;
                        }

                        // Normalize phone: accept 10 or 11 digits and convert to +7XXXXXXXXXX
                        const phoneDigits = String(rawPhone || '').replace(/\D/g, '');
                        let normalizedPhone = null;
                        if (phoneDigits.length === 11) {
                            let pd = phoneDigits;
                            if (pd.startsWith('8')) pd = '7' + pd.slice(1);
                            normalizedPhone = '+' + pd;
                        } else if (phoneDigits.length === 10) {
                            normalizedPhone = '+7' + phoneDigits;
                        } else {
                            showNotification('Пожалуйста, укажите корректный телефон (10–11 цифр)', 'warning');
                            if (submitBtn) { submitBtn.disabled = false; }
                            if (cancelBtn) cancelBtn.disabled = false;
                            return;
                        }

                        // Use only selected items for payment
                        const selectedItems = (cart || []).filter(i => i.selected);
                        const subtotal = selectedItems.reduce((sum, item) => sum + (Number(item.price || 0) * (item.quantity || item.qty || 1)), 0);
                        const items = selectedItems.map(i => ({ id: i.id, title: i.title, price: i.price, quantity: i.quantity || i.qty || 1 }));

                        if (!items || items.length === 0) {
                            showNotification('Пожалуйста, выберите товары для оплаты', 'warning');
                            // restore buttons
                            if (submitBtn) { submitBtn.disabled = false; }
                            if (cancelBtn) cancelBtn.disabled = false;
                            return;
                        }
                        const orderId = 'ord-' + Date.now();

                        // Prepare payload for server-side payment creation (server should NOT contain secret in repo)
                        const customerObj = { name: (name + ' ' + surname).trim(), city, address, comment };
                        if (normalizedPhone) customerObj.phone = normalizedPhone;

                        const payload = {
                            amount: subtotal,
                            description: `Оплата заказа ${orderId}`,
                            orderId,
                            items,
                            // postcode/zip removed — do not reference undefined variable
                            customer: customerObj
                        };

                        // Log payload for debugging and try calling backend to create YooKassa payment
                        console.log('DEBUG: checkout payload', { amount: subtotal, items, customer: customerObj });
                        try {
                            const resp = await fetch('/create-payment', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(payload)
                            });

                            if (!resp.ok) {
                                const errData = await resp.json().catch(() => ({}));
                                console.error('create-payment server error', resp.status, errData);
                                // show more details to help debug invalid payload
                                const msg = (errData && (errData.error || errData.message)) ? (errData.error || errData.message) : 'create-payment failed';
                                showNotification('Ошибка создания платежа: ' + msg, 'error');
                                throw new Error('create-payment failed: ' + JSON.stringify(errData));
                            }

                            const data = await resp.json();
                            const redirectUrl = data.url || data.confirmation_url || (data.confirmation && data.confirmation.confirmation_url);

                            if (!redirectUrl) {
                                // If no redirect URL - do NOT save a pending order locally.
                                // Orders are only persisted when payment is confirmed via webhook.
                                showNotification('Платеж не был создан. Заказ не сохранён (не подтверждён).', 'warning');
                                if (submitBtn) submitBtn.disabled = false;
                                if (cancelBtn) cancelBtn.disabled = false;
                                return;
                            }

                            // Instead of removing items immediately (which causes loss if user aborts),
                            // record a pending payment locally and reconcile when webhook confirms payment.
                            try {
                                const pending = JSON.parse(localStorage.getItem('pendingPayments') || '[]');
                                const selectedItems = [];
                                (cart || []).filter(i => i.selected).forEach(i => {
                                    if (Array.isArray(i.sizes) && i.sizes.length) {
                                        i.sizes.forEach(s => selectedItems.push({ id: i.id, quantity: s.quantity || 1, size: s.size, color: i.color || null }));
                                    } else {
                                            selectedItems.push({ id: i.id, quantity: i.quantity || i.qty || 1, size: i.size || null, color: i.color || null });
                                        }
                                });
                                pending.push({ orderId: orderId, paymentId: data.id || null, items: selectedItems, createdAt: Date.now() });
                                localStorage.setItem('pendingPayments', JSON.stringify(pending));
                            } catch (e) { console.warn('failed to store pending payment', e); }

                            // Persist customer/profile data: add address if new and save profile
                            try {
                                const prof = await loadProfile();
                                prof.name = (payload.customer.name || prof.name || '').trim();
                                prof.phone = (payload.customer.phone || prof.phone || '').trim();
                                prof.addresses = prof.addresses || [];
                                const fullAddrText = ((payload.customer.city||'') + (payload.customer.address ? ', ' + payload.customer.address : '')).trim();
                                const exists = (prof.addresses||[]).some(a => String(a.text||'').trim() === String(fullAddrText).trim());
                                if (fullAddrText && !exists) {
                                    prof.addresses.unshift({ id: 'addr-' + Date.now(), text: fullAddrText, primary: prof.addresses.length === 0 });
                                }
                                try { await saveProfile(prof); } catch (e) { /* ignore */ }
                            } catch (e) { /* ignore */ }

                            // Redirect user to YooKassa confirmation page
                                window.location.href = redirectUrl;
                            return;
                        } catch (err) {
                            console.error('create-payment request failed', err);
                                showNotification('Ошибка при создании платежа: ' + (err.message || ''), 'error');
                                // restore buttons
                                const submitBtn2 = checkoutForm.querySelector('button[type="submit"]');
                                const cancelBtn2 = document.getElementById('cancelCheckoutBtn');
                                if (submitBtn2) { submitBtn2.disabled = false; }
                                if (cancelBtn2) cancelBtn2.disabled = false;
                            return;
                        }

                        } catch (err) {
                            console.error('DEBUG: checkout fallback error', err);
                        console.error('Checkout fallback error', err);
                        showNotification('Ошибка при оформлении заказа', 'error');
                    }
        });
    }
    // Global submit capture removed to avoid interfering with native flow
    

// Helpers: ensure modal has content wrapper and close button
function ensureModalStructure(modalEl) {
    if (!modalEl) return;
    // modal content container - try to find existing modal-content or wrap children
    let content = modalEl.querySelector('.modal-content');
    if (!content) {
        // if there's inner HTML, create a wrapper
        const wrapper = document.createElement('div');
        wrapper.className = 'modal-content';
        // move existing children
        while (modalEl.firstChild) wrapper.appendChild(modalEl.firstChild);
        modalEl.appendChild(wrapper);
        content = wrapper;
    }
    // ensure modal body exists
    if (!content.querySelector('.modal-body')) {
        const body = document.createElement('div'); body.className = 'modal-body';
        // move existing content into body
        while (content.firstChild) body.appendChild(content.firstChild);
        content.appendChild(body);
    }
    // attach/normalize existing close button(s) and ensure only one exists
    const closeCandidates = Array.from(content.querySelectorAll('.modal-close-btn, .close-btn, [data-modal-close]'));
    // if more than one, keep the first and remove others
    let existingClose = null;
    if (closeCandidates.length) {
        existingClose = closeCandidates[0];
        for (let i = 1; i < closeCandidates.length; i++) {
            try { closeCandidates[i].remove(); } catch (e) {}
        }
    }

    if (existingClose) {
        // ensure consistent class
        if (!existingClose.classList.contains('modal-close-btn')) existingClose.classList.add('modal-close-btn');
        // attach handler once
        if (!existingClose.dataset._closeAttached) {
            existingClose.addEventListener('click', (e) => {
                e.stopPropagation();
                const modal = e.target.closest('.modal');
                if (modal) closeModalSafely(modal);
            });
            existingClose.dataset._closeAttached = '1';
        }
    } else {
        // create a single close button if none found
        const btn = document.createElement('button');
        btn.className = 'modal-close-btn';
        btn.innerHTML = '&times;';
        btn.title = 'Закрыть';
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const modal = e.target.closest('.modal');
            if (modal) closeModalSafely(modal);
        });
        content.appendChild(btn);
        existingClose = btn;
    }

    // NOTE: do not close modal when clicking inside .modal-body; closing managed by clicking backdrop (modal) only
    // This avoids accidental closes when user clicks on padded/empty regions inside modal content.
}
// expose helper globally to avoid ReferenceError from event handlers
try { window.ensureModalStructure = ensureModalStructure; } catch(e) {}

function wireNavButtons() {
    if (!navBtns || !navBtns.length) return;
    // remove previous handlers to avoid duplicates
    navBtns.forEach(btn => {
        btn.replaceWith(btn.cloneNode(true));
    });
    // refresh list
    navBtns = Array.from(document.querySelectorAll('.nav-btn'));
    navBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            try { e.stopPropagation(); e.preventDefault(); } catch (err) {}
            filterByCategory(btn.dataset.category, btn);
        });
    });
}

// Body scroll lock helpers: prevent layout shift by compensating scrollbar width
let _prevBodyPaddingRight = '';
function lockBodyScroll() {
    try {
        const scrollBarWidth = window.innerWidth - document.documentElement.clientWidth;
        if (scrollBarWidth > 0) {
            const computed = parseFloat(getComputedStyle(document.body).paddingRight) || 0;
            _prevBodyPaddingRight = document.body.style.paddingRight || '';
            document.body.style.paddingRight = (computed + scrollBarWidth) + 'px';
        }
        document.body.style.overflow = 'hidden';
        document.documentElement.classList.add('modal-scroll-locked');
    } catch (e) { /* ignore */ }
}

function unlockBodyScroll() {
    try {
        document.body.style.overflow = '';
        if (typeof _prevBodyPaddingRight !== 'undefined') {
            document.body.style.paddingRight = _prevBodyPaddingRight || '';
            _prevBodyPaddingRight = '';
        }
        document.documentElement.classList.remove('modal-scroll-locked');
    } catch (e) { /* ignore */ }
}

// Globally available safe open helper for modals
function openModalSafely(modalEl, renderFn) {
    if (!modalEl) return;
    try {
        closeAllModalsExcept(modalEl);
        lockBodyScroll();
        modalEl.classList.add('active');
        try { modalEl.dataset._openedAt = String(Date.now()); } catch (e) {}
        if (typeof renderFn === 'function') {
            try { renderFn(); } catch (e) { /* ignore */ }
        }
        setHeaderPanelsHidden(true);
    } catch (e) { /* ignore */ }
}

// Close all modals except optional exceptEl
function closeAllModalsExcept(exceptEl) {
    [cartModal, favoritesModal, compareModal, productModal].forEach(m => {
        if (m && m !== exceptEl) m.classList.remove('active');
    });
    clearActiveHeaderButtons();
}

function setActiveHeaderButton(btnEl) {
    if (!btnEl) return;
    // remove active from others
    document.querySelectorAll('.header-btn').forEach(b => b.classList.remove('active'));
    btnEl.classList.add('active');
}

function clearActiveHeaderButtons() {
    document.querySelectorAll('.header-btn').forEach(b => b.classList.remove('active'));
}

// When opening certain header panels, hide the site nav strip and nudge modals downward for clarity
function setHeaderPanelsHidden(hidden) {
    try {
        if (hidden) {
            // compute offset to place modal below header
            const header = document.querySelector('.header');
            let offset = 80;
            if (header) {
                const r = header.getBoundingClientRect();
                offset = Math.max(56, Math.round(r.bottom + 12));
            }
            document.documentElement.style.setProperty('--modal-offset', offset + 'px');
            document.body.classList.add('hide-top-nav');
        } else {
            document.body.classList.remove('hide-top-nav');
            document.documentElement.style.removeProperty('--modal-offset');
        }
    } catch (e) {}
}

// toggle modal: if open -> close, otherwise close others and open this one
function toggleModal(modalEl, renderFn, btnEl) {
    if (!modalEl) return;
    if (modalEl.classList.contains('active')) {
        closeModalSafely(modalEl);
        if (btnEl) btnEl.classList.remove('active');
        // restore header/nav after a short delay so close animation can play
        setTimeout(() => setHeaderPanelsHidden(false), 260);
        return;
    }
    // close others
    closeAllModalsExcept(modalEl);
    // If user style picker is open, close it to avoid UI overlap
    try { closeUserStyleModalIfAny(); } catch (e) {}
    // open and render
    // lock page scroll and compensate scrollbar to avoid layout jump
    lockBodyScroll();
    modalEl.classList.add('active');
    try { modalEl.dataset._openedAt = String(Date.now()); } catch (e) {}
    renderFn && typeof renderFn === 'function' && renderFn();
    // highlight header button
    if (btnEl) setActiveHeaderButton(btnEl);
    // ensure header/nav is hidden and modal positioned below it
    setHeaderPanelsHidden(true);
}

// Close the separate style picker modal (created by theme-sync.js) if present
function closeUserStyleModalIfAny() {
    try {
        const n = document.getElementById('userStyleModal');
        if (n) n.remove();
    } catch (e) { /* ignore */ }
}

// Clicking the main shop area (empty space) should close any open modal panels
try {
    const mainArea = document.querySelector('.main-content');
    if (mainArea) {
        mainArea.addEventListener('click', (e) => {
            // If no modal is active, nothing to do
            if (!document.querySelector('.modal.active')) return;
            // If user clicked inside a modal content, do not close
            if (e.target.closest('.modal-content')) return;
            // If click was on a product card (user wants to open details), do not close
            if (e.target.closest('.product-card')) return;
            // Otherwise close all modals and restore header
            closeAllModalsExcept(null);
            try { unlockBodyScroll(); } catch (err) {}
            setHeaderPanelsHidden(false);
        });
    }
} catch (e) { /* ignore attaching handler */ }

// Hook header buttons to hide nav when opening panels — also used for profile if later implemented
['favoritesBtn','compareBtn','cartBtn','profileBtn'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', (e) => {
        // small delay to let toggleModal run and mark modal active
        setTimeout(() => {
            const anyPanelOpen = !!document.querySelector('.modal.active');
            if (anyPanelOpen) setHeaderPanelsHidden(true);
        }, 80);
    });
});

// When any modal closes, restore header panels if no other modal is open
document.addEventListener('click', () => {
    setTimeout(() => {
        const any = document.querySelector('.modal.active');
        if (!any) setHeaderPanelsHidden(false);
    }, 200);
});
// Global click: clicking outside modal content (anywhere on page except header/style-picker/product card)
document.addEventListener('click', (e) => {
    try {
        if (!document.querySelector('.modal.active')) return;
        if (!e || !e.target) return;
        // If the modal was just opened a moment ago, ignore this click to avoid accidental immediate closes
        try {
            const anyModal = document.querySelector('.modal.active');
            if (anyModal) {
                const openedAt = parseInt(anyModal.dataset._openedAt || '0');
                const lastOpened = parseInt(window._lastOpenedModalAt || '0');
                const now = Date.now();
                if ((openedAt && (now - openedAt) < 350) || (lastOpened && (now - lastOpened) < 350)) {
                    return;
                }
            }
        } catch (err) { /* ignore */ }

        // If click inside modal content, header area, product card or the style-picker, don't close
        if (e.target.closest && (e.target.closest('.modal-content') || e.target.closest('.header') || e.target.closest('.header-btn') || e.target.closest('.header-actions') || e.target.closest('.user-style-modal') || e.target.closest('.product-card') || e.target.closest('.nav') || e.target.closest('.nav-btn'))) return;
        closeAllModalsExcept(null);
        try { unlockBodyScroll(); } catch (er) {}
        setHeaderPanelsHidden(false);
    } catch (err) { /* ignore */ }
});

// Close style picker when settings are saved in another tab
window.addEventListener('storage', (e) => {
    try {
        if (!e || !e.key) return;
        if (e.key === 'shopSettings') closeUserStyleModalIfAny();
    } catch (err) {}
});
    // Оформление заказа
    checkoutBtn?.addEventListener('click', () => {
        if (cart.length === 0) {
            showNotification('Корзина пуста', 'warning');
            return;
        }
        const selectedItems = (cart || []).filter(i => i.selected);
        if (!selectedItems || selectedItems.length === 0) {
            showNotification('Пожалуйста, выберите товары для оплаты', 'warning');
            return;
        }
        // Prefer existing richer checkout flow if available (from shop-script.js)
        if (typeof openCheckout === 'function') {
            try { openCheckout(); } catch (e) { console.warn('openCheckout failed', e); }
            return;
        }

        // If a checkout modal exists on this page, populate it and open
        const modal = document.getElementById('checkoutModal');
        const checkoutItems = document.getElementById('checkoutItems');
        const checkoutTotalEl = document.getElementById('checkoutTotal');
            if (modal && checkoutItems) {
            const subtotal = selectedItems.reduce((sum, item) => {
                const qty = item.quantity || item.qty || 0;
                return sum + (item.price * qty);
            }, 0);
            checkoutItems.innerHTML = selectedItems.map(item => {
                const qty = item.quantity || item.qty || 0;
                const price = item.price || 0;
                const sizesLine = item.size ? `<div style="font-size:13px;color:var(--muted-color);">Размер: ${escapeHtml(String(item.size))}</div>` : '';
                return `\n                    <div class="checkout-item">\n                        <span class="checkout-item-name">${item.title}</span>\n                        <span class="checkout-item-qty">x${qty}</span>\n                        <span class="checkout-item-price">${(price*qty).toLocaleString()} ₽</span>\n                        ${sizesLine}\n                    </div>`;
            }).join('');
            if (checkoutTotalEl) checkoutTotalEl.textContent = subtotal.toLocaleString() + ' ₽';
            try { populateCheckoutAddressSelect(); } catch (e) {}
            try { setupCheckoutValidation && setupCheckoutValidation(); } catch(e){}
            try { openModalSafely(modal, () => {}); } catch(e) { modal.classList.add('active'); }
            return;
        }

        // Fallback: quick confirm and clear cart
        showNotification('Заказ оформлен! Спасибо за покупку!', 'success');
        cart = [];
        saveCart();
        updateCounts();
        renderCart();
        renderProducts();
        setTimeout(() => { cartModal?.classList.remove('active'); }, 1500);
    });

// Setup checkout inputs validation, mask and enable/disable submit
function setupCheckoutValidation() {
    try {
        const form = document.getElementById('checkoutForm');
        if (!form) return;
        const nameEl = document.getElementById('customerName');
        const surnameEl = document.getElementById('customerSurname');
        const phoneEl = document.getElementById('customerPhone');
        const cityEl = document.getElementById('customerCity');
        const addrEl = document.getElementById('customerAddress');
        const submitBtn = form.querySelector('button[type="submit"]');
        const cancelBtn = document.getElementById('cancelCheckoutBtn');

        function validate() {
            const name = (nameEl?.value||'').trim();
            const phone = (phoneEl?.value||'').replace(/\D/g,'');
            const city = (cityEl?.value||'').trim();
            const addr = (addrEl?.value||'').trim();
            // Accept common local formats: allow 10 or 11 digits (with/without country code)
            const ok = name && phone.length >= 10 && city && addr;
            if (submitBtn) submitBtn.disabled = !ok;
            return ok;
        }

        // phone mask
        if (phoneEl) {
            phoneEl.addEventListener('input', (e) => {
                let v = e.target.value.replace(/\D/g,'');
                if (v.startsWith('8')) v = '7' + v.slice(1);
                if (!v) { e.target.value = ''; validate(); return; }
                if (v.length > 11) v = v.slice(0,11);
                let out = '+' + (v[0] || '7');
                if (v.length > 1) out += ' (' + (v.slice(1,4) || '') + ')';
                if (v.length >= 4) out += ' ' + (v.slice(4,7) || '');
                if (v.length >= 7) out += '-' + (v.slice(7,9) || '');
                if (v.length >= 9) out += '-' + (v.slice(9,11) || '');
                e.target.value = out;
                validate();
            });
        }

        [nameEl, surnameEl, cityEl, addrEl].forEach(el => { if (!el) return; el.addEventListener('input', () => validate()); });

        // initial validation run
        setTimeout(validate, 40);
    } catch (e) { console.warn('setupCheckoutValidation failed', e); }
}
}

// Вспомогательные функции
function formatPrice(price) {
    return new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency: 'RUB',
        minimumFractionDigits: 0
    }).format(price);
}

function getCategoryName(category) {
    const categories = {
        electronics: 'Электроника',
        clothing: 'Одежда',
        home: 'Дом и сад',
        beauty: 'Красота',
        sports: 'Спорт',
        books: 'Книги'
    };
    return categories[category] || category;
}

function showNotification(message, type = 'success') {
    const colors = {
        success: '#10b981',
        error: '#ef4444',
        warning: '#f59e0b',
        info: '#3b82f6'
    };

    const notification = document.createElement('div');
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: ${colors[type]};
        color: white;
        padding: 15px 25px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 10000;
        animation: slideIn 0.3s ease;
        max-width: 300px;
    `;
    notification.textContent = message;
    document.body.appendChild(notification);
    
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 2000);
}

// Анимации для уведомлений
if (!document.getElementById('notification-styles')) {
    const style = document.createElement('style');
    style.id = 'notification-styles';
    style.textContent = `
        @keyframes slideIn {
            from {
                transform: translateX(400px);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        @keyframes slideOut {
            from {
                transform: translateX(0);
                opacity: 1;
            }
            to {
                transform: translateX(400px);
                opacity: 0;
            }
        }
    `;
    document.head.appendChild(style);
}

/* ---------------------------
   Catalog helpers: count, price & brand filters, sort label
   --------------------------- */

function updateProductCount() {
    try {
        const el = document.getElementById('productsCount');
        if (!el) return;
        const n = Array.isArray(filteredProducts) ? filteredProducts.length : 0;
        el.textContent = `Найдено: ${n} ${n === 1 ? 'товар' : (n >= 2 && n <= 4 ? 'товара' : 'товаров')}`;
    } catch (e) { /* ignore */ }
}

function initPriceFilter() {
    const block = document.getElementById('priceFilterBlock');
    if (!block) return;
    const minInput = document.getElementById('priceMinInput');
    const maxInput = document.getElementById('priceMaxInput');
    const rangeMin = document.getElementById('priceMin');
    const rangeMax = document.getElementById('priceMax');
    const applyBtn = document.getElementById('applyPriceFilter');

    // Determine product price bounds
    const prices = productsData.map(p => p.price).filter(Boolean);
    if (!prices.length) {
        // No products — hide block gracefully
        block.style.display = 'none';
        return;
    }
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    // Configure ranges
    rangeMin.min = minPrice; rangeMin.max = maxPrice; rangeMin.value = minPrice;
    rangeMax.min = minPrice; rangeMax.max = maxPrice; rangeMax.value = maxPrice;
    minInput.value = Math.round(minPrice);
    maxInput.value = Math.round(maxPrice);

    function syncRanges() {
        let a = parseFloat(rangeMin.value);
        let b = parseFloat(rangeMax.value);
        if (a > b) { const t = a; a = b; b = t; }
        minInput.value = Math.round(a);
        maxInput.value = Math.round(b);
        // store in filter state
        window._priceFilter = { min: a, max: b };
    }

    rangeMin.addEventListener('input', () => { syncRanges(); updateRangeHighlight(rangeMin, rangeMax); });
    rangeMax.addEventListener('input', () => { syncRanges(); updateRangeHighlight(rangeMin, rangeMax); });
    applyBtn.addEventListener('click', () => { applyFilters(); showNotification('Применён ценовой фильтр', 'success'); });

    // initial highlight
    setTimeout(() => updateRangeHighlight(rangeMin, rangeMax), 50);
}

function updateRangeHighlight(r1, r2) {
    try {
        const parent = r1.parentElement;
        if (!parent) return;
        // remove old highlight
        let hl = parent.querySelector('.track-highlight');
        if (!hl) { hl = document.createElement('div'); hl.className = 'track-highlight'; parent.appendChild(hl); }
        const min = parseFloat(r1.min || 0), max = parseFloat(r1.max || 100);
        let a = parseFloat(r1.value), b = parseFloat(r2.value);
        if (a > b) { const t = a; a = b; b = t; }
        const percentA = ((a - min) / (max - min)) * 100;
        const percentB = ((b - min) / (max - min)) * 100;
        hl.style.left = percentA + '%';
        hl.style.width = Math.max(2, percentB - percentA) + '%';
    } catch (e) { }
}

function getUniqueBrands() {
    const s = new Map();
    productsData.forEach(p => {
        if (!p.brand) return;
        if (!s.has(p.brand)) s.set(p.brand, p.brandLogo || p.logo || null);
    });
    return Array.from(s.entries()).map(([name, logo]) => ({ name, logo }));
}

function initBrandFilter() {
    const block = document.getElementById('brandFilterBlock');
    const list = document.getElementById('brandList');
    if (!block || !list) return;
    const brands = getUniqueBrands();
    if (!brands.length) { block.style.display = 'none'; return; }
    list.innerHTML = '';
    brands.forEach(b => {
        const row = document.createElement('label');
        row.className = 'brand-item';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox'; checkbox.value = b.name; checkbox.className = 'brand-filter-checkbox';
        const logoWrap = document.createElement('div'); logoWrap.className = 'brand-logo';
        if (b.logo) {
            const img = document.createElement('img'); img.src = b.logo; img.alt = b.name; img.style.width = '100%'; img.style.height = '100%'; img.style.borderRadius = '8px'; logoWrap.appendChild(img);
        } else {
            logoWrap.textContent = b.name.split(' ').map(w => w[0]).slice(0,2).join('').toUpperCase();
        }
        const nameEl = document.createElement('div'); nameEl.className = 'brand-name'; nameEl.textContent = b.name;
        row.appendChild(checkbox);
        row.appendChild(logoWrap);
        row.appendChild(nameEl);
        row.addEventListener('click', (e) => { if (e.target.tagName !== 'INPUT') checkbox.checked = !checkbox.checked; applyFilters(); });
        list.appendChild(row);
    });
}

function updateSortLabel() {
    try {
        const sel = document.getElementById('sortSelect');
        const label = document.getElementById('sortLabel');
        if (!sel || !label) return;
        const opt = sel.options[sel.selectedIndex];
        label.textContent = opt.dataset.label || opt.textContent || '';
    } catch (e) {}
}

// Hook into applyFilters to consider price & brands and update product count and sort label
const _origApply = applyFilters;
function _applyWithExtras() {
    // call existing applyFilters logic (the one defined later) by delegating
    _origApply();
    // price filter
    try {
        const pf = window._priceFilter;
        if (pf && pf.min != null && pf.max != null) {
            filteredProducts = filteredProducts.filter(p => (p.price || 0) >= pf.min && (p.price || 0) <= pf.max);
        }
    } catch (e) {}
    // brand filters
    try {
        const checked = Array.from(document.querySelectorAll('.brand-filter-checkbox:checked')).map(i => i.value);
        if (checked.length > 0) filteredProducts = filteredProducts.filter(p => checked.includes(p.brand));
    } catch (e) {}

    // update UI
    updateProductCount();
    updateSortLabel();
    renderProducts();
}

// Replace global applyFilters with wrapper that keeps original name but calls extras
if (typeof applyFilters === 'function') {
    // preserve original under another name if not already
    if (!window._baseApply) window._baseApply = applyFilters;
    applyFilters = function() { window._baseApply();
        // now extras
        try {
            const pf = window._priceFilter;
            if (pf && pf.min != null && pf.max != null) {
                filteredProducts = filteredProducts.filter(p => (p.price || 0) >= pf.min && (p.price || 0) <= pf.max);
            }
            const checked = Array.from(document.querySelectorAll('.brand-filter-checkbox:checked')).map(i => i.value);
            if (checked.length > 0) filteredProducts = filteredProducts.filter(p => checked.includes(p.brand));
        } catch (e) {}
        updateProductCount(); updateSortLabel(); renderProducts(); };
}

// Запуск приложения с защитным перехватом ошибок — логируем и показываем overlay для быстрой диагностики
function showInitError(err) {
    try {
        console.error('Init error captured:', err);
        window.__lastInitError = err && (err.stack || err.message || String(err));
        // create visible overlay so user can copy error even if console is closed
        let ov = document.getElementById('initErrorOverlay');
        if (!ov) {
            ov = document.createElement('div');
            ov.id = 'initErrorOverlay';
            ov.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483646;background:rgba(0,0,0,0.85);color:#fff;padding:12px;border-radius:8px;font-family:monospace;font-size:12px;max-height:40vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,0.6)';
            const close = document.createElement('button'); close.textContent = 'Закрыть'; close.style.cssText = 'float:right;margin-left:8px';
            close.addEventListener('click', () => ov.remove());
            ov.appendChild(close);
            const pre = document.createElement('pre'); pre.id = 'initErrorText'; pre.style.whiteSpace = 'pre-wrap'; pre.style.margin = '0'; ov.appendChild(pre);
            document.body.appendChild(ov);
        }
        const pre = document.getElementById('initErrorText');
        if (pre) pre.textContent = window.__lastInitError || String(err);
    } catch (e) { console.error('Could not show init overlay', e); }
}

try {
    init();
} catch (err) {
    showInitError(err);
}
