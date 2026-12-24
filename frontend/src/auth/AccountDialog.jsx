import { api } from '../api.js';
import Modal from '../ui/Modal.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useSubmit } from '../ui/useSubmit.js';
import { useAuth } from './AuthProvider.jsx';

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
      <form className="form" onSubmit={submit}>
        <p className="hint">{me.name} · логин {me.login}{me.is_admin && ' · администратор'}</p>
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
