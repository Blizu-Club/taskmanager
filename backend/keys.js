// Ключи задач: PM-41, TT-7. Раньше ключ был частью названия и писался кириллицей: «ПМ-41 Схема БД».
const { PROJECTS } = require('./constants');

const LETTERS = 'A-Za-zА-Яа-яЁё';
const TITLE_KEY = new RegExp(`^([${LETTERS}]{1,6})-(\\d{1,5})(?![\\d${LETTERS}])[\\s.:—–-]*`, 'u');
// Ключ, за которым может идти диапазон: «TT-12…TT-19», «TT-12...19».
const LIST_KEY = new RegExp(
  `([${LETTERS}]{1,6})-(\\d{1,5})(?:\\s*(?:…|\\.\\.\\.|–|—)\\s*(?:([${LETTERS}]{1,6})-)?(\\d{1,5}))?`,
  'gu',
);
const MAX_RANGE = 50; // защита от опечатки вроде «PM-1…PM-99999»

const latin = (prefix) => (prefix.toUpperCase() === 'ПМ' ? 'PM' : prefix.toUpperCase());
const makeCode = (prefix, number) => `${latin(prefix)}-${Number(number)}`;

// «ПМ-41 Схема БД» → { code: 'PM-41', prefix: 'PM', title: 'Схема БД' }; без ключа — null.
function splitTitle(title) {
  const text = String(title).trim();
  const m = TITLE_KEY.exec(text);
  if (!m) return null;
  return { code: makeCode(m[1], m[2]), prefix: latin(m[1]), title: text.slice(m[0].length).trim() };
}

// Что прислали в адресе: 41 → { id: 41 }, pm-41 или ПМ-41 → { code: 'PM-41' }.
function parseRef(raw) {
  const text = String(raw).trim();
  if (/^\d+$/.test(text)) {
    const id = Number(text);
    return id > 0 && id <= 2147483647 ? { id } : null;
  }
  const m = new RegExp(`^([${LETTERS}]{1,6})-(\\d{1,5})$`, 'u').exec(text);
  return m && PROJECTS.includes(latin(m[1])) ? { code: makeCode(m[1], m[2]) } : null;
}

// Список ключей из текста «PM-45, PM-116», без повторов, в порядке записи.
function parseList(text) {
  const result = [];
  for (const [, prefix, from, toPrefix, to] of String(text || '').matchAll(LIST_KEY)) {
    const sameSeries = !toPrefix || latin(toPrefix) === latin(prefix);
    if (to && sameSeries && Number(to) > Number(from) && Number(to) - Number(from) <= MAX_RANGE) {
      for (let n = Number(from); n <= Number(to); n++) result.push(makeCode(prefix, n));
    } else {
      result.push(makeCode(prefix, from));
      if (to && toPrefix) result.push(makeCode(toPrefix, to));
    }
  }
  return [...new Set(result)];
}

// Следующий свободный номер в проекте. Блокировка до конца транзакции нужна, чтобы две задачи,
// созданные одновременно, не получили один ключ. Старые ключи перенесённых задач тоже заняты.
async function nextCode(client, project) {
  await client.query('SELECT pg_advisory_xact_lock(84, $1)', [PROJECTS.indexOf(project)]);
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(split_part(c, '-', 2)::int), 0) + 1 AS number
       FROM (SELECT code AS c FROM tasks UNION ALL SELECT unnest(old_codes) FROM tasks) AS keys
      WHERE c LIKE $1`,
    [`${project}-%`],
  );
  return `${project}-${rows[0].number}`;
}

module.exports = { splitTitle, parseRef, parseList, nextCode };
