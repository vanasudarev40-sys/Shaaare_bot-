require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const axios = require('axios');

const app = express();
app.use(cors());
// capture raw body for webhook signature verification
app.use(bodyParser.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));

// Serve static frontend from current directory (this file is inside MINI.APP/SHOP)
app.use(express.static(path.join(__dirname)));

// Simple request logger to help debug missing routes (prints method and path)
app.use((req, res, next) => {
  try { console.log('[REQ]', req.method, req.path); } catch (e) {}
  next();
});

// Root route: serve index.html
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Return URL landing page after payment (shown when YooKassa redirects back)
app.get('/success', (req, res) => {
    const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Спасибо за оплату</title>
    <style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0}.card{background:#111827;padding:24px 28px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.45);max-width:640px}.card h1{font-size:22px;margin:0 0 10px}.muted{color:#94a3b8;margin:8px 0 18px}.btn{display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:10px 14px;border-radius:8px}.btn:hover{background:#4338ca}.btn-secondary{background:#10b981;margin-left:12px}</style>
    <script>
      // Автоматический возврат в магазин через 2 секунды
      (function(){
        var toLocal = 'http://localhost:3000/';
        var sameHost = '/';
        setTimeout(function(){
          try {
            // Если мы уже на localhost, остаёмся на текущем хосте
            if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
              location.href = sameHost;
            } else {
              // Иначе отправляем в локальный магазин, чтобы вернуть localStorage и товары
              location.href = toLocal;
            }
          } catch(e) {}
        }, 2000);
      })();
    </script>
    </head><body><div class="card"><h1>Оплата завершена</h1><p class="muted">Спасибо! Платёж получен.</p><p class="muted">Важно: если вы попали сюда через внешний домен (ngrok), локальные данные браузера (например товары, сохранённые в localStorage) могут не отображаться на этом домене. Чтобы вернуться в вашу локальную сессию с сохранёнными товарами, используйте ссылку «Вернуться в локальный магазин».</p><div style="display:flex;gap:10px;margin-top:8px;"><a class="btn" href="/">Вернуться в магазин (текущий хост)</a><a class="btn btn-secondary" href="http://localhost:3000/">Вернуться в локальный магазин (http://localhost:3000)</a></div></div></body></html>`;
      res.status(200).send(html);
});

// Поддержка двух схем названий переменных окружения (альтернативы YOOKASSA_*)
const SHOP_ID = process.env.SHOP_ID || process.env.YOOKASSA_SHOP_ID;
const API_KEY = process.env.API_KEY || process.env.YOOKASSA_SECRET_KEY;
const RETURN_URL = process.env.RETURN_URL || process.env.YOOKASSA_RETURN_URL || 'http://localhost:3000/success';
const TAX_SYSTEM_CODE = Number(process.env.TAX_SYSTEM_CODE || process.env.YOOKASSA_TAX_SYSTEM_CODE || 2); // default USN (income)
const DEFAULT_VAT_CODE = Number(process.env.VAT_CODE || process.env.YOOKASSA_VAT_CODE || 5); // default no VAT

if (!SHOP_ID || !API_KEY) {
  console.error('Missing SHOP_ID or API_KEY in environment. Payment creation will fail.');
}
if (!/^https:\/\//i.test(RETURN_URL)) {
  console.warn('RETURN_URL is not HTTPS. YooKassa requires HTTPS for redirect in production. Current:', RETURN_URL);
}

