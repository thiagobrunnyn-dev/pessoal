/**
 * Normalize input from the already authenticated WAHA webhook.
 * The adapter never downloads, sends, or writes a WhatsApp message.
 */
export function normalizeNinnaInbound(event, config) {
  function contactId(value) {
    if (typeof value !== 'string' || !/^\d{8,20}@(c\.us|s\.whatsapp\.net|lid)$/.test(value)) return null;
    return value.replace(/@s\.whatsapp\.net$/, '@c.us');
  }

  function mediaReference(media, mediaOrigin) {
    const mimeType = typeof media?.mimetype === 'string' ? media.mimetype.split(';', 1)[0].trim().toLowerCase() : '';
    const audio = ['audio/ogg', 'audio/opus', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/webm', 'audio/wav', 'audio/x-wav'];
    const images = ['image/jpeg', 'image/png', 'image/webp'];
    const kind = audio.includes(mimeType) ? 'audio' : images.includes(mimeType) ? 'photo' : null;
    if (!kind) return null;
    let filePath = null;
    try {
      const trusted = new URL(mediaOrigin);
      const url = new URL(media.url);
      const segments = url.pathname.split('/').slice(3);
      if (trusted.protocol === 'https:' && trusted.origin === url.origin &&
          !url.username && !url.password && !url.search && !url.hash && url.pathname.startsWith('/api/files/') &&
          segments.length <= 3 && segments.every(part => /^[A-Za-z0-9_@.-]{1,240}$/.test(part) && part !== '.' && part !== '..')) {
        filePath = url.pathname;
      }
    } catch {
      // WAHA can identify the type of media without downloading the file.
    }
    return {kind, mimeType, filePath};
  }

  if (!config?.session || event?.session !== config.session || !['message', 'message.any'].includes(event.event)) return null;
  const message = event.payload;
  if (!message || message.fromMe !== false || message.source === 'api' ||
      typeof message.id !== 'string' || !/^[A-Za-z0-9_.@:-]{1,250}$/.test(message.id)) return null;

  const rawChat = typeof message.from === 'string' ? message.from : '';
  const isGroup = /^\d{6,25}(?:-\d{1,20})?@g\.us$/.test(rawChat);
  const raw = message._data;
  if (isGroup) {
    if (!config.groupIds?.includes(rawChat)) return null;
    const botIds = (Array.isArray(config.botIds) ? config.botIds : []).map(contactId).filter(Boolean);
    const mentionLists = [
      message.mentions, message.mentionedIds, raw?.mentionedJidList,
      raw?.message?.extendedTextMessage?.contextInfo?.mentionedJid,
      raw?.message?.imageMessage?.contextInfo?.mentionedJid,
      raw?.message?.audioMessage?.contextInfo?.mentionedJid,
      raw?.message?.locationMessage?.contextInfo?.mentionedJid,
    ];
    const mentions = mentionLists.flatMap(list => Array.isArray(list) ? list.filter(value => typeof value === 'string') : []);
    if (!mentions.some(mention => botIds.includes(contactId(mention)))) return null;
  } else if (!config.allowDirect || !contactId(rawChat)) {
    return null;
  }

  const base = {
    id: message.id,
    session: config.session,
    chatId: rawChat,
    sender: isGroup ? contactId(message.participant) : contactId(rawChat),
    group: isGroup,
    text: typeof message.body === 'string' ? message.body.trim().slice(0, 3000) : '',
  };
  const location = message.location;
  if (location && typeof location.latitude === 'number' && typeof location.longitude === 'number' &&
      Number.isFinite(location.latitude) && Number.isFinite(location.longitude) &&
      Math.abs(location.latitude) <= 90 && Math.abs(location.longitude) <= 180) {
    return {...base, kind: 'location', location: {latitude: location.latitude, longitude: location.longitude}};
  }
  if (message.hasMedia === true) {
    const media = mediaReference(message.media, config.wahaOrigin);
    if (media) return {...base, ...media};
  }
  return base.text ? {...base, kind: 'text'} : null;
}

/** Embeds the same tested decision in an n8n Code node after webhook authentication. */
export function buildNinnaInboundCode(config) {
  return [
    'const normalize = ' + normalizeNinnaInbound.toString() + ';',
    'const config = ' + JSON.stringify(config) + ';',
    'const items = $input.all();',
    'return items.flatMap(item => { const message = normalize(item.json.body ?? item.json, config); return message ? [{json: message}] : []; });',
  ].join('\n');
}
