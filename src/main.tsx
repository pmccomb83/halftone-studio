import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// Stop pinch zoom on browsers that still allow it, such as iOS Safari.
document.addEventListener('gesturestart', (event) => event.preventDefault());
document.addEventListener('gesturechange', (event) => event.preventDefault());

createRoot(document.getElementById('root')!).render(<App />);
