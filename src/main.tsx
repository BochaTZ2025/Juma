import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { testConnection } from './firebase';

void testConnection();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
