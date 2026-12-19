// One-time setup: connects the bot to the webhook and registers the /start_vote command.
// Admin only (matched by email). Env variables used: TELEGRAM_BOT_TOKEN, ADMIN_EMAIL
const crypto = require('crypto');
const FIREBASE_API_KEY = 'AIzaSyAnl2eDvVhtOW7OpqPY_6OB9tx83qEl2f0'; // public web key, same as in index.html

const secretFor = token => crypto.createHmac('sha256', token).update('telegram-webhook').digest('hex');
const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const { TELEGRAM_BOT_TOKEN, ADMIN_EMAIL } = process.env;
  if (!TELEGRAM_BOT_TOKEN || !ADMIN_EMAIL) return json(500, { error: 'Server is not configured: a Netlify environment variable is missing' });

  let payload;
  try { payload = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Bad request' }); }
  if (!payload.idToken) return json(400, { error: 'Missing login token' });

  let email = '';
  try {
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: payload.idToken })
    });
    const d = await r.json();
    email = (d.users && d.users[0] && d.users[0].email) || '';
  } catch (e) { return json(502, { error: 'Could not verify the login' }); }
  if (!email || email.toLowerCase() !== ADMIN_EMAIL.trim().toLowerCase()) return json(403, { error: 'Only the admin can do this' });

  const api = 'https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/';
  const tg = async (method, body) => (await fetch(api + method, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const scope = { type: 'all_group_chats' };

  try {
    if (payload.action === 'remove') {
      const w = await tg('deleteWebhook', {});
      const c = await tg('deleteMyCommands', { scope });
      return json(200, { ok: !!(w.ok && c.ok), webhook: w.ok ? 'ok' : w.description, commands: c.ok ? 'ok' : c.description });
    }
    const host = event.headers['x-forwarded-host'] || event.headers.host;
    const url = 'https://' + host + '/.netlify/functions/telegram-webhook';
    const w = await tg('setWebhook', { url, secret_token: secretFor(TELEGRAM_BOT_TOKEN), allowed_updates: ['message'], drop_pending_updates: true });
    const c = await tg('setMyCommands', {
      commands: [{ command: 'start_vote', description: 'Почати голосування на гру (після команди впишіть заголовок, наприклад: /start_vote Сьогодні 5 на 5 20:30)' }],
      scope
    });
    return json(200, { ok: !!(w.ok && c.ok), webhook: w.ok ? 'ok' : w.description, commands: c.ok ? 'ok' : c.description, url });
  } catch (e) { return json(502, { error: 'Could not reach Telegram' }); }
};
