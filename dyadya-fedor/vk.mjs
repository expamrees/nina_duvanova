import { createHmac, timingSafeEqual } from 'node:crypto';
import { fail, required } from './model.mjs';

const numericId = /^[1-9]\d{0,18}$/;

export function vkConfig(env) {
  if (!env.VK_PUBLIC_ORIGIN) return null;
  const origin = new URL(env.VK_PUBLIC_ORIGIN);
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') throw new Error('VK_PUBLIC_ORIGIN должен быть HTTPS origin.');
  const appId = env.VK_APP_ID;
  if (!numericId.test(appId ?? '')) throw new Error('Укажите VK_APP_ID.');
  let groups;
  try { groups = new Map(Object.entries(JSON.parse(env.VK_GROUP_TOKENS || '{}'))); }
  catch { throw new Error('VK_GROUP_TOKENS должен содержать объект с ключами сообществ.'); }
  if (!groups.size || [...groups].some(([id, token]) => !numericId.test(id) || typeof token !== 'string' || !token.trim())) {
    throw new Error('Настройте VK_GROUP_TOKENS для каждого сообщества.');
  }
  const testRecipient = env.VK_TEST_RECIPIENT_ID || '';
  if (testRecipient && !numericId.test(testRecipient)) throw new Error('VK_TEST_RECIPIENT_ID должен быть числовым ID.');
  return {
    origin: origin.origin, host: origin.host, appId, groups, testRecipient,
    secret: required(env.VK_APP_SECRET, 'Укажите VK_APP_SECRET.'),
    apiVersion: required(env.VK_API_VERSION, 'Укажите VK_API_VERSION.'),
    port: Number(env.VK_PUBLIC_PORT || 3197),
  };
}

export function vkUser(launch, config, timestamp = Math.floor(Date.now() / 1000)) {
  if (typeof launch !== 'string' || launch.length > 7000) fail('Откройте страницу через приложение ВКонтакте.', 401);
  const params = new URLSearchParams(launch);
  const signed = [...params].filter(([key]) => key.startsWith('vk_'));
  const value = params.get('sign');
  if (params.getAll('sign').length !== 1 || new Set(signed.map(([key]) => key)).size !== signed.length
    || !/^[\w-]{43}$/.test(value ?? '')) fail('Подпись запуска ВКонтакте недействительна.', 401);
  const ordered = new URLSearchParams(signed);
  ordered.sort();
  const expected = createHmac('sha256', config.secret).update(ordered.toString()).digest('base64url');
  if (!timingSafeEqual(Buffer.from(value), Buffer.from(expected))) fail('Подпись запуска ВКонтакте недействительна.', 401);
  const uid = params.get('vk_user_id');
  const ts = params.get('vk_ts');
  if (params.get('vk_app_id') !== config.appId || !numericId.test(uid ?? '') || !/^\d{10}$/.test(ts ?? '')
    || timestamp - Number(ts) > 3600 || Number(ts) > timestamp + 60) fail('Откройте мини-приложение ВКонтакте заново.', 401);
  return { id: uid, groupId: params.get('vk_group_id') || '' };
}

export async function vkAllowsMessages(config, groupId, userId, request = fetch) {
  const token = config.groups.get(groupId);
  if (!token) fail('Сообщество ещё не подключено к мини-приложению.', 404);
  const body = new URLSearchParams({
    v: config.apiVersion, access_token: token, group_id: groupId, user_id: userId,
  });
  let result;
  try {
    const response = await request('https://api.vk.com/method/messages.isMessagesFromGroupAllowed', {
      method: 'POST', body, signal: AbortSignal.timeout(6000),
    });
    if (response.ok) result = await response.json();
  } catch {
    fail('ВКонтакте не ответил. Повторите попытку.', 502);
  }
  const allowed = result?.response?.is_allowed;
  if (allowed !== 0 && allowed !== 1) fail('Не удалось проверить разрешение на сообщения ВКонтакте.', 502);
  return allowed === 1;
}

export async function vkSendTest(config, groupId, message, randomId) {
  const userId = config.testRecipient;
  if (!userId || !config.groups.has(groupId)) fail('Тестовая отправка для сообщества пока недоступна.', 404);
  if (!await vkAllowsMessages(config, groupId, userId)) fail('Получателю нужно разрешить сообщения от этого сообщества.', 403);
  const body = new URLSearchParams({ v: config.apiVersion, access_token: config.groups.get(groupId),
    peer_id: userId, message, random_id: String(randomId) });
  let result;
  try {
    const response = await fetch('https://api.vk.com/method/messages.send', {
      method: 'POST', body, signal: AbortSignal.timeout(10000),
    });
    if (response.ok) result = await response.json();
  } catch {
    fail('ВКонтакте не подтвердил отправку. Можно повторить запрос из этой формы.', 502);
  }
  if (Number.isInteger(result?.error?.error_code)) fail(`ВКонтакте отклонил сообщение. Код ошибки ${result.error.error_code}.`, 502);
  if (!Number.isSafeInteger(result?.response) || result.response < 1) {
    fail('ВКонтакте не подтвердил отправку. Можно повторить запрос из этой формы.', 502);
  }
  return result.response;
}
