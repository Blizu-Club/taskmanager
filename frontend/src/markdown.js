// Разбор простого Markdown: **жирный**, *курсив*, `код`, ссылки, картинки, списки, «# заголовки», блоки ```.
// Возвращает обычные объекты, рисует их ui/Markdown.jsx. HTML из текста нигде не выполняется.
// Ссылки — только http(s) и файлы трекера, поэтому «javascript:…» останется текстом.
const URL = '(?:https?:\\/\\/[^\\s)]+|\\/api\\/files\\/[0-9a-f-]{36})';
const INLINE = new RegExp([
  '`([^`\\n]+)`',                              // 1 код
  '\\*\\*([^*\\n]+)\\*\\*',                    // 2 жирный
  '\\*([^*\\s][^*\\n]*)\\*',                   // 3 курсив
  `!\\[([^\\]\\n]*)\\]\\((${URL})\\)`,         // 4, 5 картинка
  `\\[([^\\]\\n]+)\\]\\((${URL})\\)`,          // 6, 7 ссылка с текстом
  '(https?:\\/\\/[^\\s<]*[^\\s<.,;:!?)»"\'])', // 8 голая ссылка
  '(?<![\\p{L}\\p{N}_-])((?:PM|SB|TT|ПМ)-\\d{1,6})(?![\\p{L}\\p{N}_])', // 9 ключ задачи
].join('|'), 'giu');

export function parseInline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ type: 'code', text: m[1] });
    else if (m[2] !== undefined) out.push({ type: 'strong', text: m[2] });
    else if (m[3] !== undefined) out.push({ type: 'em', text: m[3] });
    else if (m[5] !== undefined) out.push({ type: 'image', url: m[5] });
    else if (m[7] !== undefined) out.push({ type: 'link', url: m[7], text: m[6] });
    else if (m[8] !== undefined) out.push({ type: 'link', url: m[8], text: m[8] });
    else out.push({ type: 'task', code: m[9].toUpperCase().replace('ПМ', 'PM'), text: m[9] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^#{1,3}\s+(.*)$/;
const isFence = (line) => line.trim().startsWith('```');

export function parseMarkdown(text) {
  const blocks = [];
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'p', lines: paragraph.map(parseInline) });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = HEADING.exec(line);
    const list = BULLET.test(line) ? BULLET : NUMBER.test(line) ? NUMBER : null;
    if (isFence(line)) {
      flush();
      const code = [];
      for (i++; i < lines.length && !isFence(lines[i]); i++) code.push(lines[i]);
      blocks.push({ type: 'pre', text: code.join('\n') });
    } else if (!line.trim()) {
      flush();
    } else if (heading) {
      flush();
      blocks.push({ type: 'h', content: parseInline(heading[1]) });
    } else if (list) {
      flush();
      const items = [];
      // Номер первого пункта сохраняем: список может продолжаться после абзаца или картинки.
      const start = list === NUMBER ? parseInt(line, 10) : 1;
      for (; i < lines.length && list.test(lines[i]); i++) items.push(parseInline(list.exec(lines[i])[1]));
      i--;
      blocks.push({ type: list === BULLET ? 'ul' : 'ol', start, items });
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

// Текст без разметки, для короткого описания в списке.
export function toPlain(text) {
  return String(text || '')
    .replace(/```/g, '')
    .replace(/!\[[^\]\n]*\]\([^)\s]+\)/g, '')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/\*([^*\s][^*\n]*)\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^#{1,3}\s+/gm, '')
    .trim();
}
