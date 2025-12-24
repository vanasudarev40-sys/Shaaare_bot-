// === ДАННЫЕ ===
// reuse global `products` if present, otherwise initialize locally
var products = (typeof window !== 'undefined' && window.products) ? window.products : [];

// gallery canonical URLs set to prevent duplicate additions
if(typeof window !== 'undefined' && !window.__admin_gallery_urls){ window.__admin_gallery_urls = new Set(); }

// Safe HTML-escape helper (used by admin renderers)
function escapeHtml(s){
    try { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    catch(e){ return ''+s; }
}
// Small global helper used in multiple places
function getVal(id, fallback=''){
    try{ const el = document.getElementById(id); if(!el) return fallback; return (el.value || '').toString(); }catch(e){ return fallback; }
}
let editingProductId = null;
let allReviews = [];
let currentReviewFilter = 'all';

// Настройки магазина
let shopSettings = {
    name: 'Fashion Store',
    icon: 'fa-tshirt'
};

/* ------------------ Product modal helpers (added) ------------------ */
function openAddModal() {
    populateCategorySelect();
    // populate brand list from existing products
    const brands = Array.from(new Set((products||[]).map(p=>p.brand).filter(Boolean))).slice(0,50);
    const dl = document.getElementById('brandList'); if(dl){ dl.innerHTML = brands.map(b=>`<option value="${escapeHtml(b)}"></option>`).join(''); }
    // reset form
    const form = document.getElementById('productForm'); if(form) form.reset();
    document.getElementById('productId').value = '';
    document.getElementById('imageGallery').innerHTML = '';
    document.getElementById('productImage').value = '';
    document.getElementById('productDescription').innerHTML = '';
    // clear tags
    const sizesContainer = document.getElementById('sizesTags'); if(sizesContainer) sizesContainer.querySelectorAll('.tag').forEach(t=>t.remove());
    const colorsContainer = document.getElementById('colorsTags'); if(colorsContainer) colorsContainer.querySelectorAll('.tag').forEach(t=>t.remove());
    document.getElementById('productModal').classList.add('active');
    setTimeout(()=>{ try{ document.getElementById('productTitle').focus(); }catch(e){} },80);
    initModalBindings();
}

function clearModalGallery(){
    try{
        const gallery = document.getElementById('imageGallery'); if(gallery) gallery.innerHTML = '';
        const hidden = document.getElementById('productImage'); if(hidden) hidden.value = '';
        const fileInput = document.getElementById('imageFileInput'); if(fileInput) fileInput.value = '';
        const uploadStatus = document.getElementById('uploadStatus'); if(uploadStatus) uploadStatus.textContent = '';
        try{ if(window.__admin_gallery_urls) window.__admin_gallery_urls.clear(); }catch(e){}
    }catch(e){ /* ignore */ }
}

function closeModal(force){
    const modal = document.getElementById('productModal');
    if(!modal) return;
    if(!force && confirmExitIfDirty()) return;
    modal.classList.remove('active');
    // remove capture Enter handler if installed
    try{ if(window.__admin_imageUrl_capture){ document.removeEventListener('keydown', window.__admin_imageUrl_capture, true); delete window.__admin_imageUrl_capture; } }catch(e){ /* ignore */ }
}

function confirmExitIfDirty(){
    // simple dirty check: if title or images set
    const title = document.getElementById('productTitle').value.trim();
    const imgs = document.getElementById('imageGallery').children.length;
    if(title || imgs) {
        return !confirm('Закрыть без сохранения? Все несохранённые изменения будут потеряны.');
    }
    return false;
}

// Check image resolutions and prompt user if any image is below threshold
function confirmImageQuality(images, opts){
    const minW = (opts && opts.minWidth) || 800;
    const minH = (opts && opts.minHeight) || 800;
    if(!images || !images.length) return Promise.resolve(true);
    const checks = images.map(url => new Promise(resolve => {
        try{
            const img = new Image();
            img.onload = function(){
                try{
                    const w = img.naturalWidth || img.width || 0;
                    const h = img.naturalHeight || img.height || 0;
                    resolve({ url, w, h, ok: (w >= minW && h >= minH) });
                }catch(e){ resolve({ url, ok:true }); }
            };
            img.onerror = function(){ resolve({ url, ok:true }); };
            // try to allow cross-origin loading; may fail but onerror will handle
            try{ img.crossOrigin = 'anonymous'; }catch(e){}
            img.src = url;
            // safety timeout
            setTimeout(()=>{ resolve({ url, ok:true }); }, 2500);
        }catch(e){ resolve({ url, ok:true }); }
    }));
    return Promise.all(checks).then(results => {
        const low = results.filter(r => !r.ok);
        if(low.length === 0) return true;
        const msg = `Найдены низкокачественные изображения (${low.length}). Рекомендуется использовать изображения с разрешением не менее ${minW}x${minH}. Сохранить в любом случае?`;
        return confirm(msg);
    }).catch(err => { console.warn('confirmImageQuality error', err); return true; });
}

function initModalBindings(){
    // ensure bindings are installed only once to avoid duplicate handlers
    if(!window.__admin_initModalBindings){
        window.__admin_initModalBindings = true;
    }
    // prevent Enter from submitting when inside tags or wysiwyg
    document.querySelectorAll('#productForm input, #productForm .wysiwyg').forEach(el=>{
        el.addEventListener('keydown', (e)=>{
            if(e.key === 'Enter' && el.tagName !== 'TEXTAREA'){
                if(el.classList.contains('tags-input') || el.parentElement?.classList.contains('tags-input')){
                    e.preventDefault();
                    return;
                }
            }
        });
    });
    // Esc to confirm exit (disabled — modal should close only via Save or Close button)
    // document.addEventListener('keydown', modalEscHandler);
    // image drop area
    const drop = document.getElementById('imageDropArea');
    if(drop){
        drop.addEventListener('dragover', (e)=>{ e.preventDefault(); drop.classList.add('dragover'); });
        drop.addEventListener('dragleave', (e)=>{ drop.classList.remove('dragover'); });
        drop.addEventListener('drop', (e)=>{ e.preventDefault(); drop.classList.remove('dragover'); const files = Array.from(e.dataTransfer.files || []); handleFilesList(files); });
        // allow pasting images while modal open into the drop area
        drop.addEventListener('paste', (e)=>{
            try{
                const items = (e.clipboardData || window.clipboardData).items || [];
                const files = [];
                for(const it of items){
                    if(it && it.kind === 'file' && it.type && it.type.indexOf('image') === 0){
                        const f = it.getAsFile(); if(f) files.push(f);
                    }
                }
                if(files.length) { e.preventDefault(); handleFilesList(files); }
            }catch(err){ console.warn('paste->drop area failed', err); }
        });
    }
    // file input
    const fileInput = document.getElementById('imageFileInput'); if(fileInput){ fileInput.onchange = (e)=>{ handleFilesList(Array.from(e.target.files)); } }
    // clear gallery button
    try{ const clearBtn = document.getElementById('clearGalleryBtn'); if(clearBtn && !clearBtn.dataset.bound){ clearBtn.addEventListener('click', ()=>{ clearModalGallery(); updateSaveButtonState(); try{ window.showAdminDebug && window.showAdminDebug('Gallery cleared'); }catch(_){ } }); clearBtn.dataset.bound = '1'; } }catch(e){}
    // image url input
    const imageUrlInput = document.getElementById('imageUrlInput');
    if(imageUrlInput){
        imageUrlInput.addEventListener('change', (e)=>{ const url = e.target.value.trim(); if(url) addImageUrl(url); });
        // when user types/pastes a URL, keep hidden field and preview in sync
        imageUrlInput.addEventListener('input', (e)=>{
            const url = e.target.value.trim();
            if(url){
                const hidden = document.getElementById('productImage'); if(hidden) hidden.value = url;
                try{ showImagePreview && showImagePreview(url); }catch(e){}
                try{ updateSaveButtonState(); }catch(e){}
            }
        });
        // handle paste events: if image file(s) pasted, read them; otherwise process pasted URL text
            if(!imageUrlInput.dataset.adminPasteBound){
                imageUrlInput.addEventListener('paste', (e) => {
                try {
                    console.log('[admin] imageUrlInput paste event', e);
                    const clipboard = e.clipboardData || window.clipboardData;
                    const items = clipboard?.items || [];
                    const files = [];
                    for (const it of items) {
                        if (it && it.kind === 'file' && it.type && it.type.indexOf('image') === 0) {
                            const f = it.getAsFile(); if (f) files.push(f);
                        }
                    }
                    if (files.length) {
                        e.preventDefault();
                        handleFilesList(files);
                        try { imageUrlInput.value = ''; } catch (_) { }
                        try { updateSaveButtonState(); } catch (_) { }
                        return;
                    }

                    // try to extract image/data url from html or plain text in clipboard
                    const html = clipboard && clipboard.getData && clipboard.getData('text/html');
                    const text = clipboard && clipboard.getData && (clipboard.getData('text') || clipboard.getData('Text'));
                    let found = null;
                    if (html) {
                        const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
                        if (m && m[1]) found = m[1];
                    }
                    if (!found && text) {
                        const m2 = text.match(/(data:image\/[a-z0-9+]+;base64,[^\s]+)/i) || text.match(/(https?:\/\/[^\s]+\.(png|jpe?g|webp|gif))/i);
                        if (m2 && m2[1]) found = m2[1];
                    }
                    if (found) {
                        e.preventDefault();
                        console.log('[admin] imageUrlInput paste -> extracted', found);
                        try { const ii = document.getElementById('imageUrlInput'); if (ii) ii.value = found; } catch (_) { }
                        addImageUrl(found);
                        try { imageUrlInput.value = ''; } catch (_) { }
                        try { updateSaveButtonState(); } catch (_) { }
                        return;
                    }

                    // fallback: process as plain text after paste (native paste likely inserted it)
                    setTimeout(() => {
                        const val = (imageUrlInput.value || '').trim();
                        if (val) {
                            addImageUrl(val);
                            try { imageUrlInput.value = ''; } catch (_) { }
                            try { updateSaveButtonState(); } catch (_) { }
                        }
                    }, 60);
                } catch (err) { console.warn('imageUrlInput paste handling failed', err); }
                });
                imageUrlInput.dataset.adminPasteBound = '1';
            }
        // Add on-Enter behavior: press Enter to add the URL as an image and clear the field
        if(!imageUrlInput.dataset.adminKeydownBound){
            imageUrlInput.addEventListener('keydown', (e) => {
            if(e.key === 'Enter'){
                e.preventDefault();
                const url = (imageUrlInput.value || '').trim();
                console.log('[admin] imageUrlInput Enter keydown, url=', url);
                if(url){
                    // use timeout to avoid interfering with native paste/blur events
                    setTimeout(()=>{
                        try{ addImageUrl(url); }catch(_){ }
                        try{ imageUrlInput.value = ''; }catch(_){ }
                        try{ updateSaveButtonState(); }catch(_){ }
                    }, 0);
                }
            }
            });
            imageUrlInput.dataset.adminKeydownBound = '1';
        }
        // Backup: also handle Enter on keyup in case keydown is swallowed by other handlers
        if(!imageUrlInput.dataset.adminKeyupBound){
            imageUrlInput.addEventListener('keyup', (e) => {
            if(e.key === 'Enter'){
                const url = (imageUrlInput.value || '').trim();
                console.log('[admin] imageUrlInput Enter keyup, url=', url);
                if(url){
                    setTimeout(()=>{
                        try{ addImageUrl(url); }catch(_){ }
                        try{ imageUrlInput.value = ''; }catch(_){ }
                        try{ updateSaveButtonState(); }catch(_){ }
                    }, 0);
                }
            }
            });
            imageUrlInput.dataset.adminKeyupBound = '1';
        }
        // Button to explicitly add image URL (fallback if Enter doesn't work)
        try{
            const addBtn = document.getElementById('addImageUrlBtn');
            if(addBtn && !addBtn.dataset.adminClickBound){
                addBtn.addEventListener('click', (ev)=>{
                    try{
                        const url = (imageUrlInput.value || '').trim();
                        console.log('[admin] addImageUrlBtn click, url=', url);
                        if(!url) return;
                        const canonical = String(url).trim();
                        try{
                            if(window.__admin_gallery_urls && window.__admin_gallery_urls.has(canonical)){
                                console.log('[admin] add skipped — duplicate', canonical);
                                try{ showAdminToast && showAdminToast('Изображение уже в галерее', 'info'); }catch(_){ }
                                try{ flashExistingThumb(canonical); }catch(_){ }
                                return;
                            }
                        }catch(e){}
                        // Add immediately using raw URL as preview so user sees it right away;
                        // fetch/convert may update preview later via fetchUrlAsDataUrl flow.
                        try{ addImageThumb(url, url); }catch(e){ console.warn('immediate addImageThumb failed', e); }
                        // still attempt to fetch a better preview asynchronously
                        try{ addImageUrl(url); }catch(e){ console.warn('addImageUrl(fetch) failed', e); }
                        imageUrlInput.value = '';
                        updateSaveButtonState();
                    }catch(err){ console.warn('addImageUrlBtn click failed', err); }
                });
                addBtn.dataset.adminClickBound = '1';
            }
        }catch(e){ /* ignore */ }
        // Install a capture-phase Enter handler as a robust fallback in case keydown/keyup on the input is swallowed
        try{
            if(!window.__admin_imageUrl_capture){
                const captureHandler = function(e){
                    if(e.key !== 'Enter') return;
                    const modal = document.getElementById('productModal');
                    if(!modal || !modal.classList.contains('active')) return;
                    const focused = document.activeElement;
                    if(!focused || focused.id !== 'imageUrlInput') return;
                    try{ e.stopPropagation(); e.preventDefault(); }catch(_){ }
                    const url = (focused.value || '').trim();
                    if(!url) return;
                    try{ addImageUrl(url); }catch(_){ }
                    try{ focused.value = ''; }catch(_){ }
                    try{ updateSaveButtonState(); }catch(_){ }
                };
                document.addEventListener('keydown', captureHandler, true);
                window.__admin_imageUrl_capture = captureHandler;
            }
        }catch(err){ console.warn('install capture Enter handler failed', err); }
    }
    // support pasting an image directly (Ctrl+V) anywhere in the product modal
    try{
        const productModal = document.getElementById('productModal');
        if(productModal){
            productModal.addEventListener('paste', (e)=>{
                try{
                    console.log('[admin] productModal paste event', e);
                    const clipboard = e.clipboardData || window.clipboardData;
                    const items = clipboard?.items || [];
                    const files = [];
                    for(const it of items){
                        if(it && it.kind === 'file' && it.type && it.type.indexOf('image') === 0){
                            const f = it.getAsFile(); if(f) files.push(f);
                        }
                    }
                    if(files.length){ e.preventDefault(); handleFilesList(files); return; }
                    // try extracting image from html/text (data URL or <img src>)
                    const html = clipboard && clipboard.getData && clipboard.getData('text/html');
                    const text = clipboard && clipboard.getData && (clipboard.getData('text') || clipboard.getData('Text'));
                    let found = null;
                    if(html){
                        const m = html.match(/<img[^>]+src=[\"']([^\"']+)[\"']/i);
                        if(m && m[1]) found = m[1];
                    }
                    if(!found && text){
                        const m2 = text.match(/(data:image\/[a-z0-9+]+;base64,[^\s]+)/i) || text.match(/(https?:\/\/[^\s]+\.(png|jpe?g|webp|gif))/i);
                        if(m2 && m2[1]) found = m2[1];
                    }
                    if(found){
                        e.preventDefault(); console.log('[admin] productModal paste -> extracted image src', found);
                        try{ showAdminToast && showAdminToast('Вставлено изображение из буфера (text/html/text)', 'success'); }catch(_){}
                            // also populate the visible image URL input so user sees the pasted link
                            try{ const ii = document.getElementById('imageUrlInput'); if(ii) ii.value = found; }catch(_){}
                            addImageUrl(found);
                        updateSaveButtonState();
                    }
                }catch(err){ console.warn('paste->modal failed', err); }
            });
        }
    }catch(e){ /* ignore */ }

    // Global paste handler: catch pasted images/URLs even if focus isn't exactly on modal input
    try{
        window.addEventListener('paste', (e)=>{
            try{
                const modal = document.getElementById('productModal');
                if(!modal || !modal.classList.contains('active')) return;
                const clipboard = e.clipboardData || window.clipboardData;
                const items = clipboard?.items || [];
                const files = [];
                for(const it of items){
                    if(it && it.kind === 'file' && it.type && it.type.indexOf('image') === 0){
                        const f = it.getAsFile(); if(f) files.push(f);
                    }
                }
                if(files.length){
                    e.preventDefault();
                    console.log('[admin] paste -> image files detected', files);
                    try{ showAdminToast && showAdminToast('Вставлено изображение из буфера', 'success'); }catch(_){}
                    handleFilesList(files);
                    return;
                }
                // fallback: text that looks like an image URL
                const text = clipboard && (clipboard.getData ? clipboard.getData('text') : clipboard.getData('Text')) || '';
                if(text && /(https?:\/\/[^\s]+\.(png|jpe?g|webp|gif))/i.test(text)){
                    e.preventDefault();
                    const m = text.match(/(https?:\/\/[^\s]+\.(png|jpe?g|webp|gif))/i);
                    if(m && m[1]){
                        console.log('[admin] paste -> image url detected', m[1]);
                        try{ showAdminToast && showAdminToast('Вставлена ссылка на изображение', 'success'); }catch(_){ }
                        try{ const ii = document.getElementById('imageUrlInput'); if(ii) ii.value = m[1]; }catch(_){}
                        addImageUrl(m[1]);
                        try{ updateSaveButtonState(); }catch(_){ }
                    }
                }
            }catch(err){ console.warn('global paste handler failed', err); }
        });
    }catch(e){ /* ignore */ }
    // add brand button
    document.getElementById('addBrandBtn').addEventListener('click', ()=>{
        const v = prompt('Введите название бренда'); if(v){ const dl = document.getElementById('brandList'); dl.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(v)}"></option>`); document.getElementById('productBrand').value = v; }
    });
    // tags inputs
    initTags('sizesTags','productSizes',['XS','S','M','L','XL','XXL']);
    // availability toggle wiring (if exists)
    // save draft
    document.getElementById('saveDraftBtn').addEventListener('click', saveDraft);
}

function modalEscHandler(e){ if(e.key === 'Escape'){ closeModal(); } }

function handleFilesList(files){
    if(!files || files.length === 0) return;
    console.log('[admin] handleFilesList called, files:', files);
    // filter images and size limit
    const valid = files.filter(f=>/(jpe?g|png|webp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name));
    const gallery = document.getElementById('imageGallery'); if(!gallery) return;
    const existing = gallery.children.length;
    const max = 10; if(existing + valid.length > max){ alert('Максимум 10 изображений'); }
    valid.slice(0, max - existing).forEach(file => {
        if(file.size && file.size > 5 * 1024 * 1024){ alert('Файл больше 5 МБ: '+file.name); return; }
        const reader = new FileReader(); reader.onload = (ev)=>{ addImageThumb(ev.target.result); }; reader.readAsDataURL(file);
    });
    updateSaveButtonState();
}

function addImageUrl(url){ addImageThumb(url); updateSaveButtonState(); }

// Convert blob: or remote image URL to DataURL when possible, then add as thumb
function fetchUrlAsDataUrl(url){
    return new Promise((resolve, reject)=>{
        try{
            // If data: already, return as-is
            if(/^data:/i.test(url)) return resolve(url);
            // Only attempt to fetch if this looks like an image (by extension) or is a blob URL
            var looksLikeImage = /\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(url);
            if(/^blob:/i.test(url) || (looksLikeImage && /^https?:\/\//i.test(url))){
                fetch(url).then(r=>r.blob()).then(blob=>{
                    const reader = new FileReader(); reader.onload = (ev)=>{ resolve(ev.target.result); };
                    reader.onerror = (e)=>{ reject(e); };
                    reader.readAsDataURL(blob);
                }).catch(async (err)=>{
                    console.warn('[admin] fetch failed for url, attempting clipboard read fallback', url, err);
                    // Try Clipboard API fallback (may work when blob url references clipboard-owned data)
                    try{
                        if(navigator.clipboard && navigator.clipboard.read){
                            const items = await navigator.clipboard.read();
                            for(const clipItem of items){
                                for(const type of clipItem.types){
                                    if(type.indexOf('image') === 0){
                                        try{
                                            const blob = await clipItem.getType(type);
                                            const reader = new FileReader(); reader.onload = (ev)=>{ resolve(ev.target.result); };
                                            reader.onerror = (e)=>{ /* fallthrough */ };
                                            reader.readAsDataURL(blob);
                                            return;
                                        }catch(e2){ console.warn('clipboard getType failed', e2); }
                                    }
                                }
                            }
                        }
                    }catch(e3){ console.warn('clipboard.read fallback failed', e3); }
                    reject(err);
                });
                return;
            }
            // fallback: resolve original
            resolve(url);
        }catch(e){ reject(e); }
    });
}

function addImageUrl(url){
    if(!url) return;
    // if starts with blob: or http(s) try to fetch/convert to dataURL for reliable preview
    if(/^blob:/i.test(url) || /^https?:\/\//i.test(url)){
        fetchUrlAsDataUrl(url).then(dataUrl=>{
            // use original URL as the canonical value (so multiple different URLs are added)
            // use dataUrl for preview when available (faster/safer for cross-origin)
            addImageThumb(url, dataUrl || url);
            updateSaveButtonState();
        }).catch(err=>{
            console.warn('Failed to fetch/convert image URL, adding raw URL', err);
            addImageThumb(url, url);
            updateSaveButtonState();
        });
    } else {
        addImageThumb(url, url);
        updateSaveButtonState();
    }
}

function addImageThumb(originalSrc, previewSrc){
    const gallery = document.getElementById('imageGallery'); if(!gallery) { console.log('[admin] addImageThumb: no gallery element'); return; }
    console.log('[admin] addImageThumb called', { originalSrc, previewSrc });
    // Determine canonical source for dedupe (prefer originalSrc, then previewSrc)
    let canonical = '';
    try{ canonical = (originalSrc && String(originalSrc).trim()) || (previewSrc && String(previewSrc).trim()) || ''; }catch(e){ canonical = '' }
    if(!canonical){
        console.log('[admin] addImageThumb: no canonical src derived');
        return;
    }
    // normalize by stripping query/hash to avoid duplicates caused by tracking params
    const normalize = (s) => String(s || '').trim().replace(/[#?].*$/,'');
    const canonicalNorm = normalize(canonical);
    try{
        // check global set by normalized key
        if(window.__admin_gallery_urls){
            for(const v of Array.from(window.__admin_gallery_urls)){
                if(normalize(v) === canonicalNorm){
                    console.log('[admin] addImageThumb: duplicate detected via global set', canonical);
                    try{ window.showAdminDebug && window.showAdminDebug('Duplicate image — not added: '+canonical); }catch(_){ }
                    try{ flashExistingThumb(v); }catch(_){ }
                    return;
                }
            }
        }
        // also scan current gallery DOM for similar normalized srcs
        const existingImgs = Array.from(gallery.querySelectorAll('img')).map(img=> normalize(img.dataset && img.dataset.original ? img.dataset.original : img.src));
        if(existingImgs.includes(canonicalNorm)){
            console.log('[admin] addImageThumb: duplicate detected via DOM', canonical);
            try{ window.showAdminDebug && window.showAdminDebug('Duplicate image (DOM) — not added: '+canonical); }catch(_){ }
            try{ flashExistingThumb(canonical); }catch(_){ }
            return;
        }
    }catch(e){ console.warn('dup check failed', e); }
    const idx = gallery.children.length;
    const div = document.createElement('div'); div.className = 'image-thumb'; div.setAttribute('draggable','true');
    const safePreview = previewSrc ? previewSrc : originalSrc;
    div.innerHTML = `<img src="${escapeHtml(safePreview)}" data-original="${escapeHtml(originalSrc)}" alt="img"><div class="thumb-actions"><button type="button" class="btn-make-main" title="Сделать главным">★</button><button type="button" class="btn-remove-img" title="Удалить">✖</button></div>`;
    // store canonical original URL on wrapper for dedupe and serialization
    div.dataset.src = originalSrc;
    gallery.appendChild(div);
    // actions
    div.querySelector('.btn-remove-img').addEventListener('click', ()=>{ 
        try{ if(window.__admin_gallery_urls) window.__admin_gallery_urls.delete(canonical); }catch(e){}
        div.remove(); 
        try{ saveGalleryToHidden(); }catch(e){}
        updateSaveButtonState(); 
        // If editing an existing product, persist the change immediately so reopened modal reflects deletion
        try{
            if(typeof editingProductId !== 'undefined' && editingProductId !== null){
                try{
                    const hidden = document.getElementById('productImage');
                    let imgs = [];
                    if(hidden && (hidden.value||'').trim()){
                        try{ const parsed = JSON.parse(hidden.value); imgs = Array.isArray(parsed) ? parsed : [String(parsed)]; }catch(e){ imgs = [String(hidden.value)]; }
                    } else {
                        const g = document.getElementById('imageGallery'); imgs = g ? Array.from(g.querySelectorAll('img')).map(i=> (i.dataset && i.dataset.original) ? i.dataset.original : i.src) : [];
                    }
                    const idx = (products||[]).findIndex(p=>String(p.id) === String(editingProductId));
                    if(idx !== -1){ products[idx].images = imgs; products[idx].image = imgs && imgs.length ? imgs[0] : ''; try{ saveProducts(); renderProducts(); }catch(e){} }
                }catch(e){}
            }
        }catch(e){}
    });
    div.querySelector('.btn-make-main').addEventListener('click', ()=>{ // move to first
        gallery.insertBefore(div, gallery.firstChild); updateSaveButtonState();
    });
    // drag reorder
    // open fullscreen on click (use data-original when available)
    try{
        const img = div.querySelector('img');
        if(img){
            img.addEventListener('click', (e)=>{ e.stopPropagation(); const src = img.dataset && img.dataset.original ? img.dataset.original : img.src; openImageLightbox(src); });
        }
    }catch(e){ /* ignore */ }
    div.addEventListener('dragstart', (e)=>{ e.dataTransfer.setData('text/plain', null); div.classList.add('dragging'); });
    div.addEventListener('dragend', ()=>{ div.classList.remove('dragging'); saveGalleryToHidden(); });
    gallery.addEventListener('dragover', (e)=>{ e.preventDefault(); const dragging = gallery.querySelector('.dragging'); const after = getDragAfterElement(gallery, e.clientX, e.clientY); if(after == null) gallery.appendChild(dragging); else gallery.insertBefore(dragging, after); });
    saveGalleryToHidden();
    try{ if(window.__admin_gallery_urls) window.__admin_gallery_urls.add(canonical); }catch(e){}
}

// Helper: briefly highlight existing thumbnail matching canonical URL
function flashExistingThumb(canonical){
    try{
        const gallery = document.getElementById('imageGallery'); if(!gallery) return;
        const thumb = Array.from(gallery.querySelectorAll('.image-thumb')).find(el => (el.dataset && el.dataset.src && String(el.dataset.src).trim() === canonical) || (el.querySelector && el.querySelector('img') && el.querySelector('img').dataset && el.querySelector('img').dataset.original === canonical));
        if(!thumb) return;
        const prev = thumb.style.boxShadow;
        thumb.style.boxShadow = '0 0 0 3px rgba(255,215,0,0.9)';
        setTimeout(()=>{ try{ thumb.style.boxShadow = prev || ''; }catch(_){} }, 900);
    }catch(e){ /* ignore */ }
}

// Lightbox for fullscreen image preview
function openImageLightbox(src){
    try{
        // avoid duplicates
        let overlay = document.getElementById('adminImageLightbox');
        if(!overlay){
            overlay = document.createElement('div'); overlay.id = 'adminImageLightbox';
            overlay.style.position = 'fixed'; overlay.style.inset = '0'; overlay.style.background = 'rgba(0,0,0,0.85)'; overlay.style.display = 'flex'; overlay.style.alignItems = 'center'; overlay.style.justifyContent = 'center'; overlay.style.zIndex = '99999'; overlay.style.padding = '20px';
            overlay.addEventListener('click', (e)=>{ if(e.target === overlay) closeImageLightbox(); });
            const img = document.createElement('img'); img.id = 'adminImageLightboxImg'; img.style.maxWidth = '100%'; img.style.maxHeight = '100%'; img.style.borderRadius = '8px'; img.style.boxShadow = '0 20px 60px rgba(0,0,0,0.6)'; overlay.appendChild(img);
            const closeBtn = document.createElement('button'); closeBtn.textContent = '✕'; closeBtn.style.position='fixed'; closeBtn.style.top='18px'; closeBtn.style.right='18px'; closeBtn.style.zIndex='100000'; closeBtn.style.background='rgba(0,0,0,0.5)'; closeBtn.style.color='#fff'; closeBtn.style.border='none'; closeBtn.style.padding='8px 10px'; closeBtn.style.borderRadius='8px'; closeBtn.style.fontSize='18px'; closeBtn.addEventListener('click', closeImageLightbox); overlay.appendChild(closeBtn);
            document.body.appendChild(overlay);
            // ESC to close
            document.addEventListener('keydown', function onEsc(e){ if(e.key === 'Escape'){ closeImageLightbox(); document.removeEventListener('keydown', onEsc); } });
        }
        const imgEl = document.getElementById('adminImageLightboxImg'); if(imgEl) imgEl.src = src;
        overlay.style.display = 'flex';
    }catch(e){ console.warn('openImageLightbox failed', e); }
}
function closeImageLightbox(){ const overlay = document.getElementById('adminImageLightbox'); if(overlay) overlay.style.display = 'none'; }

function getDragAfterElement(container, x, y){
    const draggableElements = [...container.querySelectorAll('.image-thumb:not(.dragging)')];
    for(const el of draggableElements){
        const rect = el.getBoundingClientRect(); if(y < rect.top + rect.height/2) return el;
    }
    return null;
}

function saveGalleryToHidden(){
    const gallery = document.getElementById('imageGallery'); if(!gallery) return;
    const thumbs = Array.from(gallery.querySelectorAll('.image-thumb'));
    const urls = thumbs.map(el => {
        try{
            if(el.dataset && el.dataset.src) return String(el.dataset.src).trim();
            const img = el.querySelector && el.querySelector('img');
            if(img && img.dataset && img.dataset.original) return String(img.dataset.original).trim();
            if(img && img.src) return String(img.src).trim();
        }catch(e){ }
        return '';
    }).filter(Boolean);
    try{ document.getElementById('productImage').value = JSON.stringify(urls); }catch(e){ /* ignore */ }
}

function initTags(containerId, inputId, suggestions){
    const container = document.getElementById(containerId); if(!container) return;
    const input = container.querySelector('input');
    // Enter to add (if input exists)
    if(input){
        input.addEventListener('keydown', (e)=>{
            if(e.key === 'Enter'){ e.preventDefault(); const v = input.value.trim(); if(v){ if(!hasTag(container,v)){ addTag(container, v); } input.value=''; updateSaveButtonState(); } }
        });
        input.addEventListener('paste', (e)=>{ setTimeout(()=>{ updateSaveButtonState(); },10); });
    }

    // create suggestion buttons if suggestions provided or if quick buttons exist in DOM
    const quickContainer = document.getElementById(containerId === 'sizesTags' ? 'sizesQuickBtns' : '');
    if(quickContainer && quickContainer.children.length === 0 && Array.isArray(suggestions) && suggestions.length){
        suggestions.forEach(s => {
            const btn = document.createElement('button'); btn.type='button'; btn.className='size-suggest'; btn.textContent = s;
            quickContainer.appendChild(btn);
        });
    }
    // attach click on any existing quick buttons
    const quickBtns = (document.getElementById('sizesQuickBtns') || container.parentElement?.querySelector('#sizesQuickBtns'));
    if(quickBtns){
        // use event delegation so dynamically created buttons also work
        quickBtns.addEventListener('click', (ev)=>{
            const btn = ev.target.closest('button.size-suggest');
            if(!btn) return;
            const v = btn.textContent.trim();
            if(!hasTag(container,v)){
                addTag(container, v);
                updateSaveButtonState();
            }
        });
        // also attach direct listeners to existing buttons (fallback)
        quickBtns.querySelectorAll('button.size-suggest').forEach(b=>{
            b.addEventListener('click', (ev)=>{ const v = ev.currentTarget.textContent.trim(); if(!hasTag(container,v)){ addTag(container,v); updateSaveButtonState(); } });
        });
    }

    // If this is colorsTags, also render and wire color palette persistence
    if(containerId === 'colorsTags'){
        try{ renderColorPalette(); wireColorInput(); } catch(e){ console.warn('color palette init failed', e); }
    }
}

function hasTag(container, text){
    const existing = Array.from(container.querySelectorAll('.tag')).map(t => {
        if(t.dataset && t.dataset.value) return t.dataset.value.trim().toLowerCase();
        const fc = t.querySelector('.tag-text') || t.firstChild;
        return fc ? fc.textContent.trim().toLowerCase() : t.textContent.trim().toLowerCase();
    });
    return existing.includes((text||'').toLowerCase());
}

// ---- Color palette persistence & helpers ----
function loadColorPalette(){
    try{ const raw = localStorage.getItem('admin_color_palette'); return raw ? JSON.parse(raw) : []; }catch(e){ return []; }
}
function saveColorPalette(arr){ try{ localStorage.setItem('admin_color_palette', JSON.stringify(arr)); }catch(e){ console.warn('save palette failed', e); } }
function normalizeColorInput(raw){
    const v = (raw||'').trim(); if(!v) return null;
    const hexMatch = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if(hexMatch){ if(hexMatch[1].length===3) return '#'+hexMatch[1].split('').map(c=>c+c).join('').toLowerCase(); return ('#'+hexMatch[1]).toLowerCase(); }
    const d = document.createElement('div'); d.style.color = v; document.body.appendChild(d);
    const cs = getComputedStyle(d).color; document.body.removeChild(d);
    const m = cs.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if(m){ const r = parseInt(m[1]), g = parseInt(m[2]), b = parseInt(m[3]); return '#'+[r,g,b].map(x=>x.toString(16).padStart(2,'0')).join(''); }
    return null;
}
function createPaletteChip(hex, label){
    const chip = document.createElement('button'); chip.type='button'; chip.className='color-chip'; chip.title = label || hex;
    if(hex){ chip.dataset.color = hex; const dot = document.createElement('span'); dot.className='color-dot'; dot.style.background = hex; chip.appendChild(dot); }
    const txt = document.createElement('span'); txt.className='color-label'; txt.textContent = label || hex || '';
    chip.appendChild(txt);
    return chip;
}
function renderColorPalette(){
    const paletteContainer = document.getElementById('colorPalette'); if(!paletteContainer) return;
    paletteContainer.innerHTML='';
    const arr = loadColorPalette();
    arr.forEach(item => {
        const chip = createPaletteChip(item.hex, item.label);
        chip.addEventListener('click', ()=>{
            const colorsTags = document.getElementById('colorsTags');
            const val = item.hex || (item.label || '').trim();
            if(!val) return;
            if(colorsTags && !hasTag(colorsTags, val)){
                addTag(colorsTags, val, item.label || val);
            }
        });
        paletteContainer.appendChild(chip);
    });
}
function wireColorInput(){
    const input = document.getElementById('productColors');
    const paletteContainer = document.getElementById('colorPalette');
    if(!input || !paletteContainer) return;

    function addColorFromInput(){
        const raw = (input.value||'').trim(); if(!raw) return false;
        const hex = normalizeColorInput(raw);
        const arr = loadColorPalette();
        const exists = hex ? arr.some(x=>x.hex === hex) : arr.some(x=>x.label && x.label.toLowerCase() === raw.toLowerCase());
        if(!exists){ arr.push({ hex: hex || null, label: raw }); saveColorPalette(arr); renderColorPalette(); }
        const colorsTags = document.getElementById('colorsTags');
        const tagVal = hex || raw;
        if(colorsTags && !hasTag(colorsTags, tagVal)) addTag(colorsTags, tagVal, raw);
        input.value=''; updateSaveButtonState();
        return true;
    }

    // Primary handler: keydown — stop other handlers and process immediately
    input.addEventListener('keydown', (e)=>{
        if(e.key === 'Enter'){
            console.log('[diag] color input keydown Enter, value=', input.value);
            e.preventDefault();
            try{ e.stopImmediatePropagation(); }catch{};
            addColorFromInput();
        }
    }, true);

    // Fallback: keyup (some browsers/IME flow)
    input.addEventListener('keyup', (e)=>{
        if(e.key === 'Enter'){
            console.log('[diag] color input keyup Enter, value=', input.value);
            addColorFromInput();
        }
    });

    // On blur, add if something typed
    input.addEventListener('blur', ()=>{ console.log('[diag] color input blur, value=', input.value); addColorFromInput(); });
}

// Global helper so the "Добавить" button can trigger adding the color
function addColorNow(){
    try{
        const input = document.getElementById('productColors'); if(!input) return;
        const raw = (input.value||'').trim(); if(!raw) return;
        const hex = normalizeColorInput(raw);
        const arr = loadColorPalette();
        const exists = hex ? arr.some(x=>x.hex === hex) : arr.some(x=>x.label && x.label.toLowerCase() === raw.toLowerCase());
        if(!exists){ arr.push({ hex: hex || null, label: raw }); saveColorPalette(arr); renderColorPalette(); }
        const colorsTags = document.getElementById('colorsTags');
        const tagVal = hex || raw;
        if(colorsTags && !hasTag(colorsTags, tagVal)) addTag(colorsTags, tagVal, raw);
        input.value=''; updateSaveButtonState();
    }catch(e){ console.warn('addColorNow failed', e); }
}


function addTag(container, text, label){
    const chip = document.createElement('span'); chip.className='tag';
    if(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text)){
        chip.dataset.value = text;
        const dot = document.createElement('span'); dot.className='tag-color-dot'; dot.style.background = text; dot.style.display='inline-block'; dot.style.width='12px'; dot.style.height='12px'; dot.style.borderRadius='50%'; dot.style.marginRight='8px'; dot.style.verticalAlign='middle';
        const txt = document.createElement('span'); txt.className='tag-text'; txt.textContent = (label || text);
        chip.appendChild(dot); chip.appendChild(txt);
    } else {
        chip.dataset.value = text;
        const txt = document.createElement('span'); txt.className='tag-text'; txt.textContent = (label || text);
        chip.appendChild(txt);
    }
    const btn = document.createElement('button'); btn.type='button'; btn.innerHTML='✖'; btn.style.marginLeft='6px'; btn.onclick = ()=>{ chip.remove(); updateSaveButtonState(); };
    chip.appendChild(btn); container.insertBefore(chip, container.querySelector('input'));
}

// Helper called directly from size buttons in the markup
function addSizeFromBtn(el){
    try{
        const v = (el && el.textContent) ? el.textContent.trim() : '';
        const container = document.getElementById('sizesTags');
        if(!v || !container) return;
        if(!hasTag(container, v)){
            addTag(container, v);
            updateSaveButtonState && updateSaveButtonState();
        }
    }catch(e){ /* silent */ }
}

function updateSaveButtonState(){
    const title = (document.getElementById('productTitle')?.value || '').trim();
    const category = (document.getElementById('productCategory')?.value || '').trim();
    let images = 0;
    try {
        images = (document.getElementById('imageGallery')?.children.length) || 0;
        if (!images) {
            const hiddenVal = (document.getElementById('productImage')?.value || '').trim();
            if (hiddenVal) {
                try {
                    const parsed = JSON.parse(hiddenVal);
                    if (Array.isArray(parsed)) images = parsed.length;
                    else images = 1;
                } catch(e) {
                    images = 1;
                }
            }
        }
    } catch(e) { images = 0; }
    const price = Number(document.getElementById('productPrice')?.value || 0);
    const saveBtn = document.getElementById('saveProductBtn'); if(!saveBtn) return;
    const ok = title.length >=3 && category && images >=1 && !isNaN(price) && price > 0;
    saveBtn.disabled = !ok;
    // show inline errors
    const et = document.getElementById('errorTitle'); if(et){ if(title.length > 0 && title.length < 3){ et.style.display='block'; et.textContent='Минимум 3 символа'; } else et.style.display='none'; }
    const ec = document.getElementById('errorCategory'); if(ec){ if(!category){ ec.style.display='block'; ec.textContent='Выберите категорию'; } else ec.style.display='none'; }
}

async function handleSubmit(e){
    e.preventDefault();
    try {
        // ensure gallery hidden field is up-to-date
        try { saveGalleryToHidden(); } catch(e){}
        updateSaveButtonState();
        const saveBtn = document.getElementById('saveProductBtn'); if(saveBtn.disabled) return alert('Заполните обязательные поля');
        // collect form data with safe getters to avoid null errors
        const getVal = (id, fallback='') => { const el = document.getElementById(id); if(!el) { console.warn('[admin] missing element', id); return fallback; } try{ return (el.value || '').toString(); }catch(e){ return fallback; } };
        const getChecked = (id)=>{ const el=document.getElementById(id); return !!(el && el.checked); };
        const getHtml = (id)=>{ const el=document.getElementById(id); return (el && (el.innerHTML || el.value || '')) || ''; };

        const imagesVal = (function(){ try{ const v = getVal('productImage',''); let arr;
            if(!v){ const gallery = document.getElementById('imageGallery'); arr = gallery ? Array.from(gallery.querySelectorAll('img')).map(i=>i.src) : []; }
            else { try{ const parsed = JSON.parse(v||'[]'); arr = Array.isArray(parsed) ? parsed : [String(v)]; } catch(e){ arr = [String(v)]; } }
            // sanitize: ensure strings and remove empty entries
            arr = (arr||[]).map(s=>s?String(s).trim():'').filter(Boolean);
            return arr;
        } catch(e){ console.warn('images parse failed', e); return []; } })();

        const sizesArr = (function(){ try{ const container = document.getElementById('sizesTags'); if(!container) return []; return Array.from(container.querySelectorAll('.tag')).map(t=>(((t.dataset && t.dataset.value) || (t.querySelector('.tag-text') ? t.querySelector('.tag-text').textContent : (t.firstChild ? t.firstChild.textContent : t.textContent)))||'').trim()).filter(Boolean); }catch(e){ return []; }})();
        const colorsArr = (function(){ try{ const container = document.getElementById('colorsTags'); if(!container) return []; return Array.from(container.querySelectorAll('.tag')).map(t=>(((t.dataset && t.dataset.value) || (t.querySelector('.tag-text') ? t.querySelector('.tag-text').textContent : (t.firstChild ? t.firstChild.textContent : t.textContent)))||'').trim()).filter(Boolean); }catch(e){ return []; }})();

        const p = {
            id: (getVal('productId') || ('p_' + Date.now())),
            title: (getVal('productTitle')||'').trim(),
            brand: (getVal('productBrand')||'').trim(),
            category: getVal('productCategory',''),
            price: Number(getVal('productPrice')||0)||0,
            oldPrice: Number(getVal('productOldPrice')||0)||0,
            discount: Number(getVal('productDiscount')||0)||0,
            onSale: getChecked('productOnSale'),
            images: imagesVal,
            description: getHtml('productDescription') || '',
            sizes: sizesArr,
            colors: colorsArr
        };
        // fallback: ensure the product has a main image field for legacy renderers
        try { if(!p.image) p.image = (Array.isArray(p.images) && p.images.length) ? p.images[0] : ''; } catch(e){}
        // save into products array
        const idx = products.findIndex(x=>String(x.id) === String(p.id));
        if(idx !== -1) products[idx] = p; else products.unshift(p);
        saveProducts(); renderProducts(); updateStats();
        closeModal(true);
        showAdminToast('Товар сохранён', 'success');
    } catch (err) {
        console.error('handleSubmit failed', err);
        showAdminToast('Ошибка при сохранении товара: ' + (err && err.message ? err.message : ''), 'error');
        alert('Ошибка при сохранении: ' + (err && err.message ? err.message : 'неизвестная ошибка'));
    }
}

function saveDraft(){
    // quick draft saving: store partial under drafts key
    const draft = { title: document.getElementById('productTitle').value || '', brand: document.getElementById('productBrand').value || '', timestamp: Date.now() };
    localStorage.setItem('product_draft', JSON.stringify(draft));
    showAdminToast('Черновик сохранён', 'success');
}

function showAdminToast(msg, type){
    const t = document.createElement('div'); t.className = 'admin-toast visible ' + (type||''); t.textContent = msg; document.body.appendChild(t); setTimeout(()=>{ t.classList.remove('visible'); t.remove(); },2500);
}

// wire missing handlers referenced earlier
document.addEventListener('DOMContentLoaded', ()=>{
    try{ document.getElementById('addProductBtn').addEventListener('click', ()=>{ clearModalGallery(); openAddModal(); }); }catch(e){}
    try{ document.getElementById('closeModalBtn').addEventListener('click', ()=>closeModal()); }catch(e){}
    try{ document.getElementById('productForm').addEventListener('submit', handleSubmit); }catch(e){}
    // update save state on key changes
    ['productTitle','productCategory','productPrice'].forEach(id=>{ const el=document.getElementById(id); if(el) el.addEventListener('input', updateSaveButtonState); });
    // wire upload buttons to the hidden file input so clicks always open picker
    try{
        const fileInput = document.getElementById('imageFileInput');
        const uploadBtn = document.getElementById('uploadFromDeviceBtn');
        const chooseBtn = document.getElementById('chooseFromDeviceBtn');
        const takePhotoBtn = document.getElementById('takePhotoBtn');
        const dropArea = document.getElementById('imageDropArea');
        const doClick = (useCapture)=>{
            try{
                if(!fileInput) return console.warn('file input not found');
                if(useCapture){
                    try{ fileInput.setAttribute('capture','environment'); }catch(e){}
                } else {
                    try{ fileInput.removeAttribute('capture'); }catch(e){}
                }
                fileInput.click();
                // remove capture after opening so subsequent gallery clicks behave correctly
                try{ fileInput.removeAttribute('capture'); }catch(e){}
            }catch(err){ console.warn('file input click failed', err); }
        };
        if(uploadBtn) uploadBtn.addEventListener('click', (e)=>{ e.preventDefault(); doClick(false); });
        if(chooseBtn) chooseBtn.addEventListener('click', (e)=>{ e.preventDefault(); doClick(false); });
        if(takePhotoBtn) takePhotoBtn.addEventListener('click', (e)=>{ e.preventDefault(); doClick(true); });
        if(dropArea) dropArea.addEventListener('click', (e)=>{ e.preventDefault(); doClick(false); });
    }catch(e){ console.warn('wire upload buttons failed', e); }
    // Delegate edit clicks in case inline handlers fail (robust handling)
    try{
        document.body.addEventListener('click', (e)=>{
            const btn = e.target.closest && e.target.closest('.menu-edit, .btn-edit-small');
            if(!btn) return;
            e.preventDefault();
            // find nearest element with data-id (table row or admin-card)
            const row = btn.closest('tr[data-id], .admin-card[data-id]') || btn.closest('[data-id]');
            const id = row && row.dataset ? row.dataset.id : null;
            if(id){
                console.log('[admin] delegated edit click for id=', id);
                try{ editProduct(id); }catch(err){ console.error('delegated editProduct failed', err); }
            } else {
                console.warn('[admin] edit clicked but no data-id found', btn);
            }
        });
    }catch(e){ console.warn('delegate edit click wiring failed', e); }
});


// Настройки скидок
let discountSettings = {
    bulkDiscount: { enabled: true, minItems: 3, discount: 10 },
    buy2get1: { enabled: true, buyCount: 2, discountPercent: 15 }
};

let promoCodes = {
    'WELCOME10': { discount: 10, type: 'percent', description: 'Скидка 10% на первый заказ' },
    'SALE20': { discount: 20, type: 'percent', description: 'Скидка 20% на всё' },
    'SUMMER500': { discount: 500, type: 'fixed', description: 'Скидка 500₽ на заказ' },
    'VIP15': { discount: 15, type: 'percent', description: 'VIP скидка 15%' }
};

// ImgBB API Key (бесплатный сервис для загрузки изображений)
const IMGBB_API_KEY = 'd2c0ad5b80ffcf95d6d6663ff86e1c0e'; // Публичный ключ для демо

// Категории для одежды
const categoryNames = {
    'men': 'Мужское',
    'women': 'Женское',
    'kids': 'Детское',
    'accessories': 'Аксессуары',
    'shoes': 'Обувь',
    'cosmetics': 'Косметика'
};

// Возвращает текущий список навигационных кнопок (используется как источник категорий)
function getNavButtons() {
    try {
        const raw = localStorage.getItem('navButtons');
        if (!raw) return [
            { category: 'all', label: 'Все товары' },
            { category: 'men', label: 'Мужское' },
            { category: 'women', label: 'Женское' },
            { category: 'kids', label: 'Детское' },
            { category: 'accessories', label: 'Аксессуары' },
            { category: 'shoes', label: 'Обувь' }
        ];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return [
            { category: 'all', label: 'Все товары' },
            { category: 'men', label: 'Мужское' },
            { category: 'women', label: 'Женское' },
            { category: 'kids', label: 'Детское' },
            { category: 'accessories', label: 'Аксессуары' },
            { category: 'shoes', label: 'Обувь' }
        ];
        return parsed;
    } catch (e) { return [] }
}

// Заполняет селект категорий в форме товара из текущих navButtons
function populateCategorySelect() {
    const sel = document.getElementById('productCategory');
    if (!sel) return;
    const nav = getNavButtons();
    const prev = sel.value;
    // keep a placeholder
    let options = `<option value="">Выберите категорию</option>`;
    // include all nav entries except 'all'
    nav.forEach(n => {
        if (!n || !n.category) return;
        if (n.category === 'all') return;
        const label = n.label || (categoryNames && categoryNames[n.category]) || n.category;
        options += `<option value="${n.category}">${label}</option>`;
    });
    sel.innerHTML = options;
    // restore previous selection if still present
    try { if (prev && Array.from(sel.options).some(o => o.value === prev)) sel.value = prev; } catch (e) {}
}

// === ИНИЦИАЛИЗАЦИЯ ===
document.addEventListener('DOMContentLoaded', () => {
    loadProducts();
    loadSettings();
    loadReviews();
    initEventListeners();
    renderProducts();
    updateStats();
    updateShopName();
    switchSection('products');
    initAdminViewToggle();
    renderViewHistory();
    // Wire refresh and clear buttons in orders section
    try {
            const imagesVal = (function(){ try{ const v = getVal('productImage',''); let arr;
                if(!v){ const gallery = document.getElementById('imageGallery'); arr = gallery ? Array.from(gallery.querySelectorAll('img')).map(i=>i.src) : []; }
                else { try{ const parsed = JSON.parse(v||'[]'); arr = Array.isArray(parsed) ? parsed : [String(v)]; } catch(e){ arr = [String(v)]; } }
                // sanitize: ensure strings and remove empty entries
                arr = (arr||[]).map(s=>s?String(s).trim():'').filter(Boolean);
                return arr;
            } catch(e){ console.warn('images parse failed', e); return []; } })();

        document.getElementById('clearOrdersBtn')?.addEventListener('click', async () => {
            if (!confirm('Очистить все заказы? Это удалит все записи в orders.json.')) return;
            try {
                const res = await fetch('/admin/clear-orders', { method: 'POST' });
                if (!res.ok) throw new Error('server ' + res.status);
                alert('Все заказы удалены');
                loadOrdersAdmin();
            } catch (err) {
                console.error('Failed to clear orders', err);
                alert('Не удалось очистить заказы: ' + (err.message||err));
            }
        });
    } catch(e) {}
    // Ensure Add button and Enter are handled even if other bindings fail
    try{
        document.addEventListener('click', function(e){
            try{
                const btn = e.target && e.target.closest ? e.target.closest('#addImageUrlBtn') : null;
                if(!btn) return;
                const imageUrlInput = document.getElementById('imageUrlInput');
                const url = (imageUrlInput && imageUrlInput.value) ? imageUrlInput.value.trim() : '';
                try{ window.showAdminDebug && window.showAdminDebug('[delegate] addImageUrlBtn click, url='+url); }catch(_){ }
                if(!url){ try{ window.showAdminDebug && window.showAdminDebug('No URL provided'); }catch(_){ } return; }
                try{ addImageThumb(url, url); }catch(err){ console.error('delegate addImageThumb failed', err); try{ window.showAdminDebug && window.showAdminDebug('delegate addImageThumb failed: '+err,'err'); }catch(_){ } }
                try{ addImageUrl(url); }catch(err){ console.error('delegate addImageUrl failed', err); try{ window.showAdminDebug && window.showAdminDebug('delegate addImageUrl failed: '+err,'err'); }catch(_){ } }
                try{ if(imageUrlInput) imageUrlInput.value = ''; }catch(_){ }
                try{ updateSaveButtonState(); }catch(_){ }
            }catch(e){ console.warn('delegate click handler error', e); }
        }, true);

        document.addEventListener('keydown', function(e){
            try{
                if(e.key !== 'Enter') return;
                const active = document.activeElement;
                if(!active || active.id !== 'imageUrlInput') return;
                e.preventDefault();
                const url = (active.value || '').trim();
                try{ window.showAdminDebug && window.showAdminDebug('[delegate] Enter on imageUrlInput, url='+url); }catch(_){ }
                if(!url){ try{ window.showAdminDebug && window.showAdminDebug('No URL provided on Enter'); }catch(_){ } return; }
                try{ addImageThumb(url, url); }catch(err){ console.error('delegate Enter addImageThumb failed', err); try{ window.showAdminDebug && window.showAdminDebug('delegate Enter addImageThumb failed: '+err,'err'); }catch(_){ } }
                try{ addImageUrl(url); }catch(err){ console.error('delegate Enter addImageUrl failed', err); try{ window.showAdminDebug && window.showAdminDebug('delegate Enter addImageUrl failed: '+err,'err'); }catch(_){ } }
                try{ active.value = ''; }catch(_){ }
                try{ updateSaveButtonState(); }catch(_){ }
            }catch(e){ console.warn('delegate keydown handler error', e); }
        }, true);
    }catch(e){ console.warn('install delegate handlers failed', e); }
});

// If admin sees no products, offer a visible sync button to pull from server
function ensureSyncUI() {
    try {
        const container = document.querySelector('.content-section#productsSection') || document.getElementById('productsSection') || document.querySelector('.content');
        if (!container) return;
        // don't add multiple buttons
        if (document.getElementById('syncProductsBtn')) return;
        if (!products || products.length === 0) {
            const btn = document.createElement('button');
            btn.id = 'syncProductsBtn';
            btn.textContent = 'Синхронизировать товары из магазина';
            btn.style.cssText = 'position:fixed;right:24px;top:110px;z-index:9999;padding:10px 14px;border-radius:8px;background:#3b82f6;color:#fff;border:none;cursor:pointer;box-shadow:0 8px 30px rgba(59,130,246,0.18);';
            btn.addEventListener('click', () => { btn.disabled = true; btn.textContent = 'Синхронизируется...'; syncProductsFromServer().finally(()=>{ try{ btn.remove(); }catch{} }); });
            document.body.appendChild(btn);
        }
    } catch(e) { console.warn('ensureSyncUI failed', e); }
}

async function syncProductsFromServer() {
    try {
        const res = await fetch('/products');
        if (!res.ok) throw new Error('server returned ' + res.status);
        const data = await res.json();
        if (!Array.isArray(data) || !data.length) { alert('Сервер вернул пустой список товаров'); return; }
        products = data;
        try { localStorage.setItem('products', JSON.stringify(products)); } catch(e) { console.warn(e); }
        renderProducts(); updateStats();
        alert('Товары синхронизированы');
    } catch (e) {
        console.error('sync failed', e);
        alert('Не удалось синхронизировать товары: ' + (e && e.message ? e.message : 'ошибка'));
    }
}

// call ensureSyncUI after initial render
setTimeout(ensureSyncUI, 600);

// Apply styles initially
document.addEventListener('DOMContentLoaded', () => {
    try { applyShopStyles(); } catch (e) { /* ignore */ }
});

// === ЗАГРУЗКА ТОВАРОВ ===
function loadProducts() {
    const savedProducts = localStorage.getItem('products');
    if (savedProducts) {
        try { products = JSON.parse(savedProducts); return; } catch(e){ /* fallthrough */ }
    }
    // If admin storage is empty, try to fetch products from the server (shop may load them from server)
    try {
        fetch('/products').then(r => r.ok ? r.json() : null).then(data => {
            if (Array.isArray(data) && data.length) {
                products = data;
                // seed localStorage so admin edits persist
                try { localStorage.setItem('products', JSON.stringify(products)); } catch(e){}
                renderProducts(); updateStats();
            }
        }).catch(()=>{});
    } catch(e) { products = []; }
}

function saveProducts() {
    localStorage.setItem('products', JSON.stringify(products));
    
    // Инвалидируем кеш в магазине
    localStorage.setItem('productsCache', 'invalidated');
    localStorage.setItem('lastUpdate', Date.now().toString());
    // also set a dedicated timestamp for products updates
    try { localStorage.setItem('products_last_update', Date.now().toString()); } catch (e) {}
    
    // Принудительно обновляем событие storage для синхронизации между вкладками
    window.dispatchEvent(new Event('storage'));
    
    // Отправляем событие для обновления магазина
    const event = new StorageEvent('storage', {
        key: 'products',
        newValue: JSON.stringify(products),
        oldValue: null,
        url: window.location.href,
        storageArea: localStorage
    });
    window.dispatchEvent(event);
    // also dispatch a lightweight update key to ensure other tabs react
    try { window.dispatchEvent(new StorageEvent('storage', { key: 'products_last_update', newValue: localStorage.getItem('products_last_update'), oldValue: null, storageArea: localStorage })); } catch(e) {}

    // Also attempt to persist products to server-side `products.json` for non-local sessions
    try {
        fetch('/products', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(products),
        }).then(r => {
            if (!r.ok) console.warn('Server /products save returned', r.status);
        }).catch(err => { console.warn('Failed to POST /products', err); });
    } catch (e) { console.warn('saveProducts: server sync failed', e); }
}

// === ЗАГРУЗКА И СОХРАНЕНИЕ НАСТРОЕК ===
function loadSettings() {
    const savedSettings = localStorage.getItem('shopSettings');
    if (savedSettings) {
        shopSettings = JSON.parse(savedSettings);
    }
}

function saveSettings() {
    localStorage.setItem('shopSettings', JSON.stringify(shopSettings));
    window.dispatchEvent(new Event('storage'));
}

function updateShopName() {
    const logoElements = document.querySelectorAll('.logo span');
    logoElements.forEach(el => {
        el.textContent = shopSettings.name + ' Admin';
    });
    
    const logoIcons = document.querySelectorAll('.logo i');
    logoIcons.forEach(icon => {
        icon.className = `fas ${shopSettings.icon}`;
    });
    
    document.title = 'Админ панель - ' + shopSettings.name;
}

// === ОБРАБОТЧИКИ СОБЫТИЙ ===
function initEventListeners() {
    // Навигация
    document.querySelectorAll('.nav-item[data-section]').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const section = item.dataset.section;
            
            document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            
            switchSection(section);
        });
    });

    // Кнопка добавления товара — очищаем галерею перед открытием
    document.getElementById('addProductBtn').addEventListener('click', () => { clearModalGallery(); openAddModal(); });

    // Модальное окно
    document.getElementById('closeModalBtn').addEventListener('click', closeModal);
    // cancel should clear the form but not close modal (close only via X or Save)
    document.getElementById('cancelBtn').addEventListener('click', ()=>{
        try{ const form = document.getElementById('productForm'); if(form) form.reset(); }catch(e){}
        try{ clearModalGallery(); }catch(e){}
        updateSaveButtonState();
    });
    document.getElementById('productForm').addEventListener('submit', handleSubmit);

    // Закрытие модального окна по клику вне его — отключено (закрытие только через крестик или кнопку сохранить)
    document.getElementById('productModal').addEventListener('click', (e) => {
        if (e.target.id === 'productModal') {
            // ignore backdrop clicks
            e.stopPropagation();
        }
    });
    
    // Слушаем изменения в других вкладках
    window.addEventListener('storage', (e) => {
        if (e.key === 'products') {
            loadProducts();
            renderProducts();
            updateStats();
        }
    });
    
    // Загрузка/выбор изображения — добавляем превью из выбранных файлов и опционально загружаем первый файл на сервер
    const imgFileInput = document.getElementById('imageFileInput');
    if(imgFileInput){
        imgFileInput.addEventListener('change', (e)=>{
            const files = Array.from(e.target.files || []);
            if(files.length){
                try{ handleFilesList(files); }catch(e){ console.warn('handleFilesList failed', e); }
                try{ handleImageUpload(e); }catch(e){}
            }
        });
    }
    
    // Вставка URL вручную
    document.getElementById('imageUrlInput').addEventListener('input', (e) => {
        const url = e.target.value.trim();
        if (url) {
            document.getElementById('productImage').value = url;
            showImagePreview(url);
            // ensure save button state updates when user pastes URL
            try { updateSaveButtonState(); } catch(e){}
        }
    });
}

