// Receives messages from Telegram (webhook). Reacts to /start_vote in the group:
// creates the same "who plays?" poll as the button in the app, in the Voting topic.
//
// Netlify environment variables used (all already set):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_POLL_THREAD_ID
const crypto = require('crypto');

const DEFAULT_QUESTION = '5 на 5 сьогодні? 20:30 UA';
// Secret that Telegram sends with every request; derived from the bot token, so no extra variable is needed
const secretFor = token => crypto.createHmac('sha256', token).update('telegram-webhook').digest('hex');
const done = (statusCode = 200) => ({ statusCode, body: 'ok' });

exports.handler = async (event) => {
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_POLL_THREAD_ID } = process.env;
  if (event.httpMethod !== 'POST' || !TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return done(500);

  // Only Telegram knows this secret
  const sent = (event.headers || {})['x-telegram-bot-api-secret-token'];
  if (sent !== secretFor(TELEGRAM_BOT_TOKEN)) return done(403);

  let update;
  try { update = JSON.parse(event.body || '{}'); } catch (e) { return done(); }
  const msg = update.message;
  if (!msg || typeof msg.text !== 'string') return done();
  if (String(msg.chat && msg.chat.id) !== String(TELEGRAM_CHAT_ID)) return done(); // other chats are ignored

  const m = msg.text.match(/^\/start_vote(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (!m) return done();

  const question = (m[1] || '').replace(/\s+/g, ' ').trim() || DEFAULT_QUESTION;
  const fromThread = msg.is_topic_message ? msg.message_thread_id : undefined;
  const api = 'https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/';
  const call = async (method, body) => {
    const r = await fetch(api + method, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.json();
  };
  const say = async text => {
    const body = { chat_id: TELEGRAM_CHAT_ID, text };
    if (fromThread) body.message_thread_id = fromThread;
    try { await call('sendMessage', body); } catch (e) {}
  };

  try {
    if (question.length > 300) { await say('Заголовок занадто довгий (' + question.length + ' символів, максимум 300).'); return done(); }
    const pollThread = Number(TELEGRAM_POLL_THREAD_ID);
    if (!Number.isInteger(pollThread) || pollThread < 1) { await say('Бот не налаштований: немає номера теми Voting.'); return done(); }

    const poll = await call('sendPoll', {
      chat_id: TELEGRAM_CHAT_ID,
      message_thread_id: pollThread,
      question,
      options: [{ text: '+' }, { text: '-' }],
      is_anonymous: false,
      allows_multiple_answers: false,
      allows_revoting: true
    });
    if (!poll.ok) { await say('Не вдалося створити голосування: ' + (poll.description || 'невідома помилка')); return done(); }
    // If the command came from another topic, tell where the poll went
    if (String(fromThread || '') !== String(pollThread)) await say('Голосування створено в Voting ✅');
  } catch (e) {
    console.error('start_vote failed', e);
  }
  return done();
};
