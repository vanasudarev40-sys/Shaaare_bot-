# Testing payments with ngrok (local dev)

Steps to test the full payment -> redirect -> webhook flow locally using `ngrok`:

1. Start your Node server (from `MINI.APP/SHOP`):

```powershell
node server.js
```

2. Start ngrok to expose port 3000 (or the port your server uses):

```powershell
ngrok http 3000
```

3. Copy the HTTPS Forwarding URL shown by ngrok (e.g. `https://abcd-1234.ngrok.io`).

4. Update your environment variables (.env) for `RETURN_URL` so YooKassa returns to your exposed URL, for example:

```
RETURN_URL=https://abcd-1234.ngrok.io/success
```

5. Restart the Node server so `RETURN_URL` is picked up from env.

6. Run a payment in the UI (checkout). YooKassa will redirect to the `RETURN_URL` and will also POST to `/webhook` on your ngrok URL if configured on YooKassa side.

7. Watch server logs for `/webhook` requests and check `orders.json` to see updated payment status.

Notes:
- Keep ngrok running during the test; if you restart ngrok you must update `RETURN_URL` and possibly reconfigure webhooks.
- If the webhook signature fails, check `API_KEY` used by the server and YooKassa webhook secret.

If you want, I can add a small CLI script to automatically inject the ngrok URL into `.env` and restart the server.
