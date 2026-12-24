import './ui/styles.css';
import { startApp } from './ui/app';
import { registerServiceWorker } from './pwa';

registerServiceWorker();
void startApp();
