import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';
import { TourPage } from './tour/TourPage.tsx';

const tourId = new URLSearchParams(location.search).get('tour');

createRoot(document.getElementById('root')!).render(<StrictMode>{tourId ? <TourPage tourId={tourId} /> : <App />}</StrictMode>);
