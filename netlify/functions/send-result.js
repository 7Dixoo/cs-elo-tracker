// Posts a message to the Telegram group: text only, or map screenshots (photo / album) with the text as caption.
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
  const imgs = Array.isArray(payload.images)
    ? payload.images.filter(x => typeof x === 'string' && x.length > 0)
    : [];
  if (imgs.length > 10) return json(400, { error: 'Too many images (max 10)' });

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

  // 2. Send to Telegram
  const api = 'https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/';
  const thread = (TELEGRAM_THREAD_ID && TELEGRAM_THREAD_ID.trim()) ? String(Number(TELEGRAM_THREAD_ID)) : null;
  const failure = d => json(502, { error: 'Telegram: ' + ((d && d.description) || 'unknown error') });

  const sendText = async () => {
    const body = { chat_id: TELEGRAM_CHAT_ID, text };
    if (thread) body.message_thread_id = Number(thread);
    const r = await fetch(api + 'sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return r.json();
  };

  try {
    // No images: plain text message
    if (imgs.length === 0) {
      const d = await sendText();
      return d.ok ? json(200, { ok: true }) : failure(d);
    }

    // Images: one photo, or an album (one photo per map). The text goes in the caption (limit 1024 characters).
    const captionFits = text.length <= 1024;
    const blob = i => new Blob([Buffer.from(imgs[i], 'base64')], { type: 'image/png' });
    const form = new FormData();
    form.append('chat_id', TELEGRAM_CHAT_ID);
    if (thread) form.append('message_thread_id', thread);

    let d;
    if (imgs.length === 1) {
      form.append('photo', blob(0), 'map1.png');
      if (captionFits) form.append('caption', text);
      d = await (await fetch(api + 'sendPhoto', { method: 'POST', body: form })).json();
    } else {
      const media = imgs.map((_, i) => {
        const item = { type: 'photo', media: 'attach://img' + i };
        if (i === 0 && captionFits) item.caption = text;
        return item;
      });
      form.append('media', JSON.stringify(media));
      imgs.forEach((_, i) => form.append('img' + i, blob(i), 'map' + (i + 1) + '.png'));
      d = await (await fetch(api + 'sendMediaGroup', { method: 'POST', body: form })).json();
    }
    if (!d.ok) return failure(d);

    // Text too long for a caption: send it as a separate message after the images
    if (!captionFits) {
      const t = await sendText();
      if (!t.ok) return failure(t);
    }
    return json(200, { ok: true });
  } catch (e) {
    return json(502, { error: 'Could not reach Telegram' });
  }
};
