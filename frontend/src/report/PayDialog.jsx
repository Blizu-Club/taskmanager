import { useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { api } from '../api.js';
import { formatDateTime, formatMoney, plural } from '../format.js';
import Modal from '../ui/Modal.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useSubmit } from '../ui/useSubmit.js';
import { payWithExtension } from './extension.js';
import { changedRecently, findNetwork, trustLink } from './trust.js';

function QrCode({ text }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M'); // 0 — размер подбирается сам
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { size: n, path: d };
  }, [text]);
  return (
    <svg className="pay__qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="QR-код для перевода" shapeRendering="crispEdges">
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#fff" /><path d={path} fill="#000" />
    </svg>
  );
}

// Оплата одному человеку. Перевод делают в Trust Wallet, здесь потом отмечают, что он сделан.
export default function PayDialog({ person, tasks, wallet, onClose, onPaid }) {
  const toast = useToast();
  const amount = person.to_pay;
  const network = findNetwork(wallet.network);
  const link = trustLink(wallet.network, wallet.wallet, amount);
  const copy = async (text, done) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch {
      toast('Браузер не дал скопировать. Выделите текст вручную', true);
    }
  };
  // Номер отправленного перевода помним в браузере: если закрыть окно и открыть снова,
  // трекер не предложит заплатить второй раз.
  const sentKey = `pay:${tasks.map((t) => t.code).join(',')}:${amount}`;
  const [sent, setSent] = useState(() => localStorage.getItem(sentKey));
  const extension = useSubmit(async () => {
    const hash = await payWithExtension(wallet.network, wallet.wallet, amount);
    localStorage.setItem(sentKey, hash);
    setSent(hash);
  });
  const sendAgain = () => {
    localStorage.removeItem(sentKey);
    setSent(null);
  };
  const { submit, busy, error } = useSubmit(async () => {
    await api.pay(tasks.map((t) => t.code), amount);
    localStorage.removeItem(sentKey);
    onPaid(`${person.name}: ${formatMoney(amount)}, отмечено как оплачено`);
  });

  return (
    <Modal title={`Оплата: ${person.name}`} className="modal--small" onClose={onClose}>
      <div className="pay">
        <p className="pay__sum">{formatMoney(amount)}</p>
        <p className="hint">{plural(tasks.length, 'задача', 'задачи', 'задач')}: {tasks.map((t) => t.code).join(', ')}</p>
        {changedRecently(wallet.changed_at) && (
          <p className="notice">Кошелёк указан {formatDateTime(wallet.changed_at)}. Перевод не вернуть, поэтому сверьте сеть и адрес с человеком лично</p>
        )}
        <div className="pay__address">
          <span className="hint">Сеть</span>
          <b className="pay__network">{network.label}</b>
          <span className="hint">Адрес</span>
          <b>{wallet.wallet}</b>
          <span className="pay__copy">
            <button type="button" className="btn btn--ghost btn--small" onClick={() => copy(wallet.wallet, 'Адрес скопирован')}>Скопировать адрес</button>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => copy(String(amount), 'Сумма скопирована')}>Скопировать сумму</button>
          </span>
        </div>
        {sent ? (
          <div className="notice pay__sent">
            <span>Перевод отправлен. Убедитесь, что он прошёл, и отметьте оплату ниже</span>
            <a href={network.tx + sent} target="_blank" rel="noreferrer">Посмотреть перевод</a>
            <button type="button" className="btn btn--ghost btn--small" onClick={sendAgain}>Не прошёл, отправить снова</button>
          </div>
        ) : (<>
        <button type="button" className="btn btn--primary pay__extension" disabled={extension.busy} onClick={extension.submit}>
          {extension.busy ? 'Подтвердите в окне Trust…' : 'Оплатить через Trust в этом браузере'}
        </button>
        {extension.error && <p className="form-error" role="alert">{extension.error}</p>}
        <div className="pay__scan">
          <QrCode text={link} />
          <p className="hint">Или с телефона: наведите камеру, откроется Trust Wallet с этим переводом</p>
        </div>
        <a className="btn btn--primary pay__open" href={link} target="_blank" rel="noreferrer">Открыть Trust Wallet</a>
        <p className="hint">Перед отправкой проверьте в Trust: монета USDT, сеть {network.label}, адрес и сумма</p>
        </>)}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="button" className={sent ? 'btn btn--primary' : 'btn btn--ghost'} disabled={busy || extension.busy} onClick={submit}>Я перевёл, отметить оплаченным</button>
      </div>
    </Modal>
  );
}
