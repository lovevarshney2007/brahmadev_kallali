import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { StatusPopup } from '../../components/NoticeProvider.jsx';
import PasswordInput from '../../components/PasswordInput.jsx';
import { api } from '../../api.js';

export default function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const notice = useMemo(() => (error ? { kind: 'error', text: error } : null), [error]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/login', { method: 'POST', body: { email, password } });
      navigate('/admin');
    } catch (err) {
      const msg = err.message || 'Email or password is incorrect.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sec page-top">
      <div className="wrap">
        <form className="panel login" onSubmit={submit}>
          <div className="head">
            <span className="eyebrow">Trust admin</span>
            <h2>Sign in</h2>
            <p>
              For trustees and office staff who record daan, expenses and moderate photos.
            </p>
          </div>

          <label className="field" htmlFor="email">
            Email
            <input
              type="email"
              id="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@brahmadev.org"
            />
          </label>

          <label className="field" htmlFor="password">
            Password
            <PasswordInput
              id="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          <div className="login-links">
            <Link to="/admin/forgot-password">Forgot password?</Link>
          </div>

          <StatusPopup s={notice} onClose={() => setError('')} />

          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </section>
  );
}
