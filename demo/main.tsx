// Runs first, so the dashboard's first request is already answered in the browser.
import './backend.ts';
import '../src/main.tsx';
import { createRoot } from 'react-dom/client';
import DemoBar from './DemoBar.tsx';
import './demo.css';

createRoot(document.getElementById('demo-bar')!).render(<DemoBar siteUrl={import.meta.env.DEMO_SITE_URL} />);