// Create payment endpoint using direct YooKassa REST API via axios
app.post('/create-payment', async (req, res) => {
  try {
    const { amount, description, orderId, items = [], customer = {} } = req.body || {};
    const value = Number(amount || 0);
    if (!value || value <= 0) {
      return res.status(400).json({ error: 'Invalid amount' });
    }

    // Credentials pre-check: avoid attempting call if missing
    if (!SHOP_ID || !API_KEY) {
      return res.status(400).json({ error: 'YooKassa credentials missing', hint: 'Set SHOP_ID and API_KEY in .env' });
    }

    // Build receipt as required when fiscalization is enabled
    const receiptItems = Array.isArray(items) ? items.map((it) => {
      const qty = Number(it.quantity || 1);
      const price = Number(it.price || 0);
      return {
        description: String(it.title || it.name || 'Товар'),
        quantity: qty,
        amount: { value: price.toFixed(2), currency: 'RUB' },
        vat_code: Number(it.vat_code || DEFAULT_VAT_CODE),
        payment_subject: 'commodity',
        payment_mode: 'full_payment'
      };
    }) : [];

    const receipt = {
      tax_system_code: TAX_SYSTEM_CODE,
      customer: {
        full_name: String(customer.name || ''),
        email: customer.email || undefined,
        phone: customer.phone || undefined,
      },
      items: receiptItems
    };

    const payload = {
      amount: { value: value.toFixed(2), currency: 'RUB' },
      capture: true,
      description: description || `Оплата заказа ${orderId || ''}`,
      confirmation: {
        type: 'redirect',
        return_url: RETURN_URL,
      },
      receipt,
      metadata: { orderId: orderId || '' }
    };

    const response = await axios.post('https://api.yookassa.ru/v3/payments', payload, {
      auth: { username: SHOP_ID || '', password: API_KEY || '' },
      headers: {
        'Content-Type': 'application/json',
        'Idempotence-Key': orderId || (`ord-${Date.now()}`)
      },
      timeout: 15000
    });

    const payment = response.data;
    const url = payment?.confirmation?.confirmation_url;
    if (!url) return res.status(500).json({ error: 'No confirmation URL returned', payment });

    // NOTE: Do NOT persist pending orders here. Recording orders should only happen
    // after payment is confirmed (webhook). Persisting a minimal record here caused
    // unpaid orders to appear in both admin and user histories if the user abandoned
    // the payment flow. The webhook endpoint (`/webhook`) will create/update orders
    // when payment status becomes `succeeded` or `canceled`.

    res.json({ url, id: payment.id, status: payment.status, raw: payment });
  } catch (err) {
    const status = err?.response?.status;
    const respData = err?.response?.data;
    const headers = err?.response?.headers;
    console.error('create-payment error status:', status);
    console.error('create-payment error data:', respData);
    console.error('create-payment error headers:', headers);
    const detail = respData || { message: err.message };
    // Map common errors to clearer client messages
    if (!SHOP_ID || !API_KEY) {
      return res.status(400).json({ error: 'YooKassa credentials missing', detail: 'Provide SHOP_ID/API_KEY in .env', status });
    }
    if (status === 401 || status === 403) {
      return res.status(401).json({ error: 'Unauthorized to YooKassa', hint: 'Check SHOP_ID/API_KEY', detail });
    }
    if (status === 400) {
      return res.status(400).json({ error: 'Invalid payment payload', detail });
    }
    res.status(502).json({ error: 'Payment creation failed', status: status || 502, detail });
  }
});

// Simple JSON orders storage (for demo). In production use a real DB.
const ORDERS_FILE = path.join(__dirname, 'orders.json');
// Simple JSON products storage
const PRODUCTS_FILE = path.join(__dirname, 'products.json');
const PROFILE_FILE = path.join(__dirname, 'profile.json');

// Reviews storage
const REVIEWS_FILE = path.join(__dirname, 'reviews.json');

function readReviews() {
  try {
    if (!fs.existsSync(REVIEWS_FILE)) return {};
    const raw = fs.readFileSync(REVIEWS_FILE, 'utf8');
    return JSON.parse(raw || '{}');
  } catch (err) { console.warn('readReviews error', err); return {}; }
}

function writeReviews(obj) {
  try { fs.writeFileSync(REVIEWS_FILE, JSON.stringify(obj, null, 2), 'utf8'); }
  catch (err) { console.error('writeReviews error', err); }
}

function readOrders() {
  try {
    if (!fs.existsSync(ORDERS_FILE)) return [];
    const raw = fs.readFileSync(ORDERS_FILE, 'utf8');
    return JSON.parse(raw || '[]');
  } catch (err) {
    console.warn('readOrders error', err);
    return [];
  }
}

