import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import { createRoot } from 'react-dom/client';
import SupportApp from '../apps/SupportApp.tsx';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import '../index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <SupportApp />
  </ErrorBoundary>,
);
