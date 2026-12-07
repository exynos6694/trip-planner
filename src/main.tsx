import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// 글꼴은 직접 받아서 함께 배포한다 (CDN 없이, 쓰는 글자 묶음만 내려받음)
import 'wanted-sans/fonts/webfonts/variable/split/WantedSansVariable.css';
import './index.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
