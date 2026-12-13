// Posts the "who plays today?" poll to the Voting topic of the Telegram group.
// Only the logged-in admin (matched by email) may call it. The bot token never leaves Netlify.
//
// Netlify environment variables used:
//   TELEGRAM_BOT_TOKEN        (secret)  bot token from BotFather
//   TELEGRAM_CHAT_ID                    group id, e.g. -100...
//   TELEGRAM_POLL_THREAD_ID             number of the Voting topic
//   ADMIN_EMAIL                         the admin's login email

// Public web key of the Firebase project (the same one that is already in index.html)
const FIREBASE_API_KEY = 'AIzaSyAnl2eDvVhtOW7OpqPY_6OB9tx83qEl2f0';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_POLL_THREAD_ID, ADMIN_EMAIL } = process.env;
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID || !ADMIN_EMAIL) {
    return json(500, { error: 'Server is not configured: a Netlify environment variable is missing' });
  }
  const thread = Number(TELEGRAM_POLL_THREAD_ID);
  if (!TELEGRAM_POLL_THREAD_ID || !Number.isInteger(thread) || thread < 1) {
    return json(500, { error: 'Server is not configured: TELEGRAM_POLL_THREAD_ID is missing or not a number' });
  }

  let payload;
  try { payload = JSON.parse(event.body || '{}'); }
  catch (e) { return json(400, { error: 'Bad request' }); }

  const idToken = payload.idToken;
  const question = typeof payload.question === 'string' ? payload.question.replace(/\s+/g, ' ').trim() : '';
  if (!idToken || !question) return json(400, { error: 'Missing login token or poll text' });
  if (question.length > 300) return json(400, { error: 'Poll text is too long (max 300 characters)' });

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
    return json(403, { error: 'Only the admin can create polls' });
  }

  // 2. Create the poll: options + and -, names visible, one answer, voting can be changed
  const body = {
    chat_id: TELEGRAM_CHAT_ID,
    message_thread_id: thread,
    question,
    options: [{ text: '+' }, { text: '-' }],
    is_anonymous: false,
    allows_multiple_answers: false,
    allows_revoting: true
  };
  try {
    const r = await fetch('https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/sendPoll', {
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

