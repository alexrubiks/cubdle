import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import "./index.css";
import App from './App';
import 'leaflet/dist/leaflet.css';
import { Analytics } from '@vercel/analytics/react';
import { initStorage } from './utils/localProgress';

// Ménage du localStorage, une seule fois au démarrage
initStorage();

ReactDOM.createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <App />
    <Analytics />
  </BrowserRouter>
);