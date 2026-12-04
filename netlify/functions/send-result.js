// Posts a text message to the Telegram group.
// Only the logged-in admin (matched by email) may call it. The bot token never leaves Netlify.
//
// Netlify environment variables used:
//   TELEGRAM_BOT_TOKEN   (secret)  bot token from BotFather
//   TELEGRAM_CHAT_ID               group id, e.g. -100...
//   TELEGRAM_THREAD_ID   (optional) topic number; leave empty to post in General
//   ADMIN_EMAIL                    the admin's login email

// Public web key of the Firebase project (the same one that is already in index.html)
const FIREBASE_API_KEY = 'AIzaSyAnl2eDvVhtOW7OpqPY_6OB9tx83qEl2f0';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_THREAD_ID, ADMIN_EMAIL } = process.env;
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID || !ADMIN_EMAIL) {
    return json(500, { error: 'Server is not configured: a Netlify environment variable is missing' });
  }

  let payload;
  try { payload = JSON.parse(event.body || '{}'); }
  catch (e) { return json(400, { error: 'Bad request' }); }

  const { idToken, text } = payload;
  if (!idToken || typeof text !== 'string' || !text.trim()) {
    return json(400, { error: 'Missing login token or text' });
  }
  if (text.length > 4000) return json(400, { error: 'Text is too long' });

  // 1. Make sure the caller is the logged-in admin
  let email = '';
  try {
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken })
    });
    const d = await r.json();
    email = (d.users && d.users[0] && d.users[0].email) || '';
  } catch (e) {
    return json(502, { error: 'Could not verify the login' });
  }
  if (!email || email.toLowerCase() !== ADMIN_EMAIL.trim().toLowerCase()) {
    return json(403, { error: 'Only the admin can send results' });
  }

  // 2. Send to Telegram (plain text)
  const body = { chat_id: TELEGRAM_CHAT_ID, text };
  if (TELEGRAM_THREAD_ID && TELEGRAM_THREAD_ID.trim()) body.message_thread_id = Number(TELEGRAM_THREAD_ID);

  try {
    const r = await fetch('https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const d = await r.json();
    if (!d.ok) return json(502, { error: 'Telegram: ' + (d.description || 'unknown error') });
    return json(200, { ok: true });
  } catch (e) {
    return json(502, { error: 'Could not reach Telegram' });
  }
};
