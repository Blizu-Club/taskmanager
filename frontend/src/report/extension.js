// Оплата через расширение Trust Wallet в браузере на компьютере.
// Страница только готовит перевод USDT. Подписывает и отправляет его человек в окне Trust.
// Чужие кошельки (MetaMask и другие) не трогаем: ищем именно Trust.
import { findNetwork } from './trust.js';

const NO_TRUST = 'В этом браузере нет расширения Trust Wallet. Откройте сводку там, где оно установлено, или отсканируйте QR-код телефоном';
const TRON_FEE_LIMIT = 30_000_000; // не больше 30 TRX комиссии

// Сумма в мельчайших долях монеты. В сети BNB у USDT 18 знаков после запятой, в остальных 6.
export function toUnits(amount, decimals) {
  return BigInt(Math.round(amount * 100)) * 10n ** BigInt(decimals - 2);
}

// Вызов transfer(address, uint256) монеты: номер функции, кому и сколько, по 32 байта.
export function transferData(to, units) {
  return `0xa9059cbb${to.slice(2).toLowerCase().padStart(64, '0')}${units.toString(16).padStart(64, '0')}`;
}

// Так себя помечает Trust. Если кошельков в браузере несколько, они лежат списком в ethereum.providers.
const isTrust = (p) => Boolean(p?.request && (p.isTrust || p.isTrustWallet));

// Кошельки сами называют себя в ответ на событие (стандарт EIP-6963).
async function findEvmProvider() {
  let found;
  const onAnnounce = ({ detail }) => {
    if (detail?.info?.rdns?.startsWith('com.trustwallet') || isTrust(detail?.provider)) found = detail.provider;
  };
  window.addEventListener('eip6963:announceProvider', onAnnounce);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  await new Promise((resolve) => setTimeout(resolve, 300));
  window.removeEventListener('eip6963:announceProvider', onAnnounce);
  const provider = found || [window.trustwallet, window.ethereum, ...(window.ethereum?.providers || [])].find(isTrust);
  if (!provider) throw new Error(NO_TRUST);
  return provider;
}

async function sendEvm(network, to, amount) {
  const provider = await findEvmProvider();
  const [from] = await provider.request({ method: 'eth_requestAccounts' });
  const chainId = `0x${network.chainId.toString(16)}`;
  const current = () => provider.request({ method: 'eth_chainId' });
  if (Number(await current()) !== network.chainId) {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    // Сеть перепроверяем: перевод не в той сети может пропасть.
    if (Number(await current()) !== network.chainId) throw new Error(`Переключите Trust на сеть ${network.label} и попробуйте снова`);
  }
  const data = transferData(to, toUnits(amount, network.decimals));
  return provider.request({ method: 'eth_sendTransaction', params: [{ from, to: network.contract, value: '0x0', data }] });
}

async function sendTron(network, to, amount) {
  const provider = window.trustwallet?.tronLink;
  if (!provider) throw new Error(NO_TRUST);
  const answer = await provider.request({ method: 'tron_requestAccounts' });
  if (answer?.code === 4001) throw answer;
  if (answer?.code === 4000) throw new Error('Окно Trust уже открыто. Ответьте в нём и попробуйте снова');
  const { tronWeb } = provider;
  const from = tronWeb?.defaultAddress?.base58;
  if (!from) throw new Error('Trust не дал доступ к кошельку Tron');
  const { transaction } = await tronWeb.transactionBuilder.triggerSmartContract(
    network.contract,
    'transfer(address,uint256)',
    { feeLimit: TRON_FEE_LIMIT, callValue: 0 },
    [{ type: 'address', value: to }, { type: 'uint256', value: toUnits(amount, network.decimals).toString() }],
    from,
  );
  const signed = await tronWeb.trx.sign(transaction);
  const sent = await tronWeb.trx.sendRawTransaction(signed);
  if (!sent?.result) throw new Error('Сеть Tron не приняла перевод. Проверьте, что на кошельке есть USDT и TRX на комиссию');
  return sent.txid || signed.txID;
}

// Возвращает номер перевода. Это значит «отправлен», а не «дошёл»: результат смотрят по ссылке.
export async function payWithExtension(networkName, to, amount) {
  const network = findNetwork(networkName);
  let hash;
  try {
    hash = await (networkName === 'tron' ? sendTron : sendEvm)(network, to, amount);
  } catch (err) {
    const text = typeof err === 'string' ? err : err?.message || '';
    if (err?.code === 4001 || /reject|denied|cancel|declined/i.test(text)) throw new Error('Перевод отменён в Trust');
    if (/[а-яё]/i.test(text)) throw err;
    throw new Error(`Trust ответил ошибкой${text ? `: ${text}` : ''}. Прежде чем пробовать снова, проверьте историю в кошельке`);
  }
  if (!/^(0x)?[0-9a-f]{64}$/i.test(hash)) throw new Error('Trust не вернул номер перевода. Проверьте историю в кошельке, прежде чем пробовать снова');
  return hash;
}