// === ПЕРЕКЛЮЧЕНИЕ СЕКЦИЙ ===
function switchSection(section) {
    const sectionTitles = {
        'products': 'Управление товарами',
        'orders': 'Заказы',
        'stats': 'Статистика'
    };

    document.getElementById('sectionTitle').textContent = sectionTitles[section];

    document.querySelectorAll('.content-section').forEach(s => s.classList.remove('active'));
    document.getElementById(section + 'Section').classList.add('active');

    if (section === 'stats') {
        updatePriceStats();
        drawCategoryChart();
        renderViewHistory();
    }
    if (section === 'orders') {
        // Load server-side orders for admin view
        try { loadOrdersAdmin(); } catch(e) { console.warn('loadOrdersAdmin failed', e); }
    }
}

// --- Admin orders: fetch and render server-side orders (persisted by webhook)
async function loadOrdersAdmin() {
    const tbody = document.getElementById('ordersTableBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:18px;color:#999;">Загрузка...</td></tr>';
    try {
        const res = await fetch('/orders');
        if (!res.ok) {
            // try to get response body for more info
            let body = '';
            try { body = await res.text(); } catch(e) { body = ''; }
            const msg = `server returned ${res.status}${body ? ': ' + body : ''}`;
            console.error('loadOrdersAdmin error:', msg);
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:18px;color:#f44336;">Ошибка загрузки заказов: ${escapeHtml(msg)}</td></tr>`;
            return;
        }
        const orders = await res.json().catch(() => null);
        if (!orders) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:18px;color:#999;">Нет данных от сервера</td></tr>';
            return;
        }
        renderOrdersAdmin(orders || []);
    } catch (err) {
        console.error('Failed to load orders for admin', err);
        const msg = (err && err.message) ? err.message : 'unknown';
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:18px;color:#f44336;">Ошибка загрузки заказов: ${escapeHtml(msg)}</td></tr>`;
    }
}

