import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, parseMarkdown, toPlain } from '../src/markdown.js';
import { fileMarkdown, readNode, splitText } from '../src/ui/editorText.js';
import { reportText } from '../src/report/reportText.js';
import { payWithExtension, toUnits, transferData } from '../src/report/extension.js';
import { changedRecently, trustLink, walletInputError } from '../src/report/trust.js';
import { dayString, parseDay, plural } from '../src/format.js';

const url = '/api/files/4be525d3-1fde-4771-8c12-02a867ce94e7';

test('ключи задач становятся ссылками, ПМ читается как PM', () => {
  assert.deepEqual(parseInline('см. ПМ-41 и tt-7').filter((p) => p.type === 'task').map((p) => p.code), ['PM-41', 'TT-7']);
  assert.equal(parseInline('RPM-41, PM-41a, ATT-7').some((p) => p.type === 'task'), false);
});

test('ссылка только http(s) или файл трекера', () => {
  assert.deepEqual(parseInline(`![](${url})`), [{ type: 'image', url }]);
  assert.equal(parseInline('[x](https://a.b/c)')[0].url, 'https://a.b/c');
  assert.equal(parseInline('[x](javascript:alert(1))').some((p) => p.url), false);
  assert.equal(parseInline('![](https://a.b/pull/PM-41)').length, 1);
});

test('абзацы, списки и код', () => {
  assert.deepEqual(parseMarkdown('# Заголовок\nтекст\n\n3. три\n4. четыре\n```\n**код**\n```').map((b) => b.type), ['h', 'p', 'ol', 'pre']);
  assert.equal(parseMarkdown('3. три')[0].start, 3);
  assert.equal(toPlain(`**Важно** ![](${url})`), 'Важно');
});

test('редактор: текст с картинкой не теряется при чтении и записи', () => {
  assert.deepEqual(splitText(`до ![](${url}) после`).map((p) => p.md ?? p.text), ['до ', `![](${url})`, ' после']);
  assert.equal(fileMarkdown({ type: 'application/pdf', name: 'счёт [1].pdf', url }), `[счёт  1 .pdf](${url})`);
  const text = (data) => ({ nodeType: 3, data });
  const el = (nodeName, childNodes = [], dataset = {}) => ({ nodeType: 1, nodeName, childNodes, dataset });
  assert.equal(readNode(el('DIV', [
    text('раз'), el('BR'), text('два'), el('DIV', [text('три')]), el('IMG', [], { md: `![](${url})` }), el('SPAN', [text('Загружаем…')], { upload: '1' }),
  ])), `раз\nдва\nтри![](${url})`);
});

test('сводка текстом', () => {
  const report = {
    totals: { closed: { count: 2, sum: 35.5 }, to_pay: { count: 1, sum: 20 }, paid: { count: 1, sum: 15.5 } },
    people: [{ name: 'Андрей', count: 2, total: 35.5, to_pay: 20, paid: 15.5 }],
    tasks: [
      { code: 'PM-1', title: 'Вход', assignee: 'Андрей', price: 15.5, status: 'paid', paid_at: '2026-12-20T12:00:00Z' },
      { code: 'PM-2', title: 'Чат', assignee: 'Андрей', price: 20, status: 'done', paid_at: null },
    ],
    counts: { created: 3, submitted: 2, returned: 1 },
    earlier: { to_pay: { count: 1, sum: 5 }, paid_now: { count: 0, sum: 0 } },
  };
  const out = reportText(report, parseDay('2026-12-01'), parseDay('2026-12-24'));
  assert.match(out, /^Сводка за 01\.12\.2026 – 24\.12\.2026/);
  assert.match(out, /Андрей: 2 задачи, к оплате 20 USDT, оплачено 15,5 USDT/);
  assert.match(out, /PM-1 Вход\. Андрей, 15,5 USDT, оплачена 20\.12\.2026/);
  assert.match(out, /Создано: 3\. Сдано на проверку: 2\. Возвращено на исправление: 1\./);
  assert.match(out, /Не оплачено с прошлых периодов: 1 задача на 5 USDT/);
  assert.equal(plural(5, 'задача', 'задачи', 'задач'), '5 задач');
  assert.equal(dayString(parseDay('2026-02-28')), '2026-02-28');
});

