// Кошельки для оплаты в USDT: сеть и адрес. Одна и та же монета ходит в разных сетях,
// и перевод не в той сети может пропасть, поэтому сеть человек выбирает сам.
const crypto = require('crypto');
const { keccak256 } = require('js-sha3');

// contract — адрес самой монеты USDT в этой сети (сверены с каталогом trustwallet/assets).
const NETWORKS = {
  tron: { label: 'Tron (TRC20)', contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' },
  bsc: { label: 'BNB Smart Chain (BEP20)', contract: '0x55d398326f99059fF775485246999027B3197955' },
  polygon: { label: 'Polygon', contract: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F' },
  ethereum: { label: 'Ethereum (ERC20)', contract: '0xdAC17F958D2ee523a2206206994597C13D831ec7' },
};

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha256 = (data) => crypto.createHash('sha256').update(data).digest();

// Адрес Tron — это base58: байт 0x41, 20 байт счёта и 4 байта контрольной суммы.
// По сумме видно опечатку: адрес с одной неверной буквой проверку не пройдёт.
function isTronAddress(text) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) return false;
  let number = 0n;
  for (const char of text) number = number * 58n + BigInt(ALPHABET.indexOf(char));
  const hex = number.toString(16).padStart(50, '0');
  if (hex.length !== 50) return false;
  const bytes = Buffer.from(hex, 'hex');
  const checksum = sha256(sha256(bytes.subarray(0, 21))).subarray(0, 4);
  return bytes[0] === 0x41 && checksum.equals(bytes.subarray(21));
}

// Адрес 0x… одинаков для BNB, Polygon и Ethereum. Контрольная сумма спрятана в больших и маленьких
// буквах (EIP-55). Некоторые биржи дают адрес одними маленькими: тогда проверить опечатку нельзя.
function isEvmAddress(text) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(text)) return false;
  const lower = text.slice(2).toLowerCase();
  if (text.slice(2) === lower) return true;
  const hash = keccak256(lower);
  return text.slice(2) === [...lower].map((c, i) => (parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c)).join('');
}

// Возвращает текст ошибки или null. Пустой адрес допустим: так кошелёк убирают.
function walletError(network, address) {
  if (!address) return null;
  if (!Object.hasOwn(NETWORKS, network)) return 'Выберите сеть кошелька';
  const { label } = NETWORKS[network];
  if (Object.values(NETWORKS).some((n) => n.contract.toLowerCase() === address.toLowerCase())) {
    return 'Это адрес самой монеты USDT, деньги на нём пропадут. Нужен адрес вашего кошелька';
  }
  if (network === 'tron' ? isTronAddress(address) : isEvmAddress(address)) return null;
  return network === 'tron'
    ? `Адрес не подходит для сети ${label}. Он начинается на T, в нём 34 символа. Скопируйте его целиком`
    : `Адрес не подходит для сети ${label}. Он начинается на 0x, в нём 42 символа. Скопируйте его целиком`;
}

module.exports = { isTronAddress, isEvmAddress, walletError };