function writeOrders(list) {
  try {
    fs.writeFileSync(ORDERS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (err) {
    console.error('writeOrders error', err);
  }
}

function readProducts() {
  try {
    if (!fs.existsSync(PRODUCTS_FILE)) return [];
    const raw = fs.readFileSync(PRODUCTS_FILE, 'utf8');
    return JSON.parse(raw || '[]');
  } catch (err) {
    console.warn('readProducts error', err);
    return [];
  }
}

function writeProducts(list) {
  try {
    fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (err) {
    console.error('writeProducts error', err);
  }
}

function readProfile() {
  try {
    if (!fs.existsSync(PROFILE_FILE)) return { name: '', surname: '', phone: '', addresses: [] };
    const raw = fs.readFileSync(PROFILE_FILE, 'utf8');
    const p = JSON.parse(raw || '{}');
    // Support legacy single `name` field containing full name: try to split into name/surname
    let name = p.name || '';
    let surname = p.surname || '';
    if (!surname && name && String(name).trim().includes(' ')) {
      const parts = String(name).trim().split(/\s+/);
      if (parts.length >= 2) {
        surname = parts.pop();
        name = parts.join(' ');
      }
    }
    return { name: name || '', surname: surname || '', phone: p.phone || '', addresses: Array.isArray(p.addresses) ? p.addresses : [] };
  } catch (err) { return { name: '', surname: '', phone: '', addresses: [] }; }
}

function writeProfile(p) {
  try { fs.writeFileSync(PROFILE_FILE, JSON.stringify({ name: p.name||'', surname: p.surname||'', phone: p.phone||'', addresses: Array.isArray(p.addresses)?p.addresses:[] }, null, 2), 'utf8'); }
  catch (err) { console.error('writeProfile error', err); }
}

// Webhook endpoint for YooKassa notifications with signature verification
app.post('/webhook', async (req, res) => {
  try {
    const signatureHeader = req.get('X-Request-Signature-SHA256') || req.get('x-request-signature-sha256');
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));

    // Verify signature if API_KEY (secret) is present
    if (API_KEY) {
      const hmac = crypto.createHmac('sha256', API_KEY).update(raw).digest();
      const sigBase64 = hmac.toString('base64');
      const sigHex = hmac.toString('hex');

      if (!signatureHeader || (signatureHeader !== sigBase64 && signatureHeader !== sigHex)) {
        console.warn('Webhook signature mismatch', { signatureHeader, sigBase64, sigHex });
        return res.status(400).json({ error: 'Invalid signature' });
      }
    }

    const event = req.body || {};
    const evt = event?.event || event?.type;
    const obj = event?.object || {};

    // Handle payment succeeded / canceled events
    if (evt === 'payment.succeeded' || obj?.status === 'succeeded') {
      console.log('Payment succeeded webhook:', obj?.id);
      const orders = readOrders();
      // Try to find by payment id
      const idx = orders.findIndex(o => (o.payment && o.payment.id) === obj?.id || o.payment?.id === obj?.id || o.id === (obj?.metadata && obj.metadata.orderId));
      if (idx !== -1) {
        orders[idx].payment = orders[idx].payment || {};
        orders[idx].payment.status = 'succeeded';
        orders[idx].payment.id = obj.id;
        orders[idx].updatedAt = Date.now();
        writeOrders(orders);
      } else {
        // create a minimal record if not found
        orders.unshift({ id: obj?.id || ('pay-' + Date.now()), payment: { id: obj?.id, status: 'succeeded' }, raw: obj, createdAt: Date.now() });
        writeOrders(orders);
      }
    }

    if (evt === 'payment.canceled' || obj?.status === 'canceled') {
      console.log('Payment canceled webhook:', obj?.id);
      const orders = readOrders();
      const idx = orders.findIndex(o => (o.payment && o.payment.id) === obj?.id || o.id === (obj?.metadata && obj.metadata.orderId));
      if (idx !== -1) {
        orders[idx].payment = orders[idx].payment || {};
        orders[idx].payment.status = 'canceled';
        orders[idx].updatedAt = Date.now();
        writeOrders(orders);
      }
    }

    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('webhook error:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// Products API: list and upsert (demo; no auth)
// Lightweight endpoint to inspect stored orders (moved out of /success handler)
app.get('/orders', (req, res) => {
  try {
    res.json(readOrders());
  } catch (e) {
    res.status(500).json({ error: 'failed to read orders' });
  }
});
// Admin: clear all orders (for demo/local use)
app.post('/admin/clear-orders', (req, res) => {
  try {
    writeOrders([]);
    res.json({ ok: true });
  } catch (e) {
    console.error('clear-orders failed', e);
    res.status(500).json({ error: 'failed to clear orders' });
  }
});

// Admin: delete specific order by id
app.post('/admin/delete-order', (req, res) => {
  try {
    const id = req.body && req.body.id;
    if (!id) return res.status(400).json({ error: 'id required' });
    const orders = readOrders();
    const idx = orders.findIndex(o => String(o.id) === String(id));
    if (idx === -1) return res.status(404).json({ error: 'order not found' });
    orders.splice(idx, 1);
    writeOrders(orders);
    res.json({ ok: true });
  } catch (e) {
    console.error('delete-order failed', e);
    res.status(500).json({ error: 'failed to delete order' });
  }
});
// Admin: mark specific order as delivered (succeeded)
app.post('/admin/mark-delivered', (req, res) => {
  try {
    const id = req.body && req.body.id;
    if (!id) return res.status(400).json({ error: 'id required' });
    const orders = readOrders();
    const idx = orders.findIndex(o => String(o.id) === String(id));
    if (idx === -1) return res.status(404).json({ error: 'order not found' });
    orders[idx].payment = orders[idx].payment || {};
    orders[idx].payment.status = 'succeeded';
    orders[idx].updatedAt = Date.now();
    writeOrders(orders);
    res.json({ ok: true });
  } catch (e) {
    console.error('mark-delivered failed', e);
    res.status(500).json({ error: 'failed to mark delivered' });
  }
});
// Debug helper: create a local test order (useful when webhook is not available)
app.post('/debug/create-order', (req, res) => {
  try {
    const body = req.body || {};
    const id = body.id || ('test-' + Date.now());
    const items = Array.isArray(body.items) ? body.items : (body.items ? [body.items] : []);
    const total = Number(body.total || (body.totals && body.totals.total) || 0);
    const customer = body.customer || {};
    const status = body.status || 'succeeded';
    const orders = readOrders();
    const order = {
      id,
      createdAt: Date.now(),
      items,
      totals: { total },
      customer,
      payment: { id: 'debug-' + id, status }
    };
    orders.unshift(order);
    writeOrders(orders);
    res.json(order);
  } catch (e) {
    console.error('debug/create-order failed', e);
    res.status(500).json({ error: 'failed to create debug order' });
  }
});
app.get('/products', (req, res) => {
  try {
    res.json(readProducts());
  } catch (err) {
    res.status(500).json({ error: 'failed to read products' });
  }
});

app.post('/products', (req, res) => {
  try {
    const incoming = req.body;
    if (!incoming || (typeof incoming !== 'object')) {
      return res.status(400).json({ error: 'invalid payload' });
    }
    const list = Array.isArray(incoming) ? incoming : (incoming.items || []);
    if (!Array.isArray(list)) {
      return res.status(400).json({ error: 'items must be array' });
    }
    // Preserve incoming product objects (keep fields like `sizes`, `colors`, `images` etc.)
    // Ensure each item has an `id` so reads remain stable.
    const normalized = list.map((p) => {
      const obj = Object.assign({}, p || {});
      if (!obj.id) obj.id = String(Date.now() + Math.floor(Math.random() * 1000000));
      return obj;
    });
    writeProducts(normalized);
    res.json({ ok: true, count: normalized.length });
  } catch (err) {
    console.error('POST /products error', err);
    res.status(500).json({ error: 'failed to write products' });
  }
});

// Profile API
app.get('/profile', (req, res) => {
  try { res.json(readProfile()); } catch (e) { res.status(500).json({ error: 'failed to read profile' }); }
});
app.post('/profile', (req, res) => {
  try { writeProfile(req.body || {}); res.json({ ok: true }); } catch (e) { res.status(500).json({ error: 'failed to write profile' }); }
});

// Reviews endpoints: GET all reviews (grouped by productId) and POST single review
app.get('/reviews', (req, res) => {
  try { res.json(readReviews()); } catch (e) { res.status(500).json({ error: 'failed to read reviews' }); }
});

app.post('/reviews', (req, res) => {
  try {
    const body = req.body || {};
    const productId = String(body.productId || body.product || '');
    const review = body.review || body;
    if (!productId) return res.status(400).json({ error: 'productId required' });
    const all = readReviews();
    all[productId] = all[productId] || [];
    // normalize review record
    const rec = {
      name: review.name || 'Покупатель',
      text: review.text || review.comment || '',
      photos: Array.isArray(review.photos) ? review.photos : (review.photos ? [review.photos] : []),
      time: review.time || Date.now()
    };
    all[productId].unshift(rec);
    writeReviews(all);
    res.json({ ok: true, review: rec });
  } catch (err) { console.error('POST /reviews error', err); res.status(500).json({ error: 'failed to save review' }); }
});

const PORT = process.env.PORT || 3000;
// Bind explicitly to 0.0.0.0 so external tools (ngrok) and other hosts can connect reliably
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} (bound to ${HOST})`);
  // Print a simple list of registered routes to help debugging
  try {
    const routes = [];
    app._router.stack.forEach((middleware) => {
      if (middleware.route) {
        const methods = Object.keys(middleware.route.methods).join(',').toUpperCase();
        routes.push(`${methods} ${middleware.route.path}`);
      } else if (middleware.name === 'router' && middleware.handle && middleware.handle.stack) {
        middleware.handle.stack.forEach((handler) => {
          if (handler.route) {
            const methods = Object.keys(handler.route.methods).join(',').toUpperCase();
            routes.push(`${methods} ${handler.route.path}`);
          }
        });
      }
    });
    console.log('Registered routes:\n' + routes.join('\n'));
  } catch (e) { /* ignore */ }
});
