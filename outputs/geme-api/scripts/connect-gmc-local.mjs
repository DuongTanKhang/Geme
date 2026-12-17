// One-time, loopback-only OAuth setup. Credentials and tokens are never printed.
import { createServer } from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [clientFile, envPath, linkPath] = process.argv.slice(2);
if (!clientFile || !envPath || !linkPath) throw new Error('Usage: node connect-gmc-local.mjs CLIENT_JSON PRIVATE_ENV AUTH_LINK_FILE');
const config = JSON.parse(await readFile(resolve(clientFile), 'utf8'));
const client = config.installed;
if (!client?.client_id || !client.client_secret) throw new Error('Expected Desktop OAuth client JSON.');
const state = randomBytes(32).toString('base64url');
const verifier = randomBytes(48).toString('base64url');
let consumed = false;
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const callback = new URL(req.url || '/', redirect);
  if (callback.pathname !== '/oauth/callback') { res.writeHead(404); res.end('Not found'); return; }
  const returned = callback.searchParams.get('state') || '';
  if (consumed || returned.length !== state.length || !timingSafeEqual(Buffer.from(returned), Buffer.from(state))) { res.writeHead(400); res.end('Invalid or expired OAuth state.'); return; }
  consumed = true;
  try {
    if (callback.searchParams.has('error')) throw new Error('GOOGLE_CONSENT_DECLINED');
    const code = callback.searchParams.get('code');
    if (!code) throw new Error('MISSING_CODE');
    const response = await fetch('https://oauth2.googleapis.com/token', { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:new URLSearchParams({client_id:client.client_id, client_secret:client.client_secret, code, code_verifier:verifier, redirect_uri:redirect, grant_type:'authorization_code'}), signal:AbortSignal.timeout(20000) });
    const token = await response.json();
    if (!response.ok || !token.refresh_token || !String(token.scope || '').split(' ').includes('https://www.googleapis.com/auth/content')) throw new Error('TOKEN_EXCHANGE_OR_SCOPE_FAILED');
    let existing = '';
    try { existing = await readFile(resolve(envPath), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const values = { GOOGLE_OAUTH_CLIENT_ID:client.client_id, GOOGLE_OAUTH_CLIENT_SECRET:client.client_secret, GMC_REFRESH_TOKEN:token.refresh_token, GMC_MERCHANT_ID:'5924765387', GMC_MUTATIONS_ENABLED:'false', GMC_SENSITIVE_OPERATIONS_ENABLED:'false' };
    for (const [key, value] of Object.entries(values)) {
      if (/[\r\n]/.test(value)) throw new Error('INVALID_ENV_VALUE');
      const line = `${key}=${value}`;
      const expression = new RegExp(`^${key}=.*$`, 'm');
      existing = expression.test(existing) ? existing.replace(expression, line) : `${existing.replace(/\s*$/, '')}\n${line}\n`;
    }
    await writeFile(resolve(envPath), existing, {mode:0o600});
    res.end('<html lang="vi"><meta charset="utf-8"><title>GEME đã kết nối GMC</title><body style="font:18px system-ui;padding:48px;color:#145447"><h1>Đã kết nối Google Merchant Center</h1><p>GEME đã lưu khóa an toàn trên máy local. Bạn có thể đóng tab này.</p></body></html>');
    console.log('GMC_OAUTH_SAVED: client ID, client secret, refresh token and Merchant ID saved in private env.');
  } catch (error) { res.writeHead(400); res.end('GEME chưa hoàn tất kết nối. Vui lòng bắt đầu lại.'); console.error('GMC_OAUTH_FAILED:', /^[A-Z_]+$/.test(error.message) ? error.message : 'REQUEST_FAILED'); process.exitCode=1; }
  finally { server.close(); clearTimeout(expiry); }
});
await new Promise((ok, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ok); });
const redirect = `http://127.0.0.1:${server.address().port}/oauth/callback`;
const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
url.search = new URLSearchParams({client_id:client.client_id, redirect_uri:redirect, response_type:'code', scope:'https://www.googleapis.com/auth/content', state, code_challenge:createHash('sha256').update(verifier).digest('base64url'), code_challenge_method:'S256', access_type:'offline', prompt:'consent', login_hint:'geme.support@gmail.com'}).toString();
await writeFile(resolve(linkPath),url.toString(),{mode:0o600});
console.log('GMC_OAUTH_READY: authorization link stored locally; waiting up to 15 minutes.');
const expiry = setTimeout(() => { console.log('GMC_OAUTH_EXPIRED'); server.close(); process.exitCode=1; },15*60*1000);
