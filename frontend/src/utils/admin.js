import { API_URLS } from '../utils';

/* Page /admin : le serveur répond 404 à tout compte non admin. */

async function call(url, options = {}) {
  const token = localStorage.getItem('access_token');
  if (!token) return { ok: false, status: 404, data: null };
  const res = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...options.headers },
  });
  let data = null;
  try { data = await res.json(); } catch { /* vide */ }
  return { ok: res.ok, status: res.status, data };
}

export const fetchAdminStats = (period, date) => call(`${API_URLS.adminStats}?period=${period}&date=${date}`);
export const fetchAdminUsers = (q = '') => call(`${API_URLS.adminUsers}?q=${encodeURIComponent(q)}`);
export const fetchAdminTeams = () => call(API_URLS.adminTeams);
export const clearTeamName = (id) => call(API_URLS.adminTeam(id), { method: 'DELETE' });
export const updateAdminUser = (id, changes) =>
  call(API_URLS.adminUser(id), { method: 'PATCH', body: JSON.stringify(changes) });
