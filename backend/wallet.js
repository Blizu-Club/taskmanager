// Кошельки для оплаты: адрес USDT в сети Tron (TRC20).
// Адрес — это base58: байт 0x41, 20 байт счёта и 4 байта контрольной суммы.
// По сумме видно опечатку: адрес с одной неверной буквой проверку не пройдёт.
const crypto = require('crypto');

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'; // адрес самой монеты, а не человека
const sha256 = (data) => crypto.createHash('sha256').update(data).digest();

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

// Возвращает текст ошибки или null. Пустой адрес допустим: так кошелёк убирают.
function walletError(address) {
  if (!address) return null;
  if (address === USDT_CONTRACT) return 'Это адрес самой монеты USDT, деньги на нём пропадут. Нужен адрес вашего кошелька';
  if (!isTronAddress(address)) return 'Адрес не подходит. Нужен адрес USDT в сети Tron (TRC20): 34 символа, начинается на T';
  return null;
}

module.exports = { isTronAddress, walletError };
