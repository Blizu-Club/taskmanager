// Перевод между сохранённым текстом и содержимым редактора.
// В тексте картинка записана как ![](/api/files/…), файл — как [имя](/api/files/…).
// В редакторе это готовые элементы; исходная запись лежит у них в data-md.
const FILE = /!?\[([^\]\n]*)\]\((\/api\/files\/[0-9a-f-]{36})\)/g;

export const fileMarkdown = (file) => (file.type.startsWith('image/')
  ? `![](${file.url})`
  : `[${file.name.replace(/[[\]\n]/g, ' ').trim() || 'файл'}](${file.url})`);

// Куски текста: { text } или { md, url, name, image }.
export function splitText(text) {
  const parts = [];
  let last = 0;
  for (const m of String(text || '').matchAll(FILE)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ md: m[0], url: m[2], name: m[1], image: m[0].startsWith('!') });
    last = m.index + m[0].length;
  }
  if (text && last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

// Обратно в текст. Браузеры ставят перенос строки по-разному: <br>, <div> или «\n».
export function readNode(root) {
  let out = '';
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) out += child.data;
      else if (child.dataset?.md) out += child.dataset.md;
      else if (child.dataset?.upload) continue; // ещё загружается
      else if (child.nodeName === 'BR') out += '\n';
      else {
        const block = child.nodeName === 'DIV' || child.nodeName === 'P';
        if (block && out && !out.endsWith('\n')) out += '\n';
        walk(child);
      }
    }
  };
  walk(root);
  return out.replace(/\u00a0/g, ' ').trim();
}
