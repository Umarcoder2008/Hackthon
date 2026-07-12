import { auth } from './firebase-config.js';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

// ── Toast utility (shared, inline for auth page) ─────────────────────────────
function showToast(type, title, message, duration = 4000) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const icons = {
    success: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    error:   `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
    warning: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    info:    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`
  };

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.style.setProperty('--toast-duration', `${duration}ms`);
  toast.innerHTML = `
    <div class="toast-icon">${icons[type] || icons.info}</div>
    <div class="toast-content">
      <div class="toast-title">${title}</div>
      ${message ? `<div class="toast-message">${message}</div>` : ''}
    </div>
    <button class="toast-dismiss" onclick="this.closest('.toast').remove()">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>
    <div class="toast-progress"></div>
  `;

  container.appendChild(toast);
  requestAnimationFrame(() => { requestAnimationFrame(() => { toast.classList.add('show'); }); });

  const timer = setTimeout(() => dismissToast(toast), duration);
  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', () => {
    setTimeout(() => dismissToast(toast), 1000);
  });
}

function dismissToast(toast) {
  toast.classList.add('hide');
  toast.addEventListener('transitionend', () => toast.remove(), { once: true });
}

// ── Redirect if already authenticated ────────────────────────────────────────
onAuthStateChanged(auth, (user) => {
  if (user) {
    window.location.href = 'dashboard.html';
  }
});

// ── Login Handler ─────────────────────────────────────────────────────────────
window.handleLogin = async function(e) {
  e.preventDefault();
  const btn   = document.getElementById('loginBtn');
  const email = document.getElementById('loginEmail').value.trim();
  const pass  = document.getElementById('loginPassword').value;

  btn.disabled = true;
  btn.innerHTML = `<span class="btn-loader"></span> Signing in…`;

  try {
    await signInWithEmailAndPassword(auth, email, pass);
    showToast('success', 'Welcome back!', 'Redirecting to your dashboard…');
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 800);
  } catch (err) {
    btn.disabled = false;
    btn.innerHTML = 'Sign In to MaintainIQ';
    showToast('error', 'Sign-in failed', friendlyAuthError(err.code));
  }
};

// ── Signup Handler ────────────────────────────────────────────────────────────
window.handleSignup = async function(e) {
  e.preventDefault();
  const btn       = document.getElementById('signupBtn');
  const firstName = document.getElementById('signupFirstName').value.trim();
  const lastName  = document.getElementById('signupLastName').value.trim();
  const email     = document.getElementById('signupEmail').value.trim();
  const pass      = document.getElementById('signupPassword').value;

  if (pass.length < 8) {
    showToast('warning', 'Password too short', 'Please use at least 8 characters.');
    return;
  }

  btn.disabled = true;
  btn.innerHTML = `<span class="btn-loader"></span> Creating account…`;

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: `${firstName} ${lastName}`.trim() });
    showToast('success', 'Account created!', 'Welcome to MaintainIQ.');
    setTimeout(() => { window.location.href = 'dashboard.html'; }, 800);
  } catch (err) {
    btn.disabled = false;
    btn.innerHTML = 'Create My Account';
    showToast('error', 'Registration failed', friendlyAuthError(err.code));
  }
};

// ── Error messages ────────────────────────────────────────────────────────────
function friendlyAuthError(code) {
  const map = {
    'auth/invalid-email':            'Please enter a valid email address.',
    'auth/user-not-found':           'No account found with that email.',
    'auth/wrong-password':           'Incorrect password. Please try again.',
    'auth/invalid-credential':       'Invalid credentials. Check your email and password.',
    'auth/email-already-in-use':     'That email is already registered. Try signing in.',
    'auth/weak-password':            'Please choose a stronger password.',
    'auth/too-many-requests':        'Too many attempts. Please wait and try again.',
    'auth/network-request-failed':   'Network error. Check your connection.',
  };
  return map[code] || 'An unexpected error occurred. Please try again.';
}