test('ссылка Trust: USDT в выбранной сети, адрес и сумма', () => {
  const link = new URL(trustLink('tron', 'TAddress', 35.5));
  assert.equal(link.origin + link.pathname, 'https://link.trustwallet.com/send');
  assert.deepEqual(Object.fromEntries(link.searchParams), { asset: 'c195_tTR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', address: 'TAddress', amount: '35.5' });
  assert.match(trustLink('bsc', '0x1', 1), /asset=c20000714_t0x55d398326f99059fF775485246999027B3197955/);
});

test('секретная фраза, ключ и адрес не той сети не уходят на сервер', () => {
  const tron = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
  const evm = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  assert.match(walletInputError('', 'one two three four five six seven eight nine ten eleven twelve'), /секретную/);
  assert.match(walletInputError('bsc', 'a'.repeat(64)), /секретную/);
  assert.match(walletInputError('', evm), /Выберите сеть/);
  assert.match(walletInputError('tron', evm), /Tron/);
  assert.match(walletInputError('bsc', tron), /BNB/);
  assert.deepEqual([walletInputError('tron', tron), walletInputError('polygon', evm), walletInputError('', '')], ['', '', '']);
  const now = Date.parse('2026-12-24');
  assert.deepEqual([changedRecently('2026-12-20', now), changedRecently('2026-12-01', now)], [true, false]);
});

test('расширение Trust: верные сумма, сеть и получатель, чужой кошелёк не трогаем', async () => {
  const to = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  assert.deepEqual([toUnits(35.55, 6), toUnits(0.1, 18), toUnits(10.29, 6)], [35550000n, 100000000000000000n, 10290000n]);
  const calls = [];
  let chain = '0x1';
  const trust = {
    isTrustWallet: true,
    request: async ({ method, params }) => {
      calls.push([method, params?.[0]]);
      if (method === 'eth_requestAccounts') return ['0xfrom'];
      if (method === 'eth_chainId') return chain;
      if (method === 'wallet_switchEthereumChain') { if (!trust.stuck) chain = params[0].chainId; return null; }
      if (trust.reject) throw Object.assign(new Error('User rejected'), { code: 4001 });
      return `0x${'ab'.repeat(32)}`;
    },
  };
  globalThis.window = Object.assign(new EventTarget(), { ethereum: { isMetaMask: true, request: () => assert.fail('чужой кошелёк') } });
  try {
    await assert.rejects(payWithExtension('bsc', to, 1), /нет расширения/);
    await assert.rejects(payWithExtension('tron', 'T', 1), /нет расширения/);
    window.trustwallet = trust;
    await payWithExtension('bsc', to, 15.5);
    assert.deepEqual(calls.at(-1), ['eth_sendTransaction', {
      from: '0xfrom', to: '0x55d398326f99059fF775485246999027B3197955', value: '0x0', data: transferData(to, 15500000000000000000n),
    }]);
    assert.equal(chain, '0x38');
    // Рядом стоит другой кошелёк: Trust находим в общем списке, по любой из его пометок.
    delete window.trustwallet;
    window.ethereum.providers = [{ isMetaMask: true, request: () => assert.fail('чужой кошелёк') }, { isTrust: true, request: trust.request }];
    assert.match(await payWithExtension('bsc', to, 1), /^0x(ab){32}$/);
    trust.reject = true;
    await assert.rejects(payWithExtension('bsc', to, 1), /отменён/);
    trust.stuck = true; // сеть не переключилась — перевод не просим
    calls.length = 0;
    await assert.rejects(payWithExtension('polygon', to, 1), /Переключите/);
    assert.equal(calls.some(([method]) => method === 'eth_sendTransaction'), false);
  } finally {
    delete globalThis.window;
  }
});
