function showToast(msg, type = 'info') {
  const stack = document.getElementById('toast-stack');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

document.addEventListener('DOMContentLoaded', () => {
  const tabLogin = document.getElementById('tab-login');
  const tabReg = document.getElementById('tab-reg');
  const loginForm = document.getElementById('login-form');
  const regForm = document.getElementById('reg-form');

  const switchTab = (mode) => {
    const isLogin = mode === 'login';
    tabLogin.classList.toggle('active', isLogin);
    tabReg.classList.toggle('active', !isLogin);
    loginForm.style.display = isLogin ? 'block' : 'none';
    regForm.style.display = isLogin ? 'none' : 'block';
  };
  tabLogin.addEventListener('click', () => switchTab('login'));
  tabReg.addEventListener('click', () => switchTab('reg'));
  document.getElementById('fill-demo').addEventListener('click', () => {
    switchTab('login');
    document.getElementById('login-email').value = 'demo@codealpha.tech';
    document.getElementById('login-password').value = 'demo123';
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: document.getElementById('login-email').value.trim(),
        password: document.getElementById('login-password').value
      })
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error || 'Login failed', 'error');
    localStorage.setItem('tf_user', JSON.stringify(data.user));
    localStorage.setItem('tf_token', data.token);
    window.location.href = 'index.html';
  });

  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: document.getElementById('reg-name').value.trim(),
        email: document.getElementById('reg-email').value.trim(),
        password: document.getElementById('reg-password').value
      })
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error || 'Registration failed', 'error');
    localStorage.setItem('tf_user', JSON.stringify(data.user));
    localStorage.setItem('tf_token', data.token);
    window.location.href = 'index.html';
  });
});
