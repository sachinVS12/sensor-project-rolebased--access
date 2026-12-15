import SensorsIllustration from './SensorsIllustration';
import ToastContainer from '../common/ToastContainer';
import { LOGIN_SHELL, LOGIN_ART, LOGIN_ART_INNER, LOGIN_ART_IMAGE, LOGIN_ART_H1, LOGIN_ART_P, LOGIN_PANEL, LOGIN_LOGO } from './authClasses';

// The login screen frame: LoRaWAN illustration on the left, the card (children) on the right.
// Used by the login, forgot password and reset password pages.
export default function AuthShell({ children }) {
    return (
        <div className={LOGIN_SHELL}>
            <ToastContainer />

            <aside className={LOGIN_ART} aria-hidden="false">
                <div className={LOGIN_ART_INNER}>
                    <div>
                        <h1 className={LOGIN_ART_H1}>LoRaWAN Sensor Monitoring</h1>
                        <p className={LOGIN_ART_P}>Live data from your sensors, gateways and devices in one place.</p>
                    </div>
                    <div className={LOGIN_ART_IMAGE}><SensorsIllustration /></div>
                </div>
            </aside>

            <main className={LOGIN_PANEL}>
                {children}
            </main>
        </div>
    );
}

export function authIcon(children) {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
    );
}

export function AuthLogo({ children }) {
    return (
        <div className={LOGIN_LOGO} aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {children}
            </svg>
        </div>
    );
}
