/**
 * Google OAuth via Google Identity Services (GIS).
 * No backend needed — token stays client-side.
 */

// TODO: Replace with your OAuth Client ID (Web application type)
// Configure authorized JS origins in Google Cloud Console:
//   - http://localhost (for dev)
//   - https://nearohen.github.io (for production)
const CLIENT_ID = '184591155206-3b7j1jh4n904gqf4mdpkcggj8g37qh3m.apps.googleusercontent.com';

const SCOPES = 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email';

let tokenClient = null;
let accessToken = localStorage.getItem('sk_access_token') || null;
let currentUser = JSON.parse(localStorage.getItem('sk_user') || 'null');

function initAuth() {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPES,
    callback: handleTokenResponse,
  });
}

function handleTokenResponse(response) {
  if (response.error) {
    console.error('OAuth error:', response.error);
    return;
  }
  accessToken = response.access_token;
  localStorage.setItem('sk_access_token', accessToken);

  // Fetch user info
  fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
    .then((r) => r.json())
    .then((user) => {
      currentUser = user;
      localStorage.setItem('sk_user', JSON.stringify(user));
      if (typeof onSignIn === 'function') onSignIn(user);
    })
    .catch((err) => console.error('Failed to get user info:', err));
}

function signIn() {
  if (!tokenClient) initAuth();
  tokenClient.requestAccessToken({ prompt: 'consent' });
}

function signOut() {
  if (accessToken) {
    google.accounts.oauth2.revoke(accessToken);
  }
  accessToken = null;
  currentUser = null;
  localStorage.removeItem('sk_access_token');
  localStorage.removeItem('sk_user');
  if (typeof onSignOut === 'function') onSignOut();
}

function getAccessToken() {
  return accessToken;
}

function getCurrentUser() {
  return currentUser;
}

function isSignedIn() {
  return !!accessToken;
}

// Verify token is still valid
async function verifyToken() {
  if (!accessToken) return false;
  try {
    const resp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      signOut();
      return false;
    }
    return true;
  } catch {
    signOut();
    return false;
  }
}
