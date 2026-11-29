import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { StatusPopup } from '../../components/NoticeProvider.jsx';

export default function AdminForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const notice = useMemo(() => {
    if (error) return { kind: 'error', title: denied ? 'Access denied' : undefined, text: error };
    if (done) return { kind: 'ok', title: 'Check your email', text: 'A reset link is on its way. It works once and expires in 30 minutes. Check your spam folder too.' };
    return null;
  }, [error, done, denied]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setDenied(false);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email } });
      setDone(true);
    } catch (err) {
      setDenied(err.status === 403);
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sec page-top">
      <div className="wrap">
        <form className="panel login" onSubmit={submit}>
          <StatusPopup s={notice} onClose={() => setError('')} />
          <div className="head">
            <span className="eyebrow">Trust admin</span>
            <h2>Forgot password</h2>
            <p>Enter your admin email. If it matches an account, we will send a link to set a new password.</p>
          </div>

          {done ? (
            <p className="muted">Check your email for the reset link. It works once and expires in 30 minutes.</p>
          ) : (
            <>
              <label className="field" htmlFor="fpEmail">
                Email
                <input
                  type="email"
                  id="fpEmail"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@brahmadev.org"
                />
              </label>
              <button className="btn primary" type="submit" disabled={busy}>
                {busy ? 'Sending…' : 'Send reset link'}
              </button>
            </>
          )}

          <div className="login-links">
            <Link to="/admin/login">← Back to sign in</Link>
          </div>
        </form>
      </div>
    </section>
  );
}
