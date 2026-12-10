import React, { useState } from 'react';
import { Lock, ArrowRight, ShieldCheck, Mail, KeyRound, ArrowLeft } from 'lucide-react';
import { apiRequest } from '../api';

export function LoginPage({ onLogin }) {
  const [mode, setMode] = useState('login'); // login | forgot | reset
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email, password }
      });
      onLogin(data.user);
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e) {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setDevOtp('');
    setLoading(true);
    try {
      const data = await apiRequest('/auth/forgot-password', {
        method: 'POST',
        body: { email }
      });
      setInfoMsg(data.message);
      if (data.devPreviewOtp) setDevOtp(data.devPreviewOtp);
      setMode('reset');
    } catch (err) {
      setError(err.message || 'Unable to send OTP');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: { email, otp: otp.trim(), newPassword }
      });
      setInfoMsg(data.message || 'Password updated! Sign in with your new password.');
      setDevOtp('');
      setOtp('');
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMode('login');
    } catch (err) {
      setError(err.message || 'Unable to reset password');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div style={{ marginBottom: 22, textAlign: 'center' }}>
          <div style={{ background: '#ffffff', padding: '12px 16px', borderRadius: 12, display: 'inline-block', marginBottom: 8 }}>
            <img
              src="/crm/koncept-logo.png"
              alt="Koncept Philosophy — Where Strategy Meets Trust"
              style={{ width: '100%', maxWidth: 260, height: 'auto', display: 'block' }}
            />
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Mutual Fund Distributor CRM · ARN-356395</p>
        </div>

        {mode === 'login' && (
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label className="field">
              Work Email / Gmail
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@konceptphilosophy.com"
                required
                autoFocus
              />
            </label>
            <label className="field">
              Password
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                required
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setInfoMsg('');
                  setDevOtp('');
                  setMode('forgot');
                }}
                style={{ background: 'none', border: 0, color: 'var(--primary)', fontSize: 12.5, fontWeight: 600 }}
              >
                Forgot password? Request Admin OTP
              </button>
            </div>

            {infoMsg && <div className="alert alert-pos">{infoMsg}</div>}
            {error && <div className="alert alert-neg">{error}</div>}

            <button className="btn btn-primary" type="submit" disabled={loading} style={{ padding: '11px 16px', marginTop: 2 }}>
              <Lock size={15} />
              {loading ? 'Signing in...' : 'Sign in to CRM'}
              <ArrowRight size={15} />
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Enter your registered CRM email. For security, the 6-digit reset OTP is sent <strong>only to the Admin&apos;s Gmail</strong> (not to staff emails).
            </div>
            <label className="field">
              Account Email to Reset
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="yourname@konceptphilosophy.com"
                required
                autoFocus
              />
            </label>

            {error && <div className="alert alert-neg">{error}</div>}

            <button className="btn btn-primary" type="submit" disabled={loading} style={{ padding: '11px 16px' }}>
              <Mail size={15} />
              {loading ? 'Sending OTP to Admin...' : 'Send 6-Digit OTP to Admin Gmail'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setError('');
                setMode('login');
              }}
            >
              <ArrowLeft size={14} /> Back to Sign In
            </button>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {infoMsg && <div className="alert alert-info">{infoMsg}</div>}
            {devOtp && (
              <div className="alert alert-warn">
                <span>
                  <strong>Dev Preview OTP:</strong> <code style={{ fontWeight: 800, fontSize: 15 }}>{devOtp}</code> (configure Gmail SMTP in Admin Settings for real email delivery)
                </span>
              </div>
            )}

            <label className="field">
              Email
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="field">
              6-Digit OTP (from Admin Gmail)
              <input
                className="input num"
                type="text"
                maxLength={6}
                pattern="\d{6}"
                placeholder="123456"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                autoFocus
              />
            </label>
            <label className="field">
              New Password (min 8 characters)
              <input
                className="input"
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </label>
            <label className="field">
              Confirm New Password
              <input
                className="input"
                type="password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </label>

            {error && <div className="alert alert-neg">{error}</div>}

            <button className="btn btn-primary" type="submit" disabled={loading} style={{ padding: '11px 16px' }}>
              <KeyRound size={15} />
              {loading ? 'Updating Password...' : 'Verify OTP & Change Password'}
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={handleRequestOtp} disabled={loading}>
                Resend OTP
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        <div style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} /> Role-Based Access Control
          </span>
          <a href="/" style={{ color: 'var(--primary)', fontWeight: 600 }}>
            Public Website →
          </a>
        </div>
      </div>
    </div>
  );
}