function renderOrdersAdmin(list) {
    const tbody = document.getElementById('ordersTableBody');
    if (!tbody) return;
    if (!Array.isArray(list) || list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:18px;color:#999;">Заказов пока нет</td></tr>';
        return;
    }
    // Sort by createdAt desc
    list.sort((a,b) => (b.createdAt || b.updatedAt || 0) - (a.createdAt || a.updatedAt || 0));
    tbody.innerHTML = list.map(o => {
        const created = o.createdAt ? new Date(o.createdAt).toLocaleString() : (o.updatedAt ? new Date(o.updatedAt).toLocaleString() : '');
        const customer = (o.customer && (o.customer.name || o.customer.full_name)) ? (o.customer.name || o.customer.full_name) : (o.customer && o.customer.phone) ? o.customer.phone : '';
        const phone = (o.customer && (o.customer.phone || '')) || '';
        const address = (o.customer && (o.customer.address || o.customer.addr || o.customer.location)) || (o.address || '') || '';
        const total = (o.totals && o.totals.total) ? o.totals.total : (o.total || 0);
        const status = (o.payment && o.payment.status) ? o.payment.status : (o.status || 'unknown');
        const items = Array.isArray(o.items) ? o.items.map(it => {
            const title = escapeHtml(it.title || it.name || it.product || it.id || '');
            const qty = Number(it.quantity||it.qty||1);
            const size = it.size || it.selectedSize || it.option || it.variant || '';
            const sizePart = size ? ` • ${escapeHtml(String(size))}` : '';
            return `${title}${sizePart} x${qty}`;
        }).join('<br>') : '';
        return `<tr>
            <td>${escapeHtml(o.id || '')}</td>
            <td>${escapeHtml(created)}</td>
            <td>${escapeHtml(customer)}</td>
            <td>${escapeHtml(phone)}</td>
            <td>${escapeHtml(address)}</td>
            <td>${escapeHtml(String(total))} ₽</td>
            <td>${escapeHtml(String(status))}</td>
            <td style="max-width:340px;">${items}</td>
            <td><button class="orders-action-btn" data-id="${escapeHtml(o.id||'')}" data-status="${escapeHtml(String(status))}">⋯</button></td>
        </tr>`;
    }).join('');
    // attach action handlers
    setTimeout(() => {
        document.querySelectorAll('.orders-action-btn').forEach(btn => {
            btn.removeEventListener('click', ordersActionHandler);
            btn.addEventListener('click', ordersActionHandler);
        });
    }, 0);
}

