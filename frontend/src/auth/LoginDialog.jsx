import { api } from '../api.js';
import Modal from '../ui/Modal.jsx';
import { useSubmit } from '../ui/useSubmit.js';

export default function LoginDialog({ onClose, onLogin }) {
  const { submit, busy, error } = useSubmit(async (e) => {
    const { login, password } = e.target.elements;
    if (!login.value.trim() || !password.value) throw new Error('Введите логин и пароль');
    const { user } = await api.login(login.value.trim(), password.value);
    onLogin(user);
  });
  return (
    <Modal title="Вход" className="modal--small" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>Логин</span><input name="login" autoComplete="username" /></label>
        <label className="field"><span>Пароль</span><input name="password" type="password" autoComplete="current-password" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal__actions">
          <button className="btn btn--primary" disabled={busy}>Войти</button>
        </div>
      </form>
    </Modal>
  );
}
