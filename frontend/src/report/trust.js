// Сети, в которых можно получить USDT. Те же сети проверяет сервер (backend/wallet.js).
// coin — номер сети в Trust Wallet, chainId — её номер для расширения, contract — адрес монеты,
// decimals — знаков после запятой, tx — где посмотреть перевод.
export const NETWORKS = [
  { value: 'tron', label: 'Tron (TRC20)', short: 'TRC20', coin: 195, decimals: 6, contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', tx: 'https://tronscan.org/#/transaction/' },
  { value: 'bsc', label: 'BNB Smart Chain (BEP20)', short: 'BEP20', coin: 20000714, chainId: 56, decimals: 18, contract: '0x55d398326f99059fF775485246999027B3197955', tx: 'https://bscscan.com/tx/' },
  { value: 'polygon', label: 'Polygon', short: 'Polygon', coin: 966, chainId: 137, decimals: 6, contract: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', tx: 'https://polygonscan.com/tx/' },
  { value: 'ethereum', label: 'Ethereum (ERC20)', short: 'ERC20', coin: 60, chainId: 1, decimals: 6, contract: '0xdAC17F958D2ee523a2206206994597C13D831ec7', tx: 'https://etherscan.io/tx/' },
];
export const findNetwork = (value) => NETWORKS.find((n) => n.value === value);

// Ссылка для телефона: открывает Trust Wallet с готовым переводом USDT в нужной сети.
// Деньги она не отправляет: перевод подтверждает человек в самом приложении.
export function trustLink(network, wallet, amount) {
  const { coin, contract } = findNetwork(network);
  return `https://link.trustwallet.com/send?${new URLSearchParams({ asset: `c${coin}_t${contract}`, address: wallet, amount: String(amount) })}`;
}

// Секретную фразу или ключ останавливаем ещё на странице: на сервер они уйти не должны.
export function walletInputError(network, text) {
  if (!text) return '';
  if (text.split(/\s+/).length > 1 || /^(0x)?[0-9a-f]{64}$/i.test(text)) {
    return 'Это похоже на секретную фразу или ключ. Никому их не показывайте. Здесь нужен только адрес для получения';
  }
  if (!findNetwork(network)) return 'Выберите сеть кошелька';
  if (network === 'tron' && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) return 'Адрес в сети Tron начинается на T, в нём 34 символа';
  if (network !== 'tron' && !/^0x[0-9a-f]{40}$/i.test(text)) return `Адрес в сети ${findNetwork(network).label} начинается на 0x, в нём 42 символа`;
  return '';
}

// Адрес сменили недавно — перед переводом стоит переспросить человека.
export const changedRecently = (changedAt, now = Date.now()) => now - new Date(changedAt).getTime() < 7 * 24 * 60 * 60 * 1000;
