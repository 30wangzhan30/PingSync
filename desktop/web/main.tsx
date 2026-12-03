import React from 'react';
import ReactDOM from 'react-dom/client';
import '../src/styles/global.css';
import { WebApp } from '../src/web/WebApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WebApp />
  </React.StrictMode>,
);
