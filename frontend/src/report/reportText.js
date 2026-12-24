import { formatMoney, formatNumericDay, plural } from '../format.js';

const count = (n) => plural(n, 'задача', 'задачи', 'задач');

// Сводка обычным текстом: его вставляют в чат. from и to — первый и последний день периода.
export function reportText(report, from, to) {
  const period = formatNumericDay(from) === formatNumericDay(to)
    ? formatNumericDay(from) : `${formatNumericDay(from)} – ${formatNumericDay(to)}`;
  const { totals, counts, earlier } = report;
  const lines = [`Сводка за ${period}`, ''];
  lines.push(`Закрыто: ${count(totals.closed.count)} на ${formatMoney(totals.closed.sum)}`);
  lines.push(`К оплате: ${formatMoney(totals.to_pay.sum)}`);
  lines.push(`Оплачено: ${formatMoney(totals.paid.sum)}`);
  if (report.people.length) {
    lines.push('', 'По исполнителям:');
    for (const p of report.people) {
      lines.push(`${p.name}: ${count(p.count)}, к оплате ${formatMoney(p.to_pay)}, оплачено ${formatMoney(p.paid)}`);
    }
  }
  if (report.tasks.length) {
    lines.push('', 'Задачи:');
    for (const t of report.tasks) {
      const state = t.status === 'paid' ? `оплачена ${formatNumericDay(t.paid_at)}` : 'к оплате';
      lines.push(`${t.code} ${t.title}. ${t.assignee || 'Без исполнителя'}, ${formatMoney(t.price)}, ${state}`);
    }
  }
  lines.push('', `Создано: ${counts.created}. Сдано на проверку: ${counts.submitted}. Возвращено на исправление: ${counts.returned}.`);
  if (earlier.to_pay.count) lines.push(`Не оплачено с прошлых периодов: ${count(earlier.to_pay.count)} на ${formatMoney(earlier.to_pay.sum)}`);
  if (earlier.paid_now.count) lines.push(`За прошлые периоды оплачено сейчас: ${count(earlier.paid_now.count)} на ${formatMoney(earlier.paid_now.sum)}`);
  return lines.join('\n');
}