async function ordersActionHandler(ev) {
    const id = ev.currentTarget.getAttribute('data-id');
    if (!id) return;
    // Show a compact popover menu with actions: Delete, Mark as delivered
    openOrderPopover(ev.currentTarget, id);
}

// ----------------- Popover & small toast helpers -----------------
let __currentOrderPopover = null;

function closeOrderPopover() {
    if (__currentOrderPopover) {
        __currentOrderPopover.remove();
        __currentOrderPopover = null;
        document.removeEventListener('click', __orderPopoverOuterClick);
        document.removeEventListener('keydown', __orderPopoverEsc);
    }
}

function __orderPopoverOuterClick(e) {
    if (!__currentOrderPopover) return;
    if (!__currentOrderPopover.contains(e.target)) closeOrderPopover();
}

function __orderPopoverEsc(e) {
    if (e.key === 'Escape') closeOrderPopover();
}

function showAdminToast(msg, type) {
    try {
        const t = document.createElement('div');
        t.className = 'admin-toast ' + (type || 'info');
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(() => { t.classList.add('visible'); }, 20);
        setTimeout(() => { t.classList.remove('visible'); setTimeout(()=>t.remove(),300); }, 2400);
    } catch(e){ console.warn('toast failed', e); }
}

function openOrderPopover(btn, id) {
    try {
        closeOrderPopover();
        const rect = btn.getBoundingClientRect();
        const pop = document.createElement('div');
        pop.className = 'order-popover';
        // decide whether to show "mark delivered" based on current order status
        const curStatus = (btn && btn.dataset && btn.dataset.status) ? String(btn.dataset.status).toLowerCase() : '';
        const showDelivered = !(curStatus === 'succeeded' || curStatus === 'delivered' || curStatus === 'completed');
        pop.innerHTML = `
                <button class="pop-item pop-del" data-action="delete">Удалить</button>
                ${showDelivered ? '<button class="pop-item pop-delivered" data-action="delivered">Пометить как доставлен</button>' : ''}
            `;
        document.body.appendChild(pop);
        // position
        const top = rect.top + window.scrollY + rect.height + 6;
        const left = rect.left + window.scrollX - 8;
        pop.style.top = top + 'px';
        pop.style.left = left + 'px';
        __currentOrderPopover = pop;

        // attach handlers
        pop.querySelectorAll('.pop-item').forEach(it => {
            it.addEventListener('click', async (ev) => {
                ev.stopPropagation();
                const action = it.getAttribute('data-action');
                closeOrderPopover();
                if (action === 'delete') {
                    try {
                        const res = await fetch('/admin/delete-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
                        if (!res.ok) {
                            const txt = await res.text().catch(()=>null);
                            showAdminToast('Ошибка удаления: ' + (txt || res.status), 'error');
                            return;
                        }
                        showAdminToast('Заказ удалён', 'success');
                        loadOrdersAdmin();
                    } catch (err) {
                        console.error('Failed to delete order', err);
                        showAdminToast('Не удалось удалить заказ', 'error');
                    }
                } else if (action === 'delivered') {
                    try {
                        const res = await fetch('/admin/mark-delivered', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
                        if (!res.ok) {
                            const txt = await res.text().catch(()=>null);
                            showAdminToast('Ошибка пометки: ' + (txt || res.status), 'error');
                            return;
                        }
                        showAdminToast('Заказ отмечен как доставлен', 'success');
                        loadOrdersAdmin();
                    } catch (err) {
                        console.error('Failed to mark delivered', err);
                        showAdminToast('Не удалось пометить заказ', 'error');
                    }
                }
            });
        });

        // close on outside click / escape
        setTimeout(() => { // delay the listener to avoid immediate close
            document.addEventListener('click', __orderPopoverOuterClick);
            document.addEventListener('keydown', __orderPopoverEsc);
        }, 10);
    } catch (e) { console.error('openOrderPopover failed', e); }
}

// === ОТРИСОВКА ТОВАРОВ ===
function renderProducts() {
    const tbody = document.getElementById('productsTableBody');

    if (products.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" style="text-align: center; padding: 40px;">
                    <i class="fas fa-box-open" style="font-size: 48px; color: #ccc; margin-bottom: 15px;"></i>
                    <p style="color: #999;">Товаров пока нет. Добавьте первый товар!</p>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = products.map(product => {
        const img = product.image || (Array.isArray(product.images) && product.images.length ? product.images[0] : '');
        const idEsc = String(product.id).replace(/'/g, "\\'");
        return `
        <tr data-id="${escapeHtml(String(product.id))}">
            <td>${escapeHtml(String(product.id))}</td>
            <td><img src="${escapeHtml(img)}" loading="lazy" alt="${escapeHtml(product.title||'')}" class="product-img-small"></td>
            <td class="product-name">${escapeHtml(product.title||'')}</td>
            <td>${escapeHtml(product.brand||'')}</td>
            <td><span class="product-category">${escapeHtml(categoryNames[product.category] || product.category || '')}</span></td>
            <td class="price-cell">${Number(product.price||0).toLocaleString()} ₽</td>
            <td class="sizes-cell">${Array.isArray(product.sizes) ? escapeHtml(product.sizes.join(', ')) : '-'}</td>
            <td class="colors-cell">${Array.isArray(product.colors) ? escapeHtml(product.colors.join(', ')) : '-'}</td>
            <td>
                <div class="action-buttons action-with-menu">
                    <button class="three-dots-table" onclick="showAdminRowMenu(event, '${idEsc}')" aria-label="Меню"><i class="fas fa-ellipsis-v" aria-hidden="true"></i></button>
                    <div class="admin-card-menu">
                        <button class="menu-edit" onclick="editProduct('${idEsc}');">✎ Редактировать</button>
                        <button class="menu-delete" onclick="deleteProduct('${idEsc}');">🗑 Удалить</button>
                    </div>
                </div>
            </td>
        </tr>
    `; }).join('');

    // Also render admin grid view
    const grid = document.getElementById('productsGridAdmin');
    if (grid) {
        grid.innerHTML = products.map(p => {
            const img = p.image || (Array.isArray(p.images) && p.images.length ? p.images[0] : '');
            const idEsc = String(p.id).replace(/'/g, "\\'");
            return `
            <div class="admin-card" data-id="${escapeHtml(String(p.id))}">
                <div class="admin-image-container">
                    <img src="${escapeHtml(img)}" loading="lazy" alt="${escapeHtml(p.title||'')}">
                    <button class="admin-three-dots" onclick="showAdminCardMenu(event, '${idEsc}')" aria-label="Меню"><i class="fas fa-ellipsis-v" aria-hidden="true"></i></button>
                    <div class="admin-card-menu">
                        <button class="menu-edit" onclick="editProduct('${idEsc}');">✎ Редактировать</button>
                        <button class="menu-delete" onclick="deleteProduct('${idEsc}');">🗑 Удалить</button>
                    </div>
                </div>
                <div class="admin-card-meta" style="padding:8px;color:var(--text-color);">
                    <div style="font-weight:600;font-size:14px;">${escapeHtml(p.title||'')}</div>
                    <div style="font-size:13px;color:#9ca3af;">${escapeHtml(p.brand || '')}</div>
                    <div style="margin-top:8px;display:flex;gap:6px;">
                        <button class="btn-edit-small" onclick="editProduct('${idEsc}')">Редактировать</button>
                        <button class="btn-delete-small" onclick="deleteProduct('${idEsc}')">Удалить</button>
                    </div>
                </div>
            </div>
        `; }).join('');
    }
}

// Image upload/preview handled by the consolidated async `handleImageUpload` later in this file.

// Process an image File/Blob into a high-quality DataURL via canvas.
// options: { maxWidth, maxHeight, quality }
function processImageFile(file, options = {}) {
    const maxW = options.maxWidth || 1600;
    const maxH = options.maxHeight || 1600;
    const quality = typeof options.quality === 'number' ? options.quality : 0.92;
    return new Promise((resolve, reject) => {
        try {
            // create image element
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = function() {
                try {
                    let iw = img.naturalWidth || img.width;
                    let ih = img.naturalHeight || img.height;
                    // compute target size preserving aspect ratio, don't upscale
                    let tw = iw, th = ih;
                    const ratio = Math.min(1, Math.min(maxW / iw, maxH / ih));
                    tw = Math.round(iw * ratio);
                    th = Math.round(ih * ratio);

                    const canvas = document.createElement('canvas');
                    canvas.width = tw;
                    canvas.height = th;
                    const ctx = canvas.getContext('2d');
                    // high quality scaling hints
                    if (ctx && ctx.imageSmoothingEnabled !== undefined) {
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                    }
                    ctx.clearRect(0,0,tw,th);
                    ctx.drawImage(img, 0, 0, iw, ih, 0, 0, tw, th);

                    // choose output format: prefer jpeg for photos to control quality
                    const outType = (file && file.type && file.type.indexOf('png') !== -1) ? 'image/png' : 'image/jpeg';
                    const dataUrl = canvas.toDataURL(outType, quality);
                    URL.revokeObjectURL(url);
                    resolve(dataUrl);
                } catch (err) { URL.revokeObjectURL(url); reject(err); }
            };
            img.onerror = function(err) { URL.revokeObjectURL(url); reject(err || new Error('Image load error')); };
            // ensure CORS permissive to allow drawing images from other origins — though uploads are local files
            img.crossOrigin = 'anonymous';
            img.src = url;
        } catch (err) { reject(err); }
    });
}

// --- Image gallery helpers ---
function loadImageGallery() {
    try {
        const raw = localStorage.getItem('imageGallery');
        return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
}

function saveImageToGallery(url) {
    if (!url) return;
    try {
        const g = loadImageGallery();
        // avoid duplicates
        if (g.includes(url)) return;
        g.unshift(url);
        // keep last 40
        const trimmed = g.slice(0,40);
        localStorage.setItem('imageGallery', JSON.stringify(trimmed));
        renderImageGallery();
    } catch (e) { /* ignore */ }
}

function renderImageGallery() {
    try{
        const all = Array.from(document.querySelectorAll('.image-gallery'));
        // prefer a gallery element that is NOT the modal's `#imageGallery` so we don't
        // accidentally overwrite the modal thumbs. If none, abort.
        const container = all.find(c => c.id !== 'imageGallery');
        if(!container) return;
        const g = loadImageGallery();
        container.innerHTML = g.map(url => `<div class="thumb" data-url="${url}"><img src="${url}" alt="img"></div>`).join('');
        container.querySelectorAll('.thumb').forEach(t => t.addEventListener('click', (e)=>{
            const url = t.dataset.url;
            const hidden = document.getElementById('productImage'); if(hidden) hidden.value = url;
            try{ showImagePreview(url); }catch(_){ }
        }));
    }catch(e){ console.warn('renderImageGallery failed', e); }
}

// Toggle the admin card menu (three-dots)
function showAdminCardMenu(evt, id) {
    try {
        if (evt && evt.stopPropagation) evt.stopPropagation();
        // close others first
        // use floating menu to avoid clipping by overflow containers
        showFloatingMenu(evt, id);
    } catch (e) { console.warn('showAdminCardMenu failed', e); }
}

// Toggle menu for table row three-dots
function showAdminRowMenu(evt, id) {
    try {
        if (evt && evt.stopPropagation) evt.stopPropagation();
        // show as floating menu (avoids being clipped by .table-container overflow:hidden)
        showFloatingMenu(evt, id);
    } catch (e) { console.warn('showAdminRowMenu failed', e); }
}

// Close any open floating admin menus when clicking outside
document.addEventListener('click', () => {
    try { document.querySelectorAll('.floating-admin-menu').forEach(m => m.remove()); } catch(e){}
});

// Create a floating menu near the clicked button to avoid clipping by overflow
function showFloatingMenu(evt, id) {
    try {
        if (evt && evt.stopPropagation) evt.stopPropagation();
        // remove existing
        document.querySelectorAll('.floating-admin-menu').forEach(m => m.remove());

        const target = evt.currentTarget || evt.target;
        const rect = target.getBoundingClientRect();

        const menu = document.createElement('div');
        menu.className = 'floating-admin-menu';

        const editBtn = document.createElement('button');
        editBtn.className = 'menu-edit';
        editBtn.innerHTML = '✎ Редактировать';
        editBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            try {
                console.log('[admin] floating menu edit clicked id=', id);
                editProduct(id);
            } catch(err){ console.error('floating edit error', err); }
            menu.remove();
        });

        const delBtn = document.createElement('button');
        delBtn.className = 'menu-delete';
        delBtn.innerHTML = '🗑 Удалить';
        delBtn.addEventListener('click', (e) => { e.stopPropagation(); if (confirm('Удалить товар #' + id + '?')) { try { deleteProduct(id); } catch(err){} } menu.remove(); });

        menu.appendChild(editBtn);
        menu.appendChild(delBtn);
        document.body.appendChild(menu);

        // position after appended so we can measure
        const mw = menu.offsetWidth;
        const mh = menu.offsetHeight;

        let top = rect.bottom + 6;
        let left = rect.right - mw;
        // if overflowing right edge
        if (left + mw > window.innerWidth - 8) left = Math.max(8, rect.left);
        // if overflowing bottom, position above
        if (top + mh > window.innerHeight - 8) top = rect.top - mh - 6;
        if (top < 6) top = 6;

        menu.style.left = left + 'px';
        menu.style.top = top + 'px';

    } catch (e) { console.warn('showFloatingMenu failed', e); }
}

// allow dropping files or links onto the upload area and handle paste of URLs
function setupImageDropArea() {
    const area = document.querySelector('.image-drop-area');
    if (!area) return;

    const extractImageUrlFromString = (s) => {
        if (!s) return null;
        s = s.trim();
        // Look for an <img src="..."> in HTML
        try {
            const m = /<img[^>]+src=["']([^"']+)["']/i.exec(s);
            if (m && m[1]) return m[1];
        } catch (e) {}
        // data URLs
        const dataMatch = s.match(/data:image\/[a-zA-Z]+;base64,[^\s'"]+/);
        if (dataMatch) return dataMatch[0];
        // direct image URL (common extensions)
        const urlMatch = s.match(/https?:\/\/[^\s'"<>]+\.(png|jpe?g|gif|webp|svg)(\?[^\s'"<>]*)?/i);
        if (urlMatch) return urlMatch[0];
        // fallback: any http/https url
        const anyUrl = s.match(/https?:\/\/[^\s'"<>]+/i);
        return anyUrl ? anyUrl[0] : null;
    };

    const handleStringDrop = (str) => {
        const url = extractImageUrlFromString(str);
        if (!url) return false;
        document.getElementById('productImage').value = url;
        const urlInput = document.getElementById('imageUrlInput'); if (urlInput) urlInput.value = '';
        try { showImagePreview(url); } catch (e) {}
        try { saveImageToGallery(url); } catch (e) {}
        return true;
    };

    area.addEventListener('dragover', (e)=>{ e.preventDefault(); area.classList.add('dragover'); });
    area.addEventListener('dragleave', ()=> area.classList.remove('dragover'));

    area.addEventListener('drop', (e)=>{
        e.preventDefault(); area.classList.remove('dragover');

        // Prefer files if present
        const files = e.dataTransfer.files;
        if (files && files.length) {
            const file = files[0];
            if (file) {
                const fakeEvent = { target: { files: [file] } };
                try { handleImageUpload(fakeEvent); } catch (err) { console.warn('Upload handler error', err); }
                return;
            }
        }

        // If no file, check for string items (links or dragged image from other site)
        const items = e.dataTransfer.items;
        if (items && items.length) {
            for (let i=0;i<items.length;i++) {
                const it = items[i];
                if (it.kind === 'string') {
                    it.getAsString((s)=>{ handleStringDrop(s); });
                    return;
                } else if (it.kind === 'file') {
                    // sometimes getAsFile is available
                    const f = it.getAsFile && it.getAsFile();
                    if (f) {
                        const fakeEvent = { target: { files: [f] } };
                        try { handleImageUpload(fakeEvent); } catch (err) { console.warn('Upload handler error', err); }
                        return;
                    }
                }
            }
        }

        // As a last resort, check plain text data
        try {
            const text = (e.dataTransfer.getData && e.dataTransfer.getData('text')) || '';
            if (text) { handleStringDrop(text); }
        } catch (err) { /* ignore */ }
    });

    // Allow pasting a URL while the drop area is focused
    area.setAttribute('tabindex', '0');
    area.addEventListener('paste', (e)=>{
        try {
            const pasted = (e.clipboardData || window.clipboardData).getData('text');
            if (!pasted) return;
            if (handleStringDrop(pasted)) {
                e.preventDefault();
            }
        } catch (err) { /* ignore */ }
    });

    // Also listen for global paste but only respond when the drop area is active (to avoid intercepting normal text pastes)
    document.addEventListener('paste', (e)=>{
        const active = document.activeElement;
        if (!active) return;
        if (active === area || (active.classList && active.classList.contains('image-drop-area')) ) {
            try {
                const pasted = (e.clipboardData || window.clipboardData).getData('text');
                if (!pasted) return;
                if (handleStringDrop(pasted)) e.preventDefault();
            } catch (err) {}
        }
    });
}

function showImagePreview(url) {
    const container = document.getElementById('imagePreviewContainer');
    const img = document.getElementById('imagePreview');
    const uploadStatus = document.getElementById('uploadStatus');
    if (!container || !img) return;
    container.style.display = 'block';
    // clear previous handlers
    img.onload = () => {
        if (uploadStatus) uploadStatus.textContent = '';
    };
    img.onerror = async () => {
        if (uploadStatus) uploadStatus.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Проверка...';
        try {
            // try to fetch the resource and convert to data URL as a fallback
            const resp = await fetch(url, { mode: 'cors' });
            if (!resp.ok) throw new Error('bad response');
            const blob = await resp.blob();
            if (!blob.type.startsWith('image/')) throw new Error('not an image');
            const reader = new FileReader();
            reader.onload = function(evt) {
                try { document.getElementById('productImage').value = evt.target.result; } catch (e) {}
                img.src = evt.target.result;
                try { saveImageToGallery(evt.target.result); } catch (e) {}
                if (uploadStatus) uploadStatus.textContent = '';
            };
            reader.onerror = function() {
                if (uploadStatus) uploadStatus.innerHTML = '<i class="fas fa-times-circle"></i> Ошибка превью';
                alert('Не удалось загрузить изображение для предпросмотра. Вставьте другую ссылку или загрузите файл.');
            };
            reader.readAsDataURL(blob);
        } catch (err) {
            if (uploadStatus) uploadStatus.innerHTML = '<i class="fas fa-times-circle"></i> Ошибка загрузки';
            console.warn('Preview fetch failed', err);
            alert('❌ Не удалось загрузить изображение. Попробуйте вставить прямую ссылку или загрузить файл.');
        }
    };
    img.src = url;
}

function removeImage() {
    document.getElementById('productImage').value = '';
    document.getElementById('imagePreview').src = '';
    document.getElementById('imagePreviewContainer').style.display = 'none';
}

// === VIEW TOGGLE (grid / list) ===
function initAdminViewToggle() {
    const btnGrid = document.getElementById('viewToggleGrid');
    const btnList = document.getElementById('viewToggleList');
    const table = document.querySelector('.products-table');
    const grid = document.getElementById('productsGridAdmin');
    if (!btnGrid || !btnList || !table || !grid) return;
    btnGrid.addEventListener('click', () => { btnGrid.classList.add('active'); btnList.classList.remove('active'); table.style.display = 'none'; grid.style.display = 'block'; });
    btnList.addEventListener('click', () => { btnList.classList.add('active'); btnGrid.classList.remove('active'); grid.style.display = 'none'; table.style.display = 'table'; });
}

// === SIMPLE CHARTS (category distribution) ===
function drawCategoryChart() {
    const canvas = document.getElementById('categoryChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = canvas.clientWidth * 2; canvas.height = 240 * 2; ctx.scale(2,2);
    const counts = {};
    products.forEach(p => { counts[p.category] = (counts[p.category]||0)+1; });
    const labels = Object.keys(counts);
    const values = labels.map(l => counts[l]);
    // clear
    ctx.clearRect(0,0,canvas.width,canvas.height);
    // draw bars
    const barW = Math.max(24, (canvas.clientWidth - 40) / Math.max(1, labels.length) - 12);
    const max = Math.max(...values,1);
    labels.forEach((lab,i) => {
        const v = values[i];
        const x = 20 + i * (barW + 12);
        const h = (v / max) * 160;
        ctx.fillStyle = '#7c3aed';
        ctx.fillRect(x, 200 - h, barW, h);
        ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText(lab, x, 216);
        ctx.fillText(v, x, 196 - h);
    });
}

// === VIEW HISTORY / RECENTLY VIEWED ===
function renderViewHistory() {
    const containerId = 'viewHistoryList';
    let container = document.getElementById(containerId);
    if (!container) {
        // create a small panel in stats section
        const statsSection = document.getElementById('statsSection');
        if (!statsSection) return;
        container = document.createElement('div'); container.id = containerId; container.style.marginTop = '12px';
        statsSection.appendChild(container);
    }
    const list = JSON.parse(localStorage.getItem('recentlyViewed') || '[]');
    if (!list.length) { container.innerHTML = '<p>История просмотров пуста.</p>'; return; }
    container.innerHTML = '<h4>История просмотров</h4>' + list.slice(-20).reverse().map(item => {
        const p = products.find(x => x.id === item.id) || { title: item.id };
        return `<div style="padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.03);">${p.title} — ${new Date(item.time).toLocaleString()}</div>`;
    }).join('');
}

// === СТАТИСТИКА ===
async function updateStats() {
    // Render dynamic category stats based on current products and recent orders
    const container = document.querySelector('.stats-cards');
    if (!container) return;

    // Count products per category (inventory)
    const counts = {};
    products.forEach(p => {
        const c = p.category || 'uncategorized';
        counts[c] = (counts[c] || 0) + 1;
    });

    // Fetch orders to compute sold items
    let orders = [];
    try {
        const res = await fetch('/orders');
        if (res.ok) orders = await res.json().catch(() => []);
    } catch (e) { orders = []; }

    // Aggregate sold counts per category and total sold
    const soldByCategory = {};
    let totalSold = 0;
    (Array.isArray(orders) ? orders : []).forEach(o => {
        const items = Array.isArray(o.items) ? o.items : [];
        items.forEach(it => {
            const qty = Number(it.quantity || it.qty || 1) || 0;
            totalSold += qty;
            // try to find product in products to derive category
            const prod = products.find(p => String(p.id) === String(it.id) || String(p.id) === String(it.productId) || (p.title && String(p.title) === String(it.title)));
            const cat = (prod && prod.category) ? prod.category : (it.category || 'uncategorized');
            soldByCategory[cat] = (soldByCategory[cat] || 0) + qty;
        });
    });

    // Order categories: keep known categories first, then others
    const knownOrder = ['all','men','women','kids','accessories','shoes'];
    const seen = new Set();
    const ordered = [];

    // Add total sold card first
    ordered.push({ key: 'sold', label: 'Продано товаров', count: totalSold, icon: 'fa-shopping-cart', color: 'var(--success)' });
    seen.add('sold');

    // Keep total products card
    ordered.push({ key: 'all', label: 'Всего товаров', count: products.length, icon: 'fa-box', color: 'var(--primary-color)'});
    seen.add('all');

    knownOrder.forEach(k => {
        if (k === 'all') return;
        const label = (categoryNames && categoryNames[k]) ? categoryNames[k] : k;
        ordered.push({ key: k, label, count: soldByCategory[k] || 0, icon: (k==='men'? 'fa-male' : k==='women' ? 'fa-female' : k==='kids' ? 'fa-child' : k==='accessories' ? 'fa-gem' : k==='shoes' ? 'fa-shoe-prints' : 'fa-tag'), color: '#'+(k==='men'? '34c759' : k==='women'? 'ff6b6b' : k==='kids' ? 'f59e0b' : k==='accessories' ? '7c3aed' : k==='shoes' ? '3f51b5' : '999')});
        seen.add(k);
    });

    // Add any other categories found in counts or soldByCategory that were not in knownOrder
    const allCats = new Set([...Object.keys(counts), ...Object.keys(soldByCategory)]);
    allCats.forEach(k => {
        if (seen.has(k)) return;
        ordered.push({ key: k, label: categoryNames && categoryNames[k] ? categoryNames[k] : k, count: soldByCategory[k] || 0, icon: 'fa-tag', color: '#6b7280' });
        seen.add(k);
    });

    // Build HTML
    container.innerHTML = ordered.map(item => {
        return `
        <div class="stat-card">
            <div class="stat-icon" style="background:${item.color};">
                <i class="fas ${item.icon}"></i>
            </div>
            <div class="stat-info">
                <div class="stat-value">${item.count}</div>
                <div class="stat-label">${item.label}</div>
            </div>
        </div>`;
    }).join('');
}

function updatePriceStats() {
    if (products.length === 0) {
        document.getElementById('avgPrice').textContent = '0 ₽';
        document.getElementById('minPrice').textContent = '0 ₽';
        document.getElementById('maxPrice').textContent = '0 ₽';
        return;
    }

    const prices = products.map(p => p.price);
    const avg = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
    const min = Math.min(...prices);
    const max = Math.max(...prices);

    document.getElementById('avgPrice').textContent = avg.toLocaleString() + ' ₽';
    document.getElementById('minPrice').textContent = min.toLocaleString() + ' ₽';
    document.getElementById('maxPrice').textContent = max.toLocaleString() + ' ₽';
}

// === МОДАЛЬНОЕ ОКНО ===
function openAddModal() {
    editingProductId = null;
    document.getElementById('modalTitle').textContent = 'Добавить товар';
    document.getElementById('productForm').reset();
    // ensure category select reflects current nav buttons
    try { populateCategorySelect(); } catch (e) {}
    document.getElementById('productId').value = '';
    document.getElementById('productModal').classList.add('active');
}

function editProduct(id) {
    console.log('[admin] editProduct called with id=', id);
    const product = products.find(p => String(p.id) === String(id));
    if (!product) { console.warn('[admin] editProduct: product not found for id=', id, 'products ids=', products.map(p=>p.id)); return; }

    editingProductId = id;
    document.getElementById('modalTitle').textContent = 'Редактировать товар';
    // helper to safely set element values
    const setVal = (id, value) => { const el = document.getElementById(id); if(!el){ console.warn('[admin] setVal: missing', id); return; } try{ if(el.tagName === 'DIV' || el.isContentEditable) el.innerHTML = value || ''; else el.value = (value===undefined || value===null)?'':value; }catch(e){ console.warn('setVal failed', id, e); } };

    setVal('productId', product.id);
    setVal('productTitle', product.title || '');
    setVal('productBrand', product.brand || '');
    // refresh category options then set value
    try { populateCategorySelect(); } catch (e) {}
    setVal('productCategory', product.category || '');
    setVal('productPrice', product.price || '');
    setVal('productOldPrice', product.oldPrice || '');
    setVal('productRating', product.rating || '');
    setVal('productReviews', product.reviews || '');
    setVal('productBadge', product.badge || '');
    setVal('productImage', product.image || '');
    setVal('imageUrlInput', '');
    setVal('productDescription', product.description || '');
    setVal('productFeatures', product.features ? product.features.join(', ') : '');
    setVal('productSizes', product.sizes ? product.sizes.join(', ') : '');
    setVal('productColors', product.colors ? product.colors.join(', ') : '');
    const onSaleEl = document.getElementById('productOnSale'); if(onSaleEl) try{ onSaleEl.checked = Boolean(product.onSale); }catch(e){ console.warn('setting productOnSale failed', e); }

    // Показываем предпросмотр изображения
    if (product.image) {
        try{ showImagePreview(product.image); }catch(e){ console.warn('showImagePreview failed', e); }
    }

    // populate modal gallery with product images (clear previous)
    try{
        const gallery = document.getElementById('imageGallery'); if(gallery) gallery.innerHTML = '';
        try{ if(window.__admin_gallery_urls) window.__admin_gallery_urls.clear(); }catch(e){}
        let imgs = Array.isArray(product.images) ? product.images : (product.images ? [product.images] : (product.image ? [product.image] : []));
        imgs = (imgs || []).map(s=>s?String(s).trim():'').filter(Boolean);
        if(imgs.length){
            imgs.forEach(src => { try{ addImageThumb(src); }catch(e){ console.warn('addImageThumb failed for', src, e); } });
            // ensure hidden field matches the gallery (only non-empty URLs)
            try{ const galleryImgs = Array.from(document.getElementById('imageGallery').querySelectorAll('img')).map(i=>i.src).filter(Boolean); document.getElementById('productImage').value = JSON.stringify(galleryImgs); }catch(e){}
            // ensure main preview shows first image
            try{ const first = imgs[0]; if(first) showImagePreview(first); }catch(e){}
        }
    }catch(e){ console.warn('populate modal gallery failed', e); }

    document.getElementById('productModal').classList.add('active');

    // populate tag containers if present
    const sizesContainer = document.getElementById('sizesTags');
    if(sizesContainer){ try{ sizesContainer.querySelectorAll('.tag').forEach(t=>t.remove()); if(product.sizes && Array.isArray(product.sizes)){ product.sizes.forEach(s=>{ if(!hasTag(sizesContainer,s)) addTag(sizesContainer, s); }); } }catch(e){ console.warn('populate sizes failed', e); } }
    const colorsContainer = document.getElementById('colorsTags');
    if(colorsContainer){ try{ colorsContainer.querySelectorAll('.tag').forEach(t=>t.remove()); if(product.colors && Array.isArray(product.colors)){ product.colors.forEach(c=>{ const hex = normalizeColorInput(c) || c; if(!hasTag(colorsContainer, hex)) addTag(colorsContainer, hex, c); }); } renderColorPalette(); }catch(e){ console.warn('populate colors failed', e); } }
}

function closeModal() {
    const modal = document.getElementById('productModal'); if(modal) modal.classList.remove('active');
    const form = document.getElementById('productForm'); if(form) { try{ form.reset(); }catch(e){} }
    const urlInput = document.getElementById('imageUrlInput'); if(urlInput) urlInput.value = '';
    const preview = document.getElementById('imagePreviewContainer'); if(preview) { try{ preview.style.display = 'none'; }catch(e){} }
    const uploadStatus = document.getElementById('uploadStatus'); if(uploadStatus) uploadStatus.textContent = '';
    editingProductId = null;
    // ensure capture Enter handler removed when modal closed
    try{ if(window.__admin_imageUrl_capture){ document.removeEventListener('keydown', window.__admin_imageUrl_capture, true); delete window.__admin_imageUrl_capture; } }catch(e){ }
}

// NOTE: single handleSubmit implementation is defined earlier to support images array and robust saving.

// === ГЕНЕРАЦИЯ УНИКАЛЬНОГО ID ===
function generateUniqueId() {
    // Генерируем ID на основе времени + случайное число
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 1000);
    let newId = parseInt(`${timestamp}${random}`.slice(-10)); // Берем последние 10 цифр
    
    // Проверяем уникальность
    while (products.some(p => p.id === newId)) {
        newId = parseInt(`${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-10));
    }
    
    return newId;
}

// === УДАЛЕНИЕ ТОВАРА ===
function deleteProduct(id) {
    if (!confirm('Вы уверены, что хотите удалить этот товар?')) {
        return;
    }

    // find product to cleanup related assets
    const prod = products.find(p => String(p.id) === String(id));
    if (prod) {
        try { cleanupProductAssets(prod); } catch (e) { console.warn('cleanupProductAssets failed', e); }
    }

    products = products.filter(p => String(p.id) !== String(id));
    saveProducts();
    renderProducts();
    updateStats();

    alert('Товар удален!');
}

// Remove related localStorage entries and image references for a deleted product
function cleanupProductAssets(product) {
    try {
        const pid = String(product.id);
        // 1) Remove reviews for this product
        try {
            const raw = JSON.parse(localStorage.getItem('reviews') || '{}') || {};
            if (raw && raw.hasOwnProperty(pid)) {
                delete raw[pid];
                localStorage.setItem('reviews', JSON.stringify(raw));
            }
        } catch (e) { console.warn('remove reviews failed', e); }

        // 2) Remove product entries from cart
        try {
            const cartRaw = JSON.parse(localStorage.getItem('cart') || '[]');
            const newCart = (cartRaw || []).filter(item => String(item.id) !== pid);
            localStorage.setItem('cart', JSON.stringify(newCart));
        } catch (e) { console.warn('cleanup cart failed', e); }

        // 3) Remove from favorites
        try {
            const favRaw = JSON.parse(localStorage.getItem('favorites') || '[]');
            const newFav = (favRaw || []).filter(fid => String(fid) !== pid);
            localStorage.setItem('favorites', JSON.stringify(newFav));
        } catch (e) { console.warn('cleanup favorites failed', e); }

        // 4) Remove images references from local image gallery cache
        try {
            const galleryRaw = JSON.parse(localStorage.getItem('imageGallery') || '[]') || [];
            const images = Array.isArray(product.images) ? product.images.slice() : (typeof product.images === 'string' && product.images.trim() ? product.images.split(',').map(s=>s.trim()) : (product.image ? [product.image] : []));
            if (images && images.length) {
                const trimmed = (galleryRaw || []).filter(src => !images.includes(src));
                localStorage.setItem('imageGallery', JSON.stringify(trimmed));
            }
        } catch (e) { console.warn('cleanup imageGallery failed', e); }

        // trigger storage event so storefront tabs clean up UI
        try { window.dispatchEvent(new Event('storage')); } catch(e){}
    } catch (err) { console.warn('cleanupProductAssets error', err); }
}

// === УДАЛЕНИЕ ВСЕХ ТОВАРОВ ===
function deleteAllProducts() {
    if (products.length === 0) {
        alert('Нет товаров для удаления!');
        return;
    }
    
    const confirmation = confirm(`⚠️ ВНИМАНИЕ!\n\nВы уверены, что хотите удалить ВСЕ товары (${products.length} шт.)?\n\nЭто действие нельзя отменить!`);
    
    if (!confirmation) {
        return;
    }
    
    const doubleConfirm = confirm(`Подтвердите еще раз:\n\nУдалить ${products.length} товаров из базы данных?`);
    
    if (!doubleConfirm) {
        return;
    }
    
    products = [];
    // cleanup assets related to products
    try { cleanupAllProductsAssets(); } catch(e) { console.warn('cleanupAllProductsAssets call failed', e); }
    saveProducts();
    renderProducts();
    updateStats();
    
    alert('✅ Все товары успешно удалены!');
}

// When deleting all products, also wipe related localStorage buckets
function cleanupAllProductsAssets() {
    try {
        // Clear reviews entirely
        try { localStorage.removeItem('reviews'); } catch(e) { console.warn('remove reviews failed', e); }
        // Clear imageGallery cache
        try { localStorage.removeItem('imageGallery'); } catch(e) { console.warn('remove imageGallery failed', e); }
        // Remove products from cart/favorites
        try { localStorage.setItem('cart', JSON.stringify([])); } catch(e) { console.warn('clear cart failed', e); }
        try { localStorage.setItem('favorites', JSON.stringify([])); } catch(e) { console.warn('clear favorites failed', e); }
        // dispatch storage event
        try { window.dispatchEvent(new Event('storage')); } catch(e){}
    } catch (e) { console.warn('cleanupAllProductsAssets failed', e); }
}

// === ИЗМЕНЕНИЕ НАСТРОЕК МАГАЗИНА ===
function openSettingsModal() {
    const currentName = shopSettings.name;
    const currentIcon = shopSettings.icon;
    
    const icons = [
        { value: 'fa-tshirt', label: '👕 Футболка' },
        { value: 'fa-shopping-bag', label: '🛍️ Сумка' },
        { value: 'fa-store', label: '🏪 Магазин' },
        { value: 'fa-heart', label: '❤️ Сердце' },
        { value: 'fa-star', label: '⭐ Звезда' },
        { value: 'fa-gem', label: '💎 Алмаз' },
        { value: 'fa-crown', label: '👑 Корона' },
        { value: 'fa-bolt', label: '⚡ Молния' }
    ];
    
    const iconOptions = icons.map(icon => 
        `<option value="${icon.value}" ${icon.value === currentIcon ? 'selected' : ''}>${icon.label}</option>`
    ).join('');
    
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = 'settingsModal';
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2>⚙️ Настройки магазина</h2>
                <button class="close-btn" onclick="closeSettingsModal()">&times;</button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label>Название магазина</label>
                    <input type="text" id="shopNameInput" value="${currentName}" placeholder="Fashion Store">
                </div>
                <div class="form-group">
                    <label>Иконка</label>
                    <select id="shopIconSelect">
                        ${iconOptions}
                    </select>
                </div>
                <div class="settings-preview">
                    <h4>Предпросмотр:</h4>
                    <div class="logo-preview">
                        <i class="fas ${currentIcon}" id="previewIcon"></i>
                        <span id="previewName">${currentName}</span>
                    </div>
                </div>

                <!-- Navigation editor -->
                <hr style="margin:16px 0; opacity:0.06; border:none; height:1px; background:rgba(0,0,0,0.06);">
                <h4>Управление меню (шапка)</h4>
                <div id="navEditor">
                    <p style="color:#9ca3af; font-size:13px; margin-bottom:8px;">Добавляйте, редактируйте или удаляйте кнопки навигации. Изменения сохраняются локально.</p>
                    <div id="navList" style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;"></div>
                        <div id="navPreview" style="margin:12px 0;padding:10px;border-radius:8px;background:var(--bg-light);display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                            <!-- preview rendered here -->
                        </div>
                        <div style="display:flex;gap:8px;align-items:center;">
                        <input type="text" id="newNavLabel" placeholder="Название кнопки" style="flex:1;padding:8px;border-radius:8px;border:1px solid #ddd;">
                        <input type="text" id="newNavCategory" placeholder="data-category (id)" style="width:200px;padding:8px;border-radius:8px;border:1px solid #ddd;">
                        <button class="btn-primary" id="addNavBtn">Добавить</button>
                    </div>
                </div>
            </div>
            <div class="form-actions" style="padding: 20px 30px;">
                <button type="button" class="btn-secondary" onclick="closeSettingsModal()">Отмена</button>
                <button type="button" class="btn-primary" onclick="saveShopSettings()">
                    <i class="fas fa-save"></i> Сохранить
                </button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    // Обновление предпросмотра
    document.getElementById('shopNameInput').addEventListener('input', (e) => {
        document.getElementById('previewName').textContent = e.target.value || 'Fashion Store';
    });
    
    document.getElementById('shopIconSelect').addEventListener('change', (e) => {
        document.getElementById('previewIcon').className = `fas ${e.target.value}`;
    });

    // NAV editor logic
    (function initNavEditor(){
        const navListEl = modal.querySelector('#navList');
        const addBtn = modal.querySelector('#addNavBtn');
        const newLabel = modal.querySelector('#newNavLabel');
        const newCategory = modal.querySelector('#newNavCategory');

        function loadNav() {
            return getNavButtons();
        }

        function renderList() {
            const list = loadNav();
            navListEl.innerHTML = '';
            list.forEach((item, idx) => {
                const row = document.createElement('div');
                row.style.display = 'flex'; row.style.gap = '8px'; row.style.alignItems = 'center';
                row.innerHTML = `
                    <input data-idx="${idx}" class="nav-edit-label" value="${item.label}" style="flex:1;padding:8px;border-radius:8px;border:1px solid #ddd;">
                    <input data-idx="${idx}" class="nav-edit-cat" value="${item.category}" style="width:160px;padding:8px;border-radius:8px;border:1px solid #ddd;">
                    <button class="btn-outline nav-move-up" data-idx="${idx}">↑</button>
                    <button class="btn-outline nav-move-down" data-idx="${idx}">↓</button>
                    <button class="btn-danger nav-delete" data-idx="${idx}">Удалить</button>
                `;
                navListEl.appendChild(row);
            });

            // Update preview with small header-like buttons and product counts
            try {
                const preview = modal.querySelector('#navPreview');
                const prods = JSON.parse(localStorage.getItem('products') || '[]');
                preview.innerHTML = list.map(item => {
                    const count = item.category === 'all' ? prods.length : prods.filter(p => (p.category||'') === item.category).length;
                    return `<button class="nav-preview-btn" data-category="${item.category}" style="padding:8px 12px;border-radius:999px;border:none;background:rgba(255,255,255,0.04);color:var(--text-color);display:inline-flex;align-items:center;gap:8px;"><span>${item.label}</span><span style=\"background:rgba(0,0,0,0.08);padding:2px 6px;border-radius:999px;font-size:12px;color:var(--text-color);\">${count}</span></button>`;
                }).join('');
            } catch (e) { /* ignore preview errors */ }

                // keep product category select in sync
                try { populateCategorySelect(); } catch (e) {}

            // wire events
            navListEl.querySelectorAll('.nav-delete').forEach(b => b.addEventListener('click', (e)=>{
                const i = parseInt(e.currentTarget.dataset.idx);
                const l = loadNav(); l.splice(i,1);
                try {
                    localStorage.setItem('navButtons', JSON.stringify(l));
                    localStorage.setItem('navButtons_last_update', Date.now().toString());
                    window.dispatchEvent(new StorageEvent('storage', { key: 'navButtons', newValue: JSON.stringify(l), oldValue: null, storageArea: localStorage }));
                } catch (err) {
                    try { localStorage.setItem('navButtons', JSON.stringify(l)); localStorage.setItem('navButtons_last_update', Date.now().toString()); } catch(e) { /* ignore */ }
                }
                renderList();
            }));
            navListEl.querySelectorAll('.nav-edit-label').forEach(inp => {
                inp.addEventListener('input', (e)=>{
                    const i = parseInt(e.target.dataset.idx);
                    const l = loadNav(); l[i].label = e.target.value;
                    try {
                        localStorage.setItem('navButtons', JSON.stringify(l));
                        localStorage.setItem('navButtons_last_update', Date.now().toString());
                        window.dispatchEvent(new StorageEvent('storage', { key: 'navButtons', newValue: JSON.stringify(l), oldValue: null, storageArea: localStorage }));
                    } catch (err) {
                        try { localStorage.setItem('navButtons', JSON.stringify(l)); localStorage.setItem('navButtons_last_update', Date.now().toString()); } catch(e) { /* ignore */ }
                    }
                });
            });
            navListEl.querySelectorAll('.nav-edit-cat').forEach(inp => {
                inp.addEventListener('input', (e)=>{
                    const i = parseInt(e.target.dataset.idx);
                    const l = loadNav(); l[i].category = e.target.value;
                    try { localStorage.setItem('navButtons', JSON.stringify(l)); window.dispatchEvent(new StorageEvent('storage', { key: 'navButtons', newValue: JSON.stringify(l), oldValue: null, storageArea: localStorage })); } catch (err) { localStorage.setItem('navButtons', JSON.stringify(l)); }
                });
            });
            navListEl.querySelectorAll('.nav-move-up').forEach(b=>b.addEventListener('click',(e)=>{
                const i = parseInt(e.currentTarget.dataset.idx);
                const l = loadNav(); if (i<=0) return; const [it]=l.splice(i,1); l.splice(i-1,0,it);
                try {
                    localStorage.setItem('navButtons', JSON.stringify(l));
                    localStorage.setItem('navButtons_last_update', Date.now().toString());
                    window.dispatchEvent(new StorageEvent('storage', { key: 'navButtons', newValue: JSON.stringify(l), oldValue: null, storageArea: localStorage }));
                } catch (err) {
                    try { localStorage.setItem('navButtons', JSON.stringify(l)); localStorage.setItem('navButtons_last_update', Date.now().toString()); } catch(e) { /* ignore */ }
                }
                renderList();
            }));
            navListEl.querySelectorAll('.nav-move-down').forEach(b=>b.addEventListener('click',(e)=>{
                const i = parseInt(e.currentTarget.dataset.idx);
                const l = loadNav(); if (i>=l.length-1) return; const [it]=l.splice(i,1); l.splice(i+1,0,it);
                try {
                    localStorage.setItem('navButtons', JSON.stringify(l));
                    localStorage.setItem('navButtons_last_update', Date.now().toString());
                    window.dispatchEvent(new StorageEvent('storage', { key: 'navButtons', newValue: JSON.stringify(l), oldValue: null, storageArea: localStorage }));
                } catch (err) {
                    try { localStorage.setItem('navButtons', JSON.stringify(l)); localStorage.setItem('navButtons_last_update', Date.now().toString()); } catch(e) { /* ignore */ }
                }
                renderList();
            }));
        }

        addBtn.addEventListener('click', ()=>{
            const label = newLabel.value.trim();
            const cat = newCategory.value.trim();
            if (!label || !cat) return alert('Введите название и id (category) для кнопки.');
            const l = loadNav(); l.push({ category: cat, label });
            try {
                localStorage.setItem('navButtons', JSON.stringify(l));
                localStorage.setItem('navButtons_last_update', Date.now().toString());
                window.dispatchEvent(new StorageEvent('storage', { key: 'navButtons', newValue: JSON.stringify(l), oldValue: null, storageArea: localStorage }));
            } catch (err) {
                try { localStorage.setItem('navButtons', JSON.stringify(l)); localStorage.setItem('navButtons_last_update', Date.now().toString()); } catch(e) { /* ignore */ }
            }
            newLabel.value=''; newCategory.value=''; renderList();
        });

        // initialize
        renderList();
    })();
}

// === РЕДАКТОР СТИЛЕЙ ===
function openStyleEditor() {
    // available gradients (from user attachments)
    const gradients = [
        { id: 'g1', name: 'Тёплый закат', css: 'linear-gradient(135deg, #E57A44 0%, #251351 100%)' },
        { id: 'g2', name: 'Фиолетовый блюз', css: 'linear-gradient(135deg, #112D60 0%, #DD83E0 100%)' },
        { id: 'g3', name: 'Золотой рассвет', css: 'linear-gradient(135deg, #E5A663 0%, #FAEE9E 100%)' }
    ];

    const currentGradient = shopSettings.gradient || 'g1';
    const holiday = shopSettings.holiday || false;

    const items = gradients.map(g => `
        <label class="style-option ${g.id === currentGradient ? 'selected' : ''}" data-id="${g.id}" style="background: ${g.css};">
            <input type="radio" name="styleGradient" value="${g.id}" ${g.id === currentGradient ? 'checked' : ''}>
            <span class="style-name">${g.name}</span>
        </label>
    `).join('');

    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = 'styleEditorModal';
    modal.innerHTML = `
        <div class="modal-content modal-medium">
            <div class="modal-header">
                <h2>🎨 Редактор стилей магазина</h2>
                <button class="close-btn" onclick="closeStyleEditor()">&times;</button>
            </div>
            <div class="modal-body">
                <h4>Выберите тему (градиент)</h4>
                <div class="style-options-grid">
                    ${items}
                </div>

                <div class="form-group" style="margin-top:18px; display:flex; align-items:center; gap:12px;">
                    <input type="checkbox" id="holidayToggle" ${holiday ? 'checked' : ''}>
                    <label for="holidayToggle">Немного новогоднего вайба (снег/гирлянды)</label>
                </div>

                <div class="settings-preview" style="margin-top:18px;">
                    <h4>Предпросмотр</h4>
                    <div class="preview-card">
                        <div class="preview-header">Fashion Store</div>
                        <p class="preview-text">Пример карточки товара с вашими настройками</p>
                        <button class="btn-save-style-preview">Кнопка</button>
                    </div>
                </div>
            </div>
            <div class="form-actions" style="padding: 18px 24px; display:flex; gap:12px; justify-content:space-between; align-items:center;">
                <button type="button" class="btn-secondary" onclick="closeStyleEditor()">Сбросить</button>
                <button type="button" class="btn-save-styles" onclick="saveStyleSettings()">
                    <i class="fas fa-paint-brush"></i> Сохранить стили
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // Make options clickable
    document.querySelectorAll('#styleEditorModal .style-option').forEach(opt => {
        opt.addEventListener('click', () => {
            document.querySelectorAll('#styleEditorModal .style-option').forEach(o => o.classList.remove('selected'));
            opt.classList.add('selected');
            opt.querySelector('input[type=radio]').checked = true;
            // update preview button gradient
            const bg = getComputedStyle(opt).backgroundImage || opt.style.background;
            const previewBtn = document.querySelector('#styleEditorModal .btn-save-style-preview');
            if (previewBtn) previewBtn.style.background = bg;
        });
    });

    // Set initial preview button
    const selected = document.querySelector('#styleEditorModal .style-option.selected');
    if (selected) {
        const bg = getComputedStyle(selected).backgroundImage || selected.style.background;
        const previewBtn = document.querySelector('#styleEditorModal .btn-save-style-preview');
        if (previewBtn) previewBtn.style.background = bg;
    }
}

function closeStyleEditor() {
    const modal = document.getElementById('styleEditorModal');
    if (modal) modal.remove();
}

function saveStyleSettings() {
    const chosen = document.querySelector('#styleEditorModal input[name="styleGradient"]:checked');
    const holidayToggle = document.getElementById('holidayToggle');
    if (!chosen) return alert('Выберите тему');

    shopSettings.gradient = chosen.value;
    shopSettings.holiday = !!(holidayToggle && holidayToggle.checked);
    saveSettings();
    applyShopStyles();
    closeStyleEditor();
    alert('✅ Стили сохранены! Обновите магазин, чтобы увидеть изменения во фронтенде.');
}

// Apply shop styles based on shopSettings
function applyShopStyles() {
    const root = document.documentElement;
    const g = shopSettings.gradient || 'g1';
    let css = '';
    if (g === 'g1') css = 'linear-gradient(135deg, #E57A44 0%, #251351 100%)';
    if (g === 'g2') css = 'linear-gradient(135deg, #112D60 0%, #DD83E0 100%)';
    if (g === 'g3') css = 'linear-gradient(135deg, #E5A663 0%, #FAEE9E 100%)';

    // update primary background accents
    root.style.setProperty('--primary-color', '#e91e63');
    root.style.setProperty('--bg-light', 'rgba(255,255,255,0.03)');
    // set a CSS variable for gradient preview used in admin header and preview elements
    root.style.setProperty('--admin-gradient', css);

    // apply to header buttons as example
    document.querySelectorAll('.btn-style-editor, .btn-add, .btn-settings').forEach(btn => {
        btn.style.background = css;
        btn.style.color = '#fff';
    });

    // holiday vibe
    if (shopSettings.holiday) {
        document.body.classList.add('holiday-mode');
    } else {
        document.body.classList.remove('holiday-mode');
    }
}


function closeSettingsModal() {
    const modal = document.getElementById('settingsModal');
    if (modal) {
        modal.remove();
    }
}

function saveShopSettings() {
    const name = document.getElementById('shopNameInput').value.trim();
    const icon = document.getElementById('shopIconSelect').value;
    
    if (!name) {
        alert('Введите название магазина!');
        return;
    }
    
    shopSettings.name = name;
    shopSettings.icon = icon;
    
    saveSettings();
    updateShopName();
    closeSettingsModal();
    
    alert('✅ Настройки сохранены!\n\nОбновите страницу магазина, чтобы увидеть изменения.');
}

// === ЗАГРУЗКА ИЗОБРАЖЕНИЙ ===
async function handleImageUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    // Проверка типа файла
    if (!file.type.startsWith('image/')) {
        alert('❌ Пожалуйста, выберите изображение!');
        return;
    }
    
    // Проверка размера (макс 5MB)
    if (file.size > 5 * 1024 * 1024) {
        alert('❌ Размер изображения не должен превышать 5 МБ!');
        return;
    }
    
    const uploadStatus = document.getElementById('uploadStatus');
    uploadStatus.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Загрузка...';
    uploadStatus.className = 'upload-status uploading';
    
    try {
        // Формируем данные для отправки
        const formData = new FormData();
        formData.append('image', file);
        
        // Отправляем на ImgBB
        const response = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_API_KEY}`, {
            method: 'POST',
            body: formData
        });
        
        const result = await response.json();
        
        if (result.success) {
            const imageUrl = result.data.url;
            document.getElementById('productImage').value = imageUrl;
            
            uploadStatus.innerHTML = '<i class="fas fa-check-circle"></i> Загружено!';
            uploadStatus.className = 'upload-status success';
            
            // Показываем превью
            showImagePreview(imageUrl);
            // Save to gallery for quick reuse
            try { saveImageToGallery(imageUrl); } catch (e) {}
            
            setTimeout(() => {
                uploadStatus.textContent = '';
            }, 3000);
        } else {
            throw new Error('Ошибка загрузки');
        }
    } catch (error) {
        console.error('Ошибка загрузки изображения:', error);
        uploadStatus.innerHTML = '<i class="fas fa-times-circle"></i> Ошибка загрузки';
        uploadStatus.className = 'upload-status error';
        alert('❌ Не удалось загрузить изображение. Попробуйте еще раз или вставьте ссылку вручную.');
    }
}

function showImagePreview(url) {
    const preview = document.getElementById('imagePreview');
    const container = document.getElementById('imagePreviewContainer');
    const uploadStatus = document.getElementById('uploadStatus');
    if (!container || !preview) return;
    container.style.display = 'block';
    preview.onload = () => { if (uploadStatus) uploadStatus.textContent = ''; };
    preview.onerror = async () => {
        if (uploadStatus) uploadStatus.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Проверка...';
        try {
            const dataUrl = await fetchUrlAsDataUrl(url);
            if (!dataUrl) throw new Error('no data');
            try { document.getElementById('productImage').value = dataUrl; } catch (e) {}
            preview.src = dataUrl;
            try { saveImageToGallery(dataUrl); } catch (e) {}
            if (uploadStatus) uploadStatus.textContent = '';
        } catch (err) {
            if (uploadStatus) uploadStatus.innerHTML = '<i class="fas fa-times-circle"></i> Ошибка загрузки';
            console.warn('Preview fetch/convert failed', err);
            alert('❌ Не удалось загрузить изображение. Попробуйте вставить прямую ссылку или загрузить файл.');
        }
    };
    preview.src = url;
}

// when user pastes a URL manually
document.addEventListener('DOMContentLoaded', ()=>{
    const urlInput = document.getElementById('imageUrlInput');
    if (urlInput) {
        const handleUrlSet = (val)=>{
            const url = (val || '').trim();
            if (!url) return;
            document.getElementById('productImage').value = url;
            showImagePreview(url);
            try { saveImageToGallery(url); } catch (err) {}
        };
        urlInput.addEventListener('change', (e)=> handleUrlSet(e.target.value));
        urlInput.addEventListener('input', (e)=>{});
        urlInput.addEventListener('paste', (e)=>{
            try {
                const pasted = (e.clipboardData || window.clipboardData).getData('text');
                setTimeout(()=> handleUrlSet(pasted), 50);
            } catch (err) { /* ignore */ }
        });
        urlInput.addEventListener('keypress', (e)=>{ if (e.key === 'Enter') handleUrlSet(urlInput.value); });
    }
    // render gallery if area exists
    renderImageGallery();
    setupImageDropArea();
});

function removeImage() {
    document.getElementById('productImage').value = '';
    document.getElementById('imageUrlInput').value = '';
    document.getElementById('imagePreviewContainer').style.display = 'none';
    document.getElementById('imageFileInput').value = '';
    document.getElementById('uploadStatus').textContent = '';
}

// === УПРАВЛЕНИЕ СКИДКАМИ ===
function openDiscountModal() {
    loadDiscountSettings();
    renderPromoList();
    document.getElementById('discountModal').classList.add('active');
}

function closeDiscountModal() {
    document.getElementById('discountModal').classList.remove('active');
}

function loadDiscountSettings() {
    const savedDiscounts = localStorage.getItem('discountSettings');
    const savedPromos = localStorage.getItem('promoCodes');
    
    if (savedDiscounts) {
        discountSettings = JSON.parse(savedDiscounts);
    }
    
    if (savedPromos) {
        promoCodes = JSON.parse(savedPromos);
    }
    
    // Заполняем поля формы
    document.getElementById('buy2Enabled').checked = discountSettings.buy2get1.enabled;
    document.getElementById('buy2Count').value = discountSettings.buy2get1.buyCount;
    document.getElementById('buy2Discount').value = discountSettings.buy2get1.discountPercent;
    
    document.getElementById('bulkEnabled').checked = discountSettings.bulkDiscount.enabled;
    document.getElementById('bulkMinItems').value = discountSettings.bulkDiscount.minItems;
    document.getElementById('bulkDiscount').value = discountSettings.bulkDiscount.discount;
}

function saveDiscountSettings() {
    discountSettings.buy2get1.enabled = document.getElementById('buy2Enabled').checked;
    discountSettings.buy2get1.buyCount = parseInt(document.getElementById('buy2Count').value);
    discountSettings.buy2get1.discountPercent = parseInt(document.getElementById('buy2Discount').value);
    
    discountSettings.bulkDiscount.enabled = document.getElementById('bulkEnabled').checked;
    discountSettings.bulkDiscount.minItems = parseInt(document.getElementById('bulkMinItems').value);
    discountSettings.bulkDiscount.discount = parseInt(document.getElementById('bulkDiscount').value);
    
    localStorage.setItem('discountSettings', JSON.stringify(discountSettings));
    alert('✅ Настройки скидок сохранены!');
}

function renderPromoList() {
    const promoList = document.getElementById('promoList');
    
    promoList.innerHTML = Object.entries(promoCodes).map(([code, promo]) => `
        <div class="promo-item" style="padding: 15px; background: var(--bg-light); border-radius: 8px; margin-bottom: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong style="font-size: 16px; color: var(--primary-color);">${code}</strong>
                    <p style="margin: 5px 0; font-size: 14px; color: var(--text-light);">${promo.description}</p>
                    <p style="font-size: 13px; color: var(--success);">
                        ${promo.type === 'percent' ? `${promo.discount}% скидка` : `${promo.discount}₽ скидка`}
                    </p>
                </div>
                <button onclick="deletePromoCode('${code}')" style="background: var(--danger); color: white; border: none; padding: 8px 12px; border-radius: 6px; cursor: pointer;">
                    <i class="fas fa-trash"></i>
                </button>
            </div>
        </div>
    `).join('');
}

function addPromoCode() {
    const code = prompt('Введите код промокода (латиница, заглавные):');
    if (!code) return;
    
    const upperCode = code.toUpperCase().trim();
    if (promoCodes[upperCode]) {
        alert('❌ Такой промокод уже существует!');
        return;
    }
    
    const type = confirm('Процентная скидка? (ОК - процент, Отмена - фиксированная сумма)') ? 'percent' : 'fixed';
    const discount = parseInt(prompt(`Введите размер скидки (${type === 'percent' ? '%' : '₽'}):`));
    
    if (!discount || discount <= 0) {
        alert('❌ Неверное значение скидки!');
        return;
    }
    
    const description = prompt('Введите описание промокода:') || 'Специальная скидка';
    
    promoCodes[upperCode] = { discount, type, description };
    localStorage.setItem('promoCodes', JSON.stringify(promoCodes));
    
    renderPromoList();
    alert('✅ Промокод добавлен!');
}

function deletePromoCode(code) {
    if (confirm(`Удалить промокод ${code}?`)) {
        delete promoCodes[code];
        localStorage.setItem('promoCodes', JSON.stringify(promoCodes));
        renderPromoList();
        alert('✅ Промокод удален!');
    }
}

// === УПРАВЛЕНИЕ ОТЗЫВАМИ ===
function loadReviews() {
    const savedReviews = localStorage.getItem('allReviews');
    if (savedReviews) {
        try {
            allReviews = JSON.parse(savedReviews);
        } catch (e) {
            console.error('Ошибка загрузки отзывов:', e);
            allReviews = [];
        }
    }
    // updatePendingReviewsBadge(); // Отключено - отзывы теперь пишут покупатели
}

function saveReviews() {
    localStorage.setItem('allReviews', JSON.stringify(allReviews));
    window.dispatchEvent(new Event('storage'));
}

// Функция отключена - badge отзывов убран из админки
/*
function updatePendingReviewsBadge() {
    const pendingCount = allReviews.filter(r => r.status === 'pending').length;
    const badge = document.getElementById('pendingReviewsBadge');
    if (badge) {
        badge.textContent = pendingCount;
        badge.style.display = pendingCount > 0 ? 'inline-block' : 'none';
    }
}
*/

function filterReviews(status) {
    currentReviewFilter = status;
    
    // Обновляем активную кнопку
    document.querySelectorAll('.reviews-filters .filter-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.status === status);
    });
    
    renderReviews();
}

function renderReviews() {
    const container = document.getElementById('reviewsList');
    
    let filteredReviews = allReviews;
    if (currentReviewFilter !== 'all') {
        filteredReviews = allReviews.filter(r => r.status === currentReviewFilter);
    }
    
    // Сортируем: сначала новые
    filteredReviews.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    if (filteredReviews.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-star" style="font-size: 64px; color: #ddd;"></i>
                <p>Отзывов нет</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = filteredReviews.map(review => {
        const product = products.find(p => p.id === review.productId);
        const productName = product ? product.title : 'Товар удален';
        
        return `
            <div class="review-card ${review.status}">
                <div class="review-header">
                    <div class="review-product">
                        <i class="fas fa-box"></i>
                        <span>${productName}</span>
                    </div>
                    <div class="review-status-badge status-${review.status}">
                        ${review.status === 'pending' ? '⏳ На модерации' : review.status === 'approved' ? '✓ Одобрен' : '✗ Отклонен'}
                    </div>
                </div>
                
                <div class="review-author-info">
                    <div class="review-author">
                        <i class="fas fa-user"></i>
                        <strong>${review.name}</strong>
                    </div>
                    <div class="review-rating">
                        ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}
                    </div>
                    <div class="review-date">
                        <i class="fas fa-clock"></i>
                        ${new Date(review.createdAt).toLocaleString('ru-RU')}
                    </div>
                </div>
                
                <div class="review-text-content">
                    ${review.text}
                </div>
                
                <div class="review-actions">
                    ${review.status === 'pending' ? `
                        <button class="btn-approve" onclick="approveReview('${review.id}')">
                            <i class="fas fa-check"></i> Одобрить
                        </button>
                        <button class="btn-reject" onclick="rejectReview('${review.id}')">
                            <i class="fas fa-times"></i> Отклонить
                        </button>
                    ` : ''}
                    ${review.status === 'approved' ? `
                        <button class="btn-reject" onclick="rejectReview('${review.id}')">
                            <i class="fas fa-ban"></i> Скрыть
                        </button>
                    ` : ''}
                    ${review.status === 'rejected' ? `
                        <button class="btn-approve" onclick="approveReview('${review.id}')">
                            <i class="fas fa-check"></i> Восстановить
                        </button>
                    ` : ''}
                    <button class="btn-delete-review" onclick="deleteReview('${review.id}')">
                        <i class="fas fa-trash"></i> Удалить
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function approveReview(reviewId) {
    const review = allReviews.find(r => r.id === reviewId);
    if (review) {
        review.status = 'approved';
        review.moderatedAt = new Date().toISOString();
        saveReviews();
        renderReviews();
        updatePendingReviewsBadge();
        updateStats();
    }
}

function rejectReview(reviewId) {
    const review = allReviews.find(r => r.id === reviewId);
    if (review) {
        review.status = 'rejected';
        review.moderatedAt = new Date().toISOString();
        saveReviews();
        renderReviews();
        updatePendingReviewsBadge();
    }
}

function deleteReview(reviewId) {
    if (confirm('Удалить этот отзыв навсегда?')) {
        allReviews = allReviews.filter(r => r.id !== reviewId);
        saveReviews();
        renderReviews();
        updateStats();
        alert('✅ Отзыв удален!');
    }
}

// === РЕДАКТОР СТИЛЕЙ ===
function openStyleEditor() {
    document.getElementById('styleEditorModal').classList.add('active');
    loadCurrentStyles();
    initStyleEditorTabs();
    initStyleInputs();
}

function closeStyleEditor() {
    document.getElementById('styleEditorModal').classList.remove('active');
}

function initStyleEditorTabs() {
    document.querySelectorAll('.style-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            const tabName = tab.dataset.tab;
            
            // Переключение активной вкладки
            document.querySelectorAll('.style-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            // Переключение контента
            document.querySelectorAll('.style-tab-content').forEach(c => c.classList.remove('active'));
            document.getElementById(`tab-${tabName}`).classList.add('active');
        });
    });
}

function initStyleInputs() {
    // Обновление превью при изменении цветов
    document.querySelectorAll('input[type="color"]').forEach(input => {
        input.addEventListener('input', updatePreview);
    });
    
    // Обновление значений при изменении range
    const headingSize = document.getElementById('headingSize');
    const textSize = document.getElementById('textSize');
    const borderRadius = document.getElementById('borderRadius');
    const shadowSize = document.getElementById('shadowSize');
    const cardPadding = document.getElementById('cardPadding');
    
    headingSize?.addEventListener('input', (e) => {
        document.getElementById('headingSizeValue').textContent = e.target.value + 'px';
        updatePreview();
    });
    
    textSize?.addEventListener('input', (e) => {
        document.getElementById('textSizeValue').textContent = e.target.value + 'px';
        updatePreview();
    });
    
    borderRadius?.addEventListener('input', (e) => {
        document.getElementById('borderRadiusValue').textContent = e.target.value + 'px';
        updatePreview();
    });
    
    shadowSize?.addEventListener('input', (e) => {
        document.getElementById('shadowSizeValue').textContent = e.target.value + 'px';
        updatePreview();
    });
    
    cardPadding?.addEventListener('input', (e) => {
        document.getElementById('cardPaddingValue').textContent = e.target.value + 'px';
        updatePreview();
    });
    
    document.getElementById('fontFamily')?.addEventListener('change', updatePreview);
}

function loadCurrentStyles() {
    const savedStyles = localStorage.getItem('customStyles');
    if (savedStyles) {
        const styles = JSON.parse(savedStyles);
        
        document.getElementById('primaryColor').value = styles.primaryColor || '#e91e63';
        document.getElementById('secondaryColor').value = styles.secondaryColor || '#3f51b5';
        document.getElementById('textColor').value = styles.textColor || '#333333';
        document.getElementById('bgColor').value = styles.bgColor || '#ffffff';
        document.getElementById('accentColor').value = styles.accentColor || '#667eea';
        
        if (styles.fontFamily) document.getElementById('fontFamily').value = styles.fontFamily;
        if (styles.headingSize) {
            document.getElementById('headingSize').value = styles.headingSize;
            document.getElementById('headingSizeValue').textContent = styles.headingSize + 'px';
        }
        if (styles.textSize) {
            document.getElementById('textSize').value = styles.textSize;
            document.getElementById('textSizeValue').textContent = styles.textSize + 'px';
        }
        if (styles.borderRadius) {
            document.getElementById('borderRadius').value = styles.borderRadius;
            document.getElementById('borderRadiusValue').textContent = styles.borderRadius + 'px';
        }
        if (styles.shadowSize) {
            document.getElementById('shadowSize').value = styles.shadowSize;
            document.getElementById('shadowSizeValue').textContent = styles.shadowSize + 'px';
        }
        if (styles.cardPadding) {
            document.getElementById('cardPadding').value = styles.cardPadding;
            document.getElementById('cardPaddingValue').textContent = styles.cardPadding + 'px';
        }
    }
    
    updatePreview();
}

function updatePreview() {
    const previewCard = document.querySelector('.preview-card');
    const root = document.documentElement;
    
    const primaryColor = document.getElementById('primaryColor').value;
    const textColor = document.getElementById('textColor').value;
    const headingSize = document.getElementById('headingSize').value;
    const textSize = document.getElementById('textSize').value;
    const borderRadius = document.getElementById('borderRadius').value;
    const shadowSize = document.getElementById('shadowSize').value;
    const cardPadding = document.getElementById('cardPadding').value;
    
    root.style.setProperty('--preview-primary-color', primaryColor);
    root.style.setProperty('--preview-text-color', textColor);
    root.style.setProperty('--preview-heading-size', headingSize + 'px');
    root.style.setProperty('--preview-text-size', textSize + 'px');
    root.style.setProperty('--preview-radius', borderRadius + 'px');
    root.style.setProperty('--preview-shadow', shadowSize + 'px');
    root.style.setProperty('--preview-padding', cardPadding + 'px');
}

function saveStyles() {
    const styles = {
        primaryColor: document.getElementById('primaryColor').value,
        secondaryColor: document.getElementById('secondaryColor').value,
        textColor: document.getElementById('textColor').value,
        bgColor: document.getElementById('bgColor').value,
        accentColor: document.getElementById('accentColor').value,
        fontFamily: document.getElementById('fontFamily').value,
        headingSize: document.getElementById('headingSize').value,
        textSize: document.getElementById('textSize').value,
        borderRadius: document.getElementById('borderRadius').value,
        shadowSize: document.getElementById('shadowSize').value,
        cardPadding: document.getElementById('cardPadding').value
    };
    
    localStorage.setItem('customStyles', JSON.stringify(styles));
    applyStylesToShop(styles);
    
    alert('✅ Стили сохранены!\n\nОбновите страницу магазина, чтобы увидеть изменения.');
    closeStyleEditor();
}

function applyStylesToShop(styles) {
    // Создаем CSS строку
    const cssString = `
        :root {
            --primary-color: ${styles.primaryColor} !important;
            --secondary-color: ${styles.secondaryColor} !important;
            --text-color: ${styles.textColor} !important;
            --accent-color: ${styles.accentColor} !important;
        }
        
        body {
            font-family: ${styles.fontFamily} !important;
            font-size: ${styles.textSize}px !important;
            background-color: ${styles.bgColor} !important;
        }
        
        h1, h2, h3 {
            font-size: ${styles.headingSize}px !important;
        }
        
        .product-card, .modal-content, .filter-block {
            border-radius: ${styles.borderRadius}px !important;
            padding: ${styles.cardPadding}px !important;
            box-shadow: 0 ${styles.shadowSize}px ${parseInt(styles.shadowSize) * 2}px rgba(0,0,0,0.1) !important;
        }
        
        .btn-primary, .btn-cart {
            background: ${styles.primaryColor} !important;
        }
    `;
    
    localStorage.setItem('customStylesCSS', cssString);
}

function resetStyles() {
    if (confirm('Сбросить все настройки стилей к значениям по умолчанию?')) {
        localStorage.removeItem('customStyles');
        localStorage.removeItem('customStylesCSS');
        
        document.getElementById('primaryColor').value = '#e91e63';
        document.getElementById('secondaryColor').value = '#3f51b5';
        document.getElementById('textColor').value = '#333333';
        document.getElementById('bgColor').value = '#ffffff';
        document.getElementById('accentColor').value = '#667eea';
        document.getElementById('fontFamily').value = "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif";
        document.getElementById('headingSize').value = '28';
        document.getElementById('textSize').value = '14';
        document.getElementById('borderRadius').value = '12';
        document.getElementById('shadowSize').value = '8';
        document.getElementById('cardPadding').value = '20';
        
        document.getElementById('headingSizeValue').textContent = '28px';
        document.getElementById('textSizeValue').textContent = '14px';
        document.getElementById('borderRadiusValue').textContent = '12px';
        document.getElementById('shadowSizeValue').textContent = '8px';
        document.getElementById('cardPaddingValue').textContent = '20px';
        
        updatePreview();
        
        alert('✅ Стили сброшены!');
    }
}

// Применение сохраненных стилей при загрузке магазина
window.applyCustomStyles = function() {
    const customCSS = localStorage.getItem('customStylesCSS');
    if (customCSS) {
        const styleElement = document.createElement('style');
        styleElement.id = 'custom-shop-styles';
        styleElement.textContent = customCSS;
        document.head.appendChild(styleElement);
    }
};
