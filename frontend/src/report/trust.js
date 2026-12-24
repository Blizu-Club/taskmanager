// Ссылка, которая открывает Trust Wallet с готовым переводом USDT в сети Tron.
// Монета записана так, как её понимает Trust: c195 — сеть Tron, t… — адрес монеты USDT.
// Деньги ссылка не отправляет: перевод подтверждает человек в самом приложении.
const USDT_TRON = 'c195_tTR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

export function trustLink(wallet, amount) {
  return `https://link.trustwallet.com/send?${new URLSearchParams({ asset: USDT_TRON, address: wallet, amount: String(amount) })}`;
}

// Секретную фразу или ключ останавливаем ещё на странице: на сервер они уйти не должны.
export function walletInputError(text) {
  if (text.split(/\s+/).length > 1 || /^(0x)?[0-9a-f]{64}$/i.test(text)) {
    return 'Это похоже на секретную фразу или ключ. Никому их не показывайте. Здесь нужен только адрес для получения';
  }
  if (text && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) {
    return 'Нужен адрес USDT в сети Tron (TRC20): 34 символа, начинается на T';
  }
  return '';
}

// Адрес сменили недавно — перед переводом стоит переспросить человека.
export const changedRecently = (changedAt, now = Date.now()) => now - new Date(changedAt).getTime() < 7 * 24 * 60 * 60 * 1000;
