import { captureGlassOrigin } from './hooks/useGlassOrigin';
import './desktop-window.css';
import { isDesktopApp } from './lib/desktopPlatform';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './desktop-workspace.css';
import './components/GlassButtons.css';
import { registerAppServiceWorker } from './lib/serviceWorkerUpdate.ts';
import { initializePhoneLayout } from './hooks/usePhoneLayout';
import { initializeDeviceLayout } from './lib/device.ts';
import { capturePushNotificationOpen } from './lib/notificationOpenTracking';
import {
  clearExpiredRouteRecoveryMarker,
  installVitePreloadFailureLogging,
  RouteRecoveryBoundary,
} from './components/RouteRecoveryBoundary.tsx';

if (isDesktopApp()) document.documentElement.dataset.desktopApp = 'true';
initializeDeviceLayout();
const stopPhoneLayout = initializePhoneLayout();
if (import.meta.hot) import.meta.hot.dispose(stopPhoneLayout);
document.addEventListener('click', captureGlassOrigin, true);
if (import.meta.hot) import.meta.hot.dispose(() => document.removeEventListener('click', captureGlassOrigin, true));
capturePushNotificationOpen();
installVitePreloadFailureLogging();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouteRecoveryBoundary>
      <App />
    </RouteRecoveryBoundary>
  </StrictMode>
);

registerAppServiceWorker();
clearExpiredRouteRecoveryMarker();
