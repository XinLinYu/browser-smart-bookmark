import './style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { WelcomeApp } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <WelcomeApp />
    </StrictMode>,
  );
}
