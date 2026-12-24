import { api } from '../api.js';
import Modal from '../ui/Modal.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useSubmit } from '../ui/useSubmit.js';
import { walletInputError } from '../report/trust.js';
import { useAuth } from './AuthProvider.jsx';

function WalletForm() {
  const { me, setMe } = useAuth();
  const toast = useToast();
  const { submit, busy, error } = useSubmit(async (e) => {
    const form = e.target;
    const wallet = form.elements.wallet.value.trim();
    const problem = walletInputError(wallet);
    if (problem) throw new Error(problem);
    if (wallet === me.wallet) throw new Error('Этот адрес уже сохранён');
    if (!form.elements.current.value) throw new Error('Введите текущий пароль');
    const { user } = await api.saveWallet(form.elements.current.value, wallet);
    form.elements.current.value = '';
    setMe(user);
    toast(wallet ? 'Кошелёк сохранён' : 'Кошелёк убран');
  });
  return (
    <form className="form" onSubmit={submit}>
      <h3>Кошелёк для оплаты</h3>
      <label className="field"><span>Адрес USDT, сеть Tron (TRC20)</span><input name="wallet" defaultValue={me.wallet} placeholder="T…" autoComplete="off" autoCapitalize="off" spellCheck="false" /></label>
      <p className="hint">В Trust Wallet: USDT с пометкой TRC20 → «Получить» → скопировать адрес. Секретную фразу никогда никуда не вводите</p>
      <label className="field"><span>Текущий пароль</span><input name="current" type="password" autoComplete="current-password" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="modal__actions"><button className="btn btn--primary" disabled={busy}>Сохранить кошелёк</button></div>
    </form>
  );
}

export default function AccountDialog({ onClose }) {
  const { me } = useAuth();
  const toast = useToast();
  const { submit, busy, error } = useSubmit(async (e) => {
    const { current, password, repeat } = e.target.elements;
    if (!current.value) throw new Error('Введите текущий пароль');
    if (password.value.length < 10) throw new Error('Новый пароль должен быть не короче 10 символов');
    if (password.value !== repeat.value) throw new Error('Новые пароли не совпадают');
    await api.changePassword(current.value, password.value);
    onClose();
    toast('Пароль изменён. На других устройствах нужно войти заново');
  });
  return (
    <Modal title="Мой аккаунт" className="modal--small" onClose={onClose}>
      <p className="hint">{me.name} · логин {me.login}{me.is_admin && ' · администратор'}</p>
      <WalletForm />
      <form className="form form--next" onSubmit={submit}>
        <h3>Пароль</h3>
        <input name="username" defaultValue={me.login} autoComplete="username" hidden readOnly />
        <label className="field"><span>Текущий пароль</span><input name="current" type="password" autoComplete="current-password" /></label>
        <label className="field"><span>Новый пароль</span><input name="password" type="password" autoComplete="new-password" /></label>
        <label className="field"><span>Новый пароль ещё раз</span><input name="repeat" type="password" autoComplete="new-password" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal__actions">
          <button className="btn btn--primary" disabled={busy}>Сменить пароль</button>
        </div>
      </form>
    </Modal>
  );
}
