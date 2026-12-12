import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.js';
import './index.css';
import { page } from './page.js';

// Publish the one page object (page.ts) on window, before React mounts, so
// the agent actions module (apps/web/public/site-actions.js, a plain script
// outside the Vite bundle) can call the same methods the page's own buttons
// call. The module scripts in index.html load this bundle first.
window.__repoExorcistPage = page;

const root = document.getElementById('root');
if (!root) throw new Error('No #root element found');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
