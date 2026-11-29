import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api.js';
import { StatusPopup } from '../../components/NoticeProvider.jsx';
import PasswordInput from '../../components/PasswordInput.jsx';

const RULE = 'At least 12 characters with uppercase, lowercase, a number and a special character (@$!%*?&._-).';

export default function AdminResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const notice = useMemo(() => {
    if (error) return { kind: 'error', text: error };
    if (done) return { kind: 'ok', text: 'Password updated. You can now sign in.' };
    if (!token) return { kind: 'error', text: 'This reset link is incomplete. Please request a new one.' };
    return null;
  }, [error, done, token]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sec page-top">
      <div className="wrap">
        <form className="panel login" onSubmit={submit}>
          <StatusPopup s={notice} onClose={() => { if (done) navigate('/admin/login', { replace: true }); else setError(''); }} />
          <div className="head">
            <span className="eyebrow">Trust admin</span>
            <h2>Set a new password</h2>
            <p>{RULE}</p>
          </div>

          {!token ? (
            <p className="muted">This reset link is incomplete.</p>
          ) : done ? (
            <p className="muted">Password updated. Taking you to sign in…</p>
          ) : (
            <>
              <label className="field" htmlFor="rpNew">
                New password
                <PasswordInput id="rpNew" autoComplete="new-password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <label className="field" htmlFor="rpConfirm">
                Confirm new password
                <PasswordInput id="rpConfirm" autoComplete="new-password" required minLength={12} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </label>
              <button className="btn primary" type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Update password'}
              </button>
            </>
          )}

          <div className="login-links">
            {error && /invalid|expired/i.test(error)
              ? <Link to="/admin/forgot-password">Request a new link</Link>
              : <Link to="/admin/login">← Back to sign in</Link>}
          </div>
        </form>
      </div>
    </section>
  );
}
