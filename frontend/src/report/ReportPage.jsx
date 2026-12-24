import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { dayString, formatMoney, formatNumericDay, parseDay, plural, STATUS_LABEL, taskUrl } from '../format.js';
import StatusSelect from '../ui/StatusSelect.jsx';
import { useToast } from '../ui/Toast.jsx';
import PayDialog from './PayDialog.jsx';
import { reportText } from './reportText.js';
import { findNetwork } from './trust.js';

const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
const presets = () => {
  const now = new Date();
  const monday = addDays(now, -((now.getDay() + 6) % 7));
  return [
    ['Сегодня', now, now],
    ['Эта неделя', monday, now],
    ['Прошлая неделя', addDays(monday, -7), addDays(monday, -1)],
    ['Этот месяц', new Date(now.getFullYear(), now.getMonth(), 1), now],
    ['Прошлый месяц', new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)],
  ].map(([label, from, to]) => ({ label, from: dayString(from), to: dayString(to) }));
};
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const nameKey = (name) => (name || '').trim().toLowerCase();
const count = (n) => plural(n, 'задача', 'задачи', 'задач');

export default function ReportPage() {
  const { me, openLogin, setAccountOpen } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [wallets, setWallets] = useState(null); // видят только администраторы
  const [paying, setPaying] = useState('');
  const options = presets();
  const from = isDay(params.get('from')) ? params.get('from') : options[3].from;
  const to = isDay(params.get('to')) ? params.get('to') : options[3].to;
  const setPeriod = (period) => setParams({ from, to, ...period }, { replace: true });

  const load = useCallback(async () => {
    try {
      if (from > to) throw new Error('Дата «с» позже даты «по»');
      // День «по» входит в период целиком, поэтому граница — начало следующего дня.
      setReport(await api.report(parseDay(from), addDays(parseDay(to), 1)));
      setError('');
    } catch (err) {
      setReport(null);
      setError(err.message);
    }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  // На телефоне периоды листаются вбок: выбранный показываем сразу.
  const chips = useRef(null);
  useEffect(() => {
    const row = chips.current;
    const active = row?.querySelector('[aria-pressed="true"]');
    if (active) row.scrollLeft += active.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - active.offsetWidth) / 2;
  }, [from, to]);
  const loadWallets = useCallback(async () => {
    try {
      const list = me?.is_admin ? await api.wallets() : null;
      setWallets(list && new Map(list.map((w) => [nameKey(w.name), w])));
      return true;
    } catch (err) {
      setWallets(null);
      toast(err.message, true);
      return false;
    }
  }, [me, toast]);
  useEffect(() => { loadWallets(); }, [loadWallets]);
  // Перед оплатой берём свежие данные: пока страница была открыта, могли сменить адрес или сумму.
  const openPay = async (name) => {
    const [, fresh] = await Promise.all([load(), loadWallets()]);
    if (fresh) setPaying(nameKey(name));
  };
  const person = report?.people.find((p) => nameKey(p.name) === paying && p.to_pay > 0);
  useEffect(() => { document.title = 'Сводка · blizu'; }, []);

  const text = report && reportText(report, parseDay(from), parseDay(to));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Сводка скопирована');
    } catch {
      toast('Браузер не дал скопировать. Выделите текст внизу страницы', true);
    }
  };
  const setStatus = async (task, status) => {
    try {
      await api.update(task.code, { status });
      toast(`${task.code}: ${STATUS_LABEL[status]}`);
    } catch (err) {
      toast(`${task.code}: ${err.message}`, true);
    }
    load();
  };

  return (
    <div className="container page report">
      <div className="page__head">
        <h1>Сводка</h1>
        <button type="button" className="btn btn--primary" disabled={!report} onClick={copy}><span>Скопировать<span className="report__wide"> для чата</span></span></button>
      </div>
      <div className="toolbar">
        <div className="report__dates">
        <label className="period">с <input type="date" value={from} max={to} onChange={(e) => e.target.value && setPeriod({ from: e.target.value })} /></label>
        <label className="period">по <input type="date" value={to} min={from} onChange={(e) => e.target.value && setPeriod({ to: e.target.value })} /></label>
        </div>
        <div className="chips" ref={chips}>
          {options.map((o) => <button key={o.label} type="button" className="chip" aria-pressed={o.from === from && o.to === to} onClick={() => setPeriod({ from: o.from, to: o.to })}>{o.label}</button>)}
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {report && (
        <>
          <dl className="totals">
            <div><dt>Закрыто</dt><dd>{formatMoney(report.totals.closed.sum)}</dd><dd className="hint">{count(report.totals.closed.count)}</dd></div>
            <div><dt>К оплате</dt><dd>{formatMoney(report.totals.to_pay.sum)}</dd><dd className="hint">{count(report.totals.to_pay.count)}</dd></div>
            <div><dt>Оплачено</dt><dd>{formatMoney(report.totals.paid.sum)}</dd><dd className="hint">{count(report.totals.paid.count)}</dd></div>
            <div><dt>Движение задач</dt><dd className="totals__flow"><span>создано {report.counts.created}</span><span>на проверку {report.counts.submitted}</span><span>на исправление {report.counts.returned}</span></dd></div>
          </dl>
          {!me && <p className="notice notice--action"><span>Чтобы указать кошелёк для оплаты, войдите</span><button type="button" className="btn btn--primary btn--small" onClick={openLogin}>Войти</button></p>}
          {me && !me.wallet && (!me.is_admin || report.people.some((p) => nameKey(p.name) === nameKey(me.name))) && (
            <p className="notice notice--action"><span>Вы не указали кошелёк, оплату некуда отправить</span><button type="button" className="btn btn--primary btn--small" onClick={() => setAccountOpen(true)}>Указать кошелёк</button></p>
          )}
          {report.earlier.to_pay.count > 0 && <p className="notice">С прошлых периодов не оплачено: {count(report.earlier.to_pay.count)} на {formatMoney(report.earlier.to_pay.sum)}</p>}
          {report.earlier.paid_now.count > 0 && <p className="notice">В этот период оплачено за прошлые: {count(report.earlier.paid_now.count)} на {formatMoney(report.earlier.paid_now.sum)}</p>}

          {!report.tasks.length ? <div className="empty"><p className="empty__title">За этот период задач не закрыли</p></div> : (
            <>
              <section className="panel">
                <h2>Кому сколько</h2>
                <div className="table-wrap">
                  <table className={wallets ? 'table--people table--pay' : 'table--people'}>
                    <thead><tr><th>Исполнитель</th><th className="num">Задач</th><th className="num">Всего</th><th className="num">К оплате</th><th className="num">Оплачено</th>{wallets && <th aria-label="Оплата" />}</tr></thead>
                    <tbody>{report.people.map((p) => (
                      <tr key={p.name}><td><b>{p.name}</b></td><td className="num">{p.count}</td><td className="num">{formatMoney(p.total)}</td><td className="num"><b>{formatMoney(p.to_pay)}</b></td><td className="num">{formatMoney(p.paid)}</td>
                        {wallets && <td className="num">{p.to_pay > 0 && nameKey(p.name) !== nameKey(me?.name) && (wallets.has(nameKey(p.name))
                          ? <span className="pay-cell"><span className="hint">{findNetwork(wallets.get(nameKey(p.name)).network)?.short}</span><button type="button" className="btn btn--primary btn--small" onClick={() => openPay(p.name)}>Оплатить</button></span>
                          : <span className="hint">Кошелёк не указан</span>)}</td>}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </section>
              <section className="panel">
                <h2>Закрытые задачи</h2>
                <div className="table-wrap">
                  <table className="table--tasks">
                    <thead><tr><th>Задача</th><th>Исполнитель</th><th>Закрыта</th><th>Оплачена</th><th className="num">Сумма</th><th>Статус</th></tr></thead>
                    <tbody>{report.tasks.map((t) => (
                      <tr key={t.id}>
                        <td><Link to={taskUrl(t.code)}><b>{t.code}</b> {t.title}</Link></td>
                        <td>{t.assignee || 'Без исполнителя'}</td>
                        <td data-label="Закрыта ">{formatNumericDay(t.closed_at)}</td>
                        <td data-label={t.paid_at ? 'Оплачена ' : undefined}>{t.paid_at ? formatNumericDay(t.paid_at) : '—'}</td>
                        <td className="num">{formatMoney(t.price)}</td>
                        <td><StatusSelect value={t.status} disabled={!me} onChange={(status) => setStatus(t, status)} /></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </section>
            </>
          )}
          {person && wallets?.has(paying) && (
            <PayDialog
              person={person}
              tasks={report.tasks.filter((t) => t.status === 'done' && nameKey(t.assignee) === paying)}
              wallet={wallets.get(paying)}
              onClose={() => setPaying('')}
              onPaid={(message) => { setPaying(''); toast(message); load(); }}
            />
          )}
          <details className="panel"><summary>Текст для чата</summary><p className="report__text">{text}</p></details>
        </>
      )}
    </div>
  );
}
