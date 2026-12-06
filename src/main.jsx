import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('Markethub interface rendering failed:', error);
  }

  render() {
    if (this.state.failed) {
      return <main role="alert" style={{ minHeight: '100vh', display: 'grid', placeContent: 'center', gap: 16, padding: 24, textAlign: 'center', color: '#24372b', background: '#f7f7f2', fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Markethub a rencontré un problème</h1>
        <p style={{ maxWidth: 360, margin: 0, lineHeight: 1.5 }}>Tes données de compte restent enregistrées. Recharge l’application pour reprendre.</p>
        <button className="button button-dark" onClick={() => window.location.reload()}>Recharger Markethub</button>
      </main>;
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary><App /></AppErrorBoundary>
  </React.StrictMode>,
);
