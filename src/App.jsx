import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import SocialFeed from './SocialFeed.jsx';
import { useLanguage } from './i18n.js';
import {
  ArrowDownUp,
  ArrowRight,
  BadgeCheck,
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Heart,
  Home,
  MapPin,
  MessageCircle,
  Menu,
  Download,
  ShoppingBag,
  Send,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Tag,
  X,
  UserRound,
  LogOut,
  Users,
} from 'lucide-react';

const categories = [
  { name: 'Tout voir', emoji: '✳' },
  { name: 'Mode', emoji: '◌' },
  { name: 'Maison', emoji: '⌂' },
  { name: 'Électronique', emoji: '▣' },
  { name: 'Beauté', emoji: '✦' },
  { name: 'Artisanat', emoji: '✳' },
  { name: 'Autres', emoji: '＋' },
];

const sampleProducts = [
  {
    id: 's1', title: 'Sac tissé Soleil', category: 'Mode', price: 48, currency: 'USD',
    city: 'Port-au-Prince', country: 'Haïti', seller: 'Atelier Lakay', verified: true,
    image: 'https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=900&q=85',
    badge: 'Fait main', color: 'sand',
  },
  {
    id: 's2', title: 'Lampe en céramique', category: 'Maison', price: 72, currency: 'EUR',
    city: 'Marseille', country: 'France', seller: 'Maison Miro', verified: true,
    image: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=85',
    badge: 'Pièce unique', color: 'blue',
  },
  {
    id: 's3', title: 'Casque Studio One', category: 'Électronique', price: 89, currency: 'USD',
    city: 'Miami', country: 'États-Unis', seller: 'Soundline', verified: false,
    image: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=85',
    badge: 'Très bon état', color: 'peach',
  },
  {
    id: 's4', title: 'Huile de karité pure', category: 'Beauté', price: 18, currency: 'CAD',
    city: 'Montréal', country: 'Canada', seller: 'Naya Nature', verified: true,
    image: 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=900&q=85',
    badge: 'Naturel', color: 'green',
  },
  {
    id: 's5', title: 'Boucles d’oreilles Lalin', category: 'Artisanat', price: 34, currency: 'USD',
    city: 'Cap-Haïtien', country: 'Haïti', seller: 'Ti Kreyasyon', verified: true,
    image: 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=900&q=85',
    badge: 'Fait main', color: 'lilac',
  },
  {
    id: 's6', title: 'Vase Terre rouge', category: 'Maison', price: 55, currency: 'DOP',
    city: 'Santo Domingo', country: 'République dominicaine', seller: 'Taller Forma', verified: false,
    image: 'https://images.unsplash.com/photo-1578500494198-246f612d3b3d?auto=format&fit=crop&w=900&q=85',
    badge: 'Nouveau', color: 'terracotta',
  },
  {
    id: 's7', title: 'Chemise lin naturel', category: 'Mode', price: 62, currency: 'EUR',
    city: 'Lyon', country: 'France', seller: 'Émile Studio', verified: true,
    image: 'https://images.unsplash.com/photo-1598033129183-c4f50c736f10?auto=format&fit=crop&w=900&q=85',
    badge: 'Petite série', color: 'cream',
  },
  {
    id: 's8', title: 'Carnet illustré Kòkò', category: 'Artisanat', price: 15, currency: 'HTG',
    city: 'Les Cayes', country: 'Haïti', seller: 'Papye Lakay', verified: false,
    image: 'https://images.unsplash.com/photo-1531346878377-a5be20888e57?auto=format&fit=crop&w=900&q=85',
    badge: 'Création locale', color: 'yellow',
  },
];

const currencies = ['USD', 'HTG', 'EUR', 'CAD', 'DOP'];
const favoritesKey = 'rinivo-favorites-v1';
const legacyFavoritesKey = 'markethub-favorites-v1';
const themeStorageKey = 'rinivo-theme-v1';
const defaultPrivacySettings = { discoverable: true, showCountry: true, messagePermission: 'everyone', theme: 'classic' };
const apiBase = (import.meta.env.DEV ? '' : import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

function storedFavorites() {
  try {
    const current = localStorage.getItem(favoritesKey);
    const previous = current === null ? localStorage.getItem(legacyFavoritesKey) : null;
    const parsed = JSON.parse(current ?? previous ?? '[]');
    if (Array.isArray(parsed)) return [...new Set(parsed.filter((id) => typeof id === 'string' && id.length > 0))].slice(0, 300);
  } catch { /* Continue with an empty local favorites list. */ }
  return [];
}

function clearStoredFavorites() {
  try {
    localStorage.removeItem(favoritesKey);
    localStorage.removeItem(legacyFavoritesKey);
  } catch { /* The account copy remains authoritative after a successful sync. */ }
}

async function syncFavoritesToAccount(productIds) {
  return api('/favorites', { method: 'PUT', body: { productIds } });
}

async function api(path, options = {}) {
  if (Capacitor.isNativePlatform() && !apiBase) {
    throw new Error('L’adresse du serveur Rinivo n’est pas configurée dans cette version.');
  }
  if (/\.supabase\.co\/functions\/v1\//i.test(apiBase) && !supabasePublishableKey) {
    throw new Error('La clé publique Supabase manque dans cette version de Rinivo.');
  }
  const method = options.method || 'GET';
  const headers = supabasePublishableKey ? { apikey: supabasePublishableKey } : {};
  if (method !== 'GET') {
    headers['X-Rinivo-Request'] = '1';
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  }
  let response;
  try {
    response = await fetch(`${apiBase}/api${path}`, {
      method,
      credentials: 'include',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (error) {
    if (error instanceof TypeError || error?.message === 'Failed to fetch') {
      throw new Error(globalThis.navigator?.onLine === false
        ? 'Tu es hors ligne. Reconnecte-toi avant de réessayer.'
        : 'Impossible de joindre le serveur Rinivo. Vérifie ta connexion puis réessaie.');
    }
    throw error;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 429) throw new Error('Trop d’actions en peu de temps. Réessaie dans quelques minutes.');
    if (response.status >= 500 && !data.error) throw new Error('Le serveur Rinivo rencontre un problème temporaire. Réessaie dans quelques instants.');
    throw new Error(data.error || 'La demande n’a pas abouti.');
  }
  return data;
}

function imageSource(image) {
  if (!image) return '';
  return image.startsWith('http') ? image : `${apiBase}${image}`;
}

function formatPrice(value, currency) {
  try {
    return new Intl.NumberFormat('fr', {
      style: 'currency', currency, maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${value} ${currency}`;
  }
}

function presenceLabel(lastSeenAt, language, t) {
  const timestamp = Date.parse(lastSeenAt || '');
  if (!Number.isFinite(timestamp)) return { online: false, label: t('Hors ligne') };
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed <= 150_000) return { online: true, label: t('En ligne') };

  const locale = language === 'zh' ? 'zh-CN' : language;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return { online: false, label: `${t('Dernière activité : ')}${relative.format(-minutes, 'minute')}` };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { online: false, label: `${t('Dernière activité : ')}${relative.format(-hours, 'hour')}` };
  return { online: false, label: `${t('Dernière activité : ')}${relative.format(-Math.floor(hours / 24), 'day')}` };
}

export default function App() {
  const { language, setLanguage, t } = useLanguage();
  const resetTokenFromUrl = new URLSearchParams(window.location.search).get('resetToken') || '';
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem(themeStorageKey) === 'blue' ? 'blue' : 'classic'; }
    catch { return 'classic'; }
  });
  const [themeSyncError, setThemeSyncError] = useState('');
  const [products, setProducts] = useState(sampleProducts);
  const [favorites, setFavorites] = useState(storedFavorites);
  const [user, setUser] = useState(null);
  const [following, setFollowing] = useState([]);
  const [apiReady, setApiReady] = useState(false);
  const [apiError, setApiError] = useState('');
  const [networkOnline, setNetworkOnline] = useState(() => globalThis.navigator?.onLine !== false);
  const [category, setCategory] = useState('Tout voir');
  const [query, setQuery] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');
  const [globalSearchResults, setGlobalSearchResults] = useState({ users: [], products: [] });
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState('');
  const globalSearchWrapRef = useRef(null);
  const [country, setCountry] = useState('Partout');
  const [showFavorites, setShowFavorites] = useState(false);
  const [showFollowing, setShowFollowing] = useState(false);
  const [sellOpen, setSellOpen] = useState(false);
  const [accountTypeOpen, setAccountTypeOpen] = useState(false);
  const [accountTypeTarget, setAccountTypeTarget] = useState('buyer');
  const [accountTypeBusy, setAccountTypeBusy] = useState(false);
  const [accountTypeError, setAccountTypeError] = useState('');
  const [openSellAfterRoleChange, setOpenSellAfterRoleChange] = useState(false);
  const [privacySettings, setPrivacySettings] = useState(defaultPrivacySettings);
  const [settingsDraft, setSettingsDraft] = useState(defaultPrivacySettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [authOpen, setAuthOpen] = useState(Boolean(resetTokenFromUrl));
  const [authMode, setAuthMode] = useState(resetTokenFromUrl ? 'reset' : 'login');
  const [recoveryToken, setRecoveryToken] = useState(resetTokenFromUrl);
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [recoveryLink, setRecoveryLink] = useState('');
  const [pendingIntent, setPendingIntent] = useState(null);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [messageError, setMessageError] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [messageSearchResults, setMessageSearchResults] = useState([]);
  const [messageSearchLoading, setMessageSearchLoading] = useState(false);
  const [messageSearchError, setMessageSearchError] = useState('');
  const [deletingMessageId, setDeletingMessageId] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [sellerProfile, setSellerProfile] = useState(null);
  const [orderProduct, setOrderProduct] = useState(null);
  const [orderQuantity, setOrderQuantity] = useState(1);
  const [orderFulfillmentMethod, setOrderFulfillmentMethod] = useState('pickup');
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [orderReceipt, setOrderReceipt] = useState(null);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [orderUpdatingId, setOrderUpdatingId] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuPanelRef = useRef(null);
  const menuToggleRef = useRef(null);
  const [activeTab, setActiveTab] = useState('feed');
  const [feedAction, setFeedAction] = useState(null);
  const [feedRefresh, setFeedRefresh] = useState(0);
  const [photoPreview, setPhotoPreview] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const handleOnline = () => setNetworkOnline(true);
    const handleOffline = () => setNetworkOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(themeStorageKey, theme); } catch { /* Keep the selected theme for this session. */ }
  }, [theme]);

  useEffect(() => {
    if (!recoveryToken) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('resetToken')) return;
    url.searchParams.delete('resetToken');
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  }, []);

  useEffect(() => {
    if (!user?.id) return undefined;
    let active = true;
    let sending = false;
    let lastHeartbeatAt = 0;
    const heartbeat = () => {
      const now = Date.now();
      if (!active || sending || document.visibilityState === 'hidden' || now - lastHeartbeatAt < 60_000) return;
      lastHeartbeatAt = now;
      sending = true;
      api('/presence', { method: 'POST' }).catch(() => {}).finally(() => { sending = false; });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') heartbeat();
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 60_000);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', heartbeat);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', heartbeat);
    };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    const sessionLoad = api('/session').then(async (session) => {
      if (!active) return;
      setUser(session.user || null);
      setFollowing(session.following || []);
      setPrivacySettings(session.settings || defaultPrivacySettings);
      if (session.user) {
        setTheme(session.settings?.theme === 'blue' ? 'blue' : 'classic');
        try {
          const synced = await syncFavoritesToAccount(storedFavorites());
          clearStoredFavorites();
          if (active) setFavorites(synced.favorites || []);
        } catch {
          if (active) setFavorites(session.favorites || []);
        }
      }
    }).catch(() => {
      if (active) setApiError('La session n’a pas pu être vérifiée. Réessaie en touchant ton profil.');
    });
    const productLoad = api('/products').then((market) => {
      if (active) setProducts(market.products || []);
    }).catch(() => {
      if (active) setApiError('Le serveur Rinivo est indisponible. Les annonces affichées sont un aperçu.');
    });
    Promise.allSettled([sessionLoad, productLoad]).finally(() => {
      if (active) setApiReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const term = globalSearch.trim();
    if (term.length < 2) {
      setGlobalSearchResults({ users: [], products: [] });
      setGlobalSearchLoading(false);
      setGlobalSearchError('');
      return undefined;
    }
    let active = true;
    setGlobalSearchLoading(true);
    setGlobalSearchError('');
    const timer = window.setTimeout(() => {
      api(`/search?q=${encodeURIComponent(term)}`)
        .then((results) => { if (active) setGlobalSearchResults(results); })
        .catch((error) => { if (active) setGlobalSearchError(error.message || 'La recherche est indisponible.'); })
        .finally(() => { if (active) setGlobalSearchLoading(false); });
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [globalSearch]);

  useEffect(() => {
    const term = messageSearch.trim();
    if (!messagesOpen || term.length < 2) {
      setMessageSearchResults([]);
      setMessageSearchLoading(false);
      setMessageSearchError('');
      return undefined;
    }
    let active = true;
    setMessageSearchLoading(true);
    setMessageSearchError('');
    const timer = window.setTimeout(() => {
      api(`/search?q=${encodeURIComponent(term)}`)
        .then((result) => { if (active) setMessageSearchResults(Array.isArray(result.users) ? result.users : []); })
        .catch((error) => { if (active) setMessageSearchError(error.message || 'La recherche de membres est indisponible.'); })
        .finally(() => { if (active) setMessageSearchLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [messageSearch, messagesOpen]);

  useEffect(() => {
    if (!globalSearchOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!globalSearchWrapRef.current?.contains(event.target)) setGlobalSearchOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [globalSearchOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const previousFocus = document.activeElement;
    const panel = menuPanelRef.current;
    const focusable = () => [...(panel?.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || [])];
    focusable()[0]?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [mobileMenuOpen]);

  const countries = useMemo(
    () => ['Partout', ...new Set(products.map((product) => product.country))],
    [products],
  );
  const filteredProducts = useMemo(() => products.filter((product) => {
    const terms = `${product.title} ${product.category} ${product.description || ''} ${product.city} ${product.country} ${product.seller}`.toLocaleLowerCase();
    return (category === 'Tout voir' || product.category === category)
      && (!query || terms.includes(query.toLocaleLowerCase()))
      && (country === 'Partout' || product.country === country)
      && (!showFavorites || favorites.includes(product.id))
      && (!showFollowing || following.includes(product.sellerId));
  }), [products, category, query, country, showFavorites, favorites, showFollowing, following]);

  async function toggleFavorite(id) {
    const isFavorite = favorites.includes(id);
    if (user?.id) {
      try {
        await api(`/favorites/${encodeURIComponent(id)}`, { method: isFavorite ? 'DELETE' : 'POST' });
      } catch (error) {
        setNotice(error.message || 'Le favori n’a pas pu être mis à jour.');
        window.setTimeout(() => setNotice(''), 3500);
        return;
      }
    }
    const next = favorites.includes(id) ? favorites.filter((item) => item !== id) : [...favorites, id];
    setFavorites(next);
    if (!user?.id) {
      try { localStorage.setItem(favoritesKey, JSON.stringify(next)); } catch { /* Favorites remain in this session. */ }
    }
  }

  function requireAccount(mode = 'login', intent = null) {
    setAuthMode(mode);
    setShowPassword(false);
    setAuthError('');
    setPendingIntent(intent);
    setAuthOpen(true);
  }

  async function updateTheme(nextTheme) {
    if (!['classic', 'blue'].includes(nextTheme)) return;
    const previousTheme = theme;
    setThemeSyncError('');
    setTheme(nextTheme);
    if (!user) return;
    try {
      const result = await api('/settings/theme', { method: 'POST', body: { theme: nextTheme } });
      setTheme(result.theme === 'blue' ? 'blue' : 'classic');
      setPrivacySettings((current) => ({ ...current, theme: result.theme }));
    } catch {
      setTheme(previousTheme);
      setThemeSyncError('Le thème n’a pas pu être synchronisé avec ton compte.');
    }
  }

  async function requireSignedInSession(intent) {
    if (user) return { user, following, favorites, settings: privacySettings };
    try {
      const session = await api('/session');
      if (session.user) {
        setUser(session.user);
        setFollowing(session.following || []);
        setFavorites(session.favorites || []);
        setPrivacySettings(session.settings || defaultPrivacySettings);
        setTheme(session.settings?.theme === 'blue' ? 'blue' : 'classic');
        return session;
      }
    } catch { /* Show sign-in below; do not confuse a session lookup failure with a new account. */ }
    requireAccount('login', intent);
    return null;
  }

  function openSell() {
    if (!user) return requireAccount('register', { type: 'sell' });
    if (user.accountType !== 'seller') {
      showAccountTypeSettings('seller', true);
      return;
    }
    setNotice('');
    setSellOpen(true);
  }

  function showAccountTypeSettings(target = user?.accountType || 'buyer', openListingAfter = false) {
    setAccountTypeTarget(target);
    setAccountTypeError('');
    setOpenSellAfterRoleChange(openListingAfter);
    setAccountTypeOpen(true);
  }

  async function openPrivacySettings() {
    const session = await requireSignedInSession({ type: 'settings' });
    if (!session) return;
    setSettingsDraft({ ...(session.settings || privacySettings || defaultPrivacySettings) });
    setSettingsError('');
    setSettingsOpen(true);
  }

  function openMenuSection(tab) {
    setMobileMenuOpen(false);
    setShowFavorites(false);
    setShowFollowing(false);
    setActiveTab(tab);
    if (tab === 'feed') setFeedAction({ type: 'home-feed', nonce: Date.now() });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openMenuFavorites() {
    setMobileMenuOpen(false);
    setActiveTab('market');
    setShowFavorites(true);
    setShowFollowing(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function openMenuFollowing() {
    setMobileMenuOpen(false);
    setActiveTab('market');
    const session = await requireSignedInSession({ type: 'following' });
    if (!session) return;
    setShowFollowing(true);
    setShowFavorites(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function openMenuProfile() {
    setMobileMenuOpen(false);
    await openProfileFeed();
  }

  async function openMenuAccountType() {
    setMobileMenuOpen(false);
    const session = await requireSignedInSession({ type: 'account-type' });
    if (!session) return;
    showAccountTypeSettings(session.user.accountType);
  }

  async function openMenuMessages() {
    setMobileMenuOpen(false);
    await openMessages();
  }

  async function savePrivacySettings(event) {
    event.preventDefault();
    setSettingsSaving(true);
    setSettingsError('');
    try {
      const result = await api('/settings/privacy', { method: 'POST', body: settingsDraft });
      setPrivacySettings(result.settings);
      setSettingsDraft(result.settings);
      setSettingsOpen(false);
      setNotice('Tes paramètres de confidentialité sont enregistrés.');
      window.setTimeout(() => setNotice(''), 3500);
    } catch (error) {
      setSettingsError(error.message || 'Les paramètres n’ont pas pu être enregistrés.');
    } finally {
      setSettingsSaving(false);
    }
  }

  async function saveAccountType() {
    setAccountTypeBusy(true);
    setAccountTypeError('');
    try {
      const result = await api('/account/type', { method: 'POST', body: { accountType: accountTypeTarget } });
      setUser(result.user);
      setAccountTypeOpen(false);
      if (openSellAfterRoleChange && accountTypeTarget === 'seller') setSellOpen(true);
      setOpenSellAfterRoleChange(false);
      setNotice(accountTypeTarget === 'seller' ? 'Ton compte vendeur est activé.' : 'Ton compte utilisateur normal est activé.');
      window.setTimeout(() => setNotice(''), 3500);
    } catch (error) {
      setAccountTypeError(error.message);
    } finally {
      setAccountTypeBusy(false);
    }
  }

  function openFollowing() {
    if (!user) return requireAccount('login', { type: 'following' });
    setShowFollowing((current) => !current);
    setShowFavorites(false);
  }

  async function openProfileFeed() {
    setActiveTab('feed');
    const session = await requireSignedInSession({ type: 'profile' });
    if (!session) return;
    setFeedAction({ type: 'profile', profile: session.user, nonce: Date.now() });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openSearchUser(profile) {
    setGlobalSearchOpen(false);
    setActiveTab('feed');
    setFeedAction({ type: 'profile', profile, nonce: Date.now() });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function submitGlobalSearch(event) {
    event.preventDefault();
    const term = globalSearch.trim();
    if (term.length < 2) {
      setGlobalSearchOpen(true);
      return;
    }
    setQuery(term);
    setCategory('Tout voir');
    setCountry('Partout');
    setShowFavorites(false);
    setShowFollowing(false);
    setActiveTab('market');
    setGlobalSearchOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openFeedComposer() {
    setActiveTab('feed');
    if (!user) return requireAccount('register', { type: 'post' });
    setFeedAction({ type: 'post', nonce: Date.now() });
  }

  async function submitAuth(event) {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    setAuthSuccess('');
    setRecoveryLink('');
    const form = new FormData(event.currentTarget);
    if (authMode === 'forgot') {
      try {
        const result = await api('/forgot-password', {
          method: 'POST',
          body: { email: String(form.get('email') || '').trim() },
        });
        setAuthSuccess(result.message || 'Si un compte correspond à cette adresse, un lien de récupération sera envoyé.');
        setRecoveryLink(result.resetUrl || '');
      } catch (error) {
        setAuthError(error.message);
      } finally {
        setAuthBusy(false);
      }
      return;
    }
    if (authMode === 'reset') {
      const password = String(form.get('password') || '');
      const confirmPassword = String(form.get('confirmPassword') || '');
      if (password !== confirmPassword) {
        setAuthError('Les deux mots de passe ne correspondent pas.');
        setAuthBusy(false);
        return;
      }
      try {
        const result = await api('/reset-password', {
          method: 'POST',
          body: { token: recoveryToken, password },
        });
        setRecoveryToken('');
        setAuthMode('login');
        setAuthSuccess(result.message || 'Mot de passe changé. Connecte-toi avec le nouveau.');
        setPendingIntent(null);
      } catch (error) {
        setAuthError(error.message);
      } finally {
        setAuthBusy(false);
      }
      return;
    }
    const body = {
      email: String(form.get('email') || '').trim(),
      password: String(form.get('password') || ''),
    };
    if (authMode === 'register') {
      body.displayName = String(form.get('displayName') || '').trim();
      body.country = String(form.get('country') || '').trim();
      body.accountType = String(form.get('accountType') || 'buyer');
    }
    try {
      const result = await api(authMode === 'register' ? '/register' : '/login', { method: 'POST', body });
      let accountFavorites = result.favorites || [];
      try {
        const synced = await syncFavoritesToAccount(storedFavorites());
        accountFavorites = synced.favorites || accountFavorites;
        clearStoredFavorites();
      } catch { /* Keep account access available if favorites cannot sync yet. */ }
      setUser(result.user);
      setFollowing(result.following || []);
      setFavorites(accountFavorites);
      setPrivacySettings(result.settings || defaultPrivacySettings);
      setTheme(result.settings?.theme === 'blue' ? 'blue' : 'classic');
      setThemeSyncError('');
      setAuthOpen(false);
      setNotice(authMode === 'register' ? 'Ton compte Rinivo est prêt.' : 'Tu es connecté.');
      setAuthSuccess('');
      window.setTimeout(() => setNotice(''), 3500);
      const intent = pendingIntent;
      setPendingIntent(null);
      if (intent) {
        try {
          await continueAfterAuth(intent, result);
        } catch (error) {
          if (intent.type === 'messages' || intent.type === 'message') setMessageError(error.message);
          setNotice(error.message);
        }
      }
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function logout() {
    try { await api('/logout', { method: 'POST' }); } catch { /* Clear the local view even if the API is unavailable. */ }
    setUser(null);
    setFollowing([]);
    setFavorites(storedFavorites());
    setPrivacySettings(defaultPrivacySettings);
    setSettingsOpen(false);
    setMessagesOpen(false);
    setOrdersOpen(false);
    setConversations([]);
    setOrders([]);
    setActiveConversationId('');
    setMessages([]);
    setPendingIntent(null);
    setMobileMenuOpen(false);
    setNotice('Tu es déconnecté.');
    window.setTimeout(() => setNotice(''), 3000);
  }

  async function toggleFollow(product) {
    if (!user) return requireAccount('login', { type: 'follow', product });
    if (!product.sellerId || product.sellerId === user.id) return;
    const isFollowing = following.includes(product.sellerId);
    try {
      await api(`/follows/${encodeURIComponent(product.sellerId)}`, { method: isFollowing ? 'DELETE' : 'POST' });
      setFollowing((current) => isFollowing
        ? current.filter((id) => id !== product.sellerId)
        : [...new Set([...current, product.sellerId])]);
      setNotice(isFollowing ? `Tu ne suis plus ${product.seller}.` : `Tu suis maintenant ${product.seller}.`);
      window.setTimeout(() => setNotice(''), 3000);
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function refreshConversations() {
    const result = await api('/conversations');
    setConversations(result.conversations || []);
    return result.conversations || [];
  }

  async function openMessages() {
    const session = await requireSignedInSession({ type: 'messages' });
    if (!session) return;
    setMessageError('');
    setMessagesOpen(true);
    try {
      const items = await refreshConversations();
      const selected = items.find((item) => item.id === activeConversationId) || items[0];
      setActiveConversationId(selected?.id || '');
      if (selected) {
        const result = await api(`/conversations/${encodeURIComponent(selected.id)}/messages`);
        setMessages(result.messages || []);
      } else {
        setMessages([]);
      }
    } catch (error) {
      setMessageError(error.message);
      setNotice(error.message);
      window.setTimeout(() => setNotice(''), 4000);
    }
  }

  function openOrder(product) {
    if (!product?.sellerId || product.isDemo || product.sellerId === user?.id) return;
    setSelectedProduct(null);
    setOrderProduct(product);
    setOrderQuantity(1);
    setOrderFulfillmentMethod('pickup');
    setOrderError('');
    setOrderReceipt(null);
  }

  async function submitOrder(event) {
    event.preventDefault();
    if (!orderProduct || orderBusy) return;
    const form = new FormData(event.currentTarget);
    const orderInput = {
      productId: orderProduct.id,
      quantity: Number(form.get('quantity')),
      buyerName: String(form.get('buyerName') || '').trim(),
      buyerEmail: String(form.get('buyerEmail') || '').trim(),
      buyerPhone: String(form.get('buyerPhone') || '').trim(),
      buyerCountry: String(form.get('buyerCountry') || '').trim(),
      buyerCity: String(form.get('buyerCity') || '').trim(),
      fulfillmentMethod: orderFulfillmentMethod,
      deliveryAddress: String(form.get('deliveryAddress') || '').trim(),
      buyerNote: String(form.get('buyerNote') || '').trim(),
    };
    setOrderBusy(true);
    setOrderError('');
    try {
      const result = await api('/orders', { method: 'POST', body: orderInput });
      if (!result?.order?.id || !result.order.orderCode) throw new Error(t("La commande n'a pas pu être enregistrée. Réessaie."));
      setOrderReceipt(result.order);
      if (user?.id) setOrders((current) => [result.order, ...current.filter((item) => item.id !== result.order.id)]);
    } catch (error) {
      setOrderError(error.message || t("La commande n'a pas pu être enregistrée. Réessaie."));
    } finally {
      setOrderBusy(false);
    }
  }

  async function loadOrders() {
    setOrdersOpen(true);
    setOrdersLoading(true);
    setOrdersError('');
    try {
      const result = await api('/orders');
      setOrders(Array.isArray(result.orders) ? result.orders : []);
    } catch (error) {
      setOrdersError(error.message || t("Impossible de charger les commandes."));
    } finally {
      setOrdersLoading(false);
    }
  }

  async function openOrders() {
    setMobileMenuOpen(false);
    const session = await requireSignedInSession({ type: 'orders' });
    if (!session) return;
    await loadOrders();
  }

  async function updateOrderStatus(order, status) {
    if (!order?.id || orderUpdatingId) return;
    setOrderUpdatingId(order.id);
    setOrdersError('');
    try {
      const result = await api(`/orders/${encodeURIComponent(order.id)}/status`, { method: 'POST', body: { status } });
      setOrders((current) => current.map((item) => item.id === order.id ? { ...item, status: result.order.status, updatedAt: result.order.updatedAt } : item));
    } catch (error) {
      setOrdersError(error.message || t('Cette commande ne peut pas être modifiée par ce compte.'));
    } finally {
      setOrderUpdatingId('');
    }
  }

  function exportOrdersCsv() {
    if (!orders.length) return;
    const columns = [
      ['order_code', 'orderCode'], ['created_at', 'createdAt'], ['status', 'status'],
      ['product_id', 'productId'], ['product_title', 'productTitle'], ['product_category', 'productCategory'],
      ['seller_id', 'sellerId'], ['seller_name', 'sellerName'], ['buyer_id', 'buyerId'],
      ['buyer_name', 'buyerName'], ['buyer_email', 'buyerEmail'], ['buyer_phone', 'buyerPhone'],
      ['buyer_country', 'buyerCountry'], ['buyer_city', 'buyerCity'], ['delivery_address', 'deliveryAddress'],
      ['fulfillment_method', 'fulfillmentMethod'], ['quantity', 'quantity'], ['unit_price', 'unitPrice'],
      ['currency', 'currency'], ['subtotal', 'subtotal'], ['buyer_note', 'buyerNote'],
      ['external_platform', 'externalPlatform'], ['external_order_id', 'externalOrderId'],
      ['integration_status', 'integrationStatus'],
    ];
    const cell = (value) => {
      let textValue = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(textValue)) textValue = `'${textValue}`;
      return `"${textValue.replace(/"/g, '""')}"`;
    };
    const csv = '\uFEFF' + [columns.map(([label]) => cell(label)).join(','), ...orders.map((order) => columns.map(([, key]) => cell(order[key])).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `rinivo-commandes-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function selectConversation(conversation) {
    setActiveConversationId(conversation.id);
    setMessageError('');
    try {
      const result = await api(`/conversations/${encodeURIComponent(conversation.id)}/messages`);
      setMessages(result.messages || []);
    } catch (error) {
      setMessageError(error.message);
    }
  }

  async function beginConversation(product) {
    if (!user) return requireAccount('login', { type: 'message', product });
    if (!product.sellerId || product.sellerId === user.id) return;
    try {
      const result = await api('/conversations', { method: 'POST', body: { userId: product.sellerId } });
      setActiveConversationId(result.conversationId);
      setMessagesOpen(true);
      setMessageError('');
      setMessages([]);
      await refreshConversations();
      const existing = await api(`/conversations/${encodeURIComponent(result.conversationId)}/messages`);
      setMessages(existing.messages || []);
      setSelectedProduct(null);
    } catch (error) {
      setMessageError(error.message);
      setNotice(error.message);
      window.setTimeout(() => setNotice(''), 4000);
    }
  }

  async function beginConversationWithUser(person) {
    const recipientId = person?.id;
    if (!user || !recipientId || recipientId === user.id) return;
    setMessageError('');
    try {
      const result = await api('/conversations', { method: 'POST', body: { userId: recipientId } });
      setActiveConversationId(result.conversationId);
      setMessagesOpen(true);
      setMessageError('');
      setMessages([]);
      await refreshConversations();
      const existing = await api(`/conversations/${encodeURIComponent(result.conversationId)}/messages`);
      setMessages(existing.messages || []);
    } catch (error) {
      setMessageError(error.message);
      setNotice(error.message);
      window.setTimeout(() => setNotice(''), 4000);
    }
  }

  async function continueAfterAuth(intent, session) {
    if (['post', 'story', 'profile', 'feed-comments', 'following-feed'].includes(intent.type)) {
      setActiveTab('feed');
      setFeedAction({ ...intent, ...(intent.type === 'profile' ? { profile: session.user } : {}), nonce: Date.now() });
      return;
    }
    if (intent.type === 'feed-like') {
      await api(`/posts/${encodeURIComponent(intent.postId)}/like`, { method: 'POST' });
      setActiveTab('feed');
      setFeedRefresh((value) => value + 1);
      return;
    }
    if (intent.type === 'sell') {
      if (session.user?.accountType === 'seller') {
        setNotice('');
        setSellOpen(true);
      } else {
        setSellerUpgradeError('');
        setSellerUpgradeOpen(true);
      }
      return;
    }
    if (intent.type === 'following') {
      setShowFollowing(true);
      setShowFavorites(false);
      return;
    }
    if (intent.type === 'settings') {
      await openPrivacySettings();
      return;
    }
    if (intent.type === 'account-type') {
      showAccountTypeSettings(session.user?.accountType || 'buyer');
      return;
    }
    if (intent.type === 'follow') {
      const { product } = intent;
      if (!product?.sellerId || product.sellerId === session.user?.id) return;
      const alreadyFollowing = (session.following || []).includes(product.sellerId);
      await api(`/follows/${encodeURIComponent(product.sellerId)}`, { method: alreadyFollowing ? 'DELETE' : 'POST' });
      setFollowing((current) => alreadyFollowing
        ? current.filter((id) => id !== product.sellerId)
        : [...new Set([...current, product.sellerId])]);
      setNotice(alreadyFollowing ? `Tu ne suis plus ${product.seller}.` : `Tu suis maintenant ${product.seller}.`);
      window.setTimeout(() => setNotice(''), 3000);
      return;
    }
    if (intent.type === 'orders') {
      await loadOrders();
      return;
    }
    if (intent.type === 'messages') {
      setMessagesOpen(true);
      setMessageError('');
      const items = await refreshConversations();
      const first = items[0];
      setActiveConversationId(first?.id || '');
      if (first) {
        const result = await api(`/conversations/${encodeURIComponent(first.id)}/messages`);
        setMessages(result.messages || []);
      } else {
        setMessages([]);
      }
      return;
    }
    if (intent.type === 'message') {
      const { product } = intent;
      if (!product?.sellerId || product.sellerId === session.user?.id) return;
      const created = await api('/conversations', { method: 'POST', body: { userId: product.sellerId } });
      setActiveConversationId(created.conversationId);
      setMessagesOpen(true);
      setMessageError('');
      setMessages([]);
      await refreshConversations();
      const result = await api(`/conversations/${encodeURIComponent(created.conversationId)}/messages`);
      setMessages(result.messages || []);
      setSelectedProduct(null);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = messageText.trim();
    if (!text || !activeConversationId || messageSending) return;
    setMessageError('');
    setMessageSending(true);
    let sentMessage;
    try {
      const result = await api(`/conversations/${encodeURIComponent(activeConversationId)}/messages`, { method: 'POST', body: { text } });
      sentMessage = result?.message;
      if (!sentMessage || typeof sentMessage.id !== 'string' || typeof sentMessage.senderId !== 'string' || typeof sentMessage.text !== 'string') {
        throw new Error('Le serveur n’a pas confirmé ce message. La conversation reste ouverte; réessaie dans un instant.');
      }
      setMessages((current) => [...(Array.isArray(current) ? current.filter((message) => message && typeof message === 'object') : []), {
        ...sentMessage,
        createdAt: sentMessage.createdAt || new Date().toISOString(),
      }]);
      setMessageText('');
    } catch (error) {
      setMessageError(error.message || 'Le message n’a pas pu être envoyé. Réessaie.');
      return;
    } finally {
      setMessageSending(false);
    }
    setConversations((current) => current.map((conversation) => conversation.id === activeConversationId
      ? { ...conversation, latestMessage: sentMessage.text, updatedAt: sentMessage.createdAt || new Date().toISOString() }
      : conversation));
    try { await refreshConversations(); } catch { /* A saved message stays successful if refreshing the inbox fails. */ }
  }

  async function deleteMessage(message) {
    if (!activeConversationId || message.senderId !== user?.id || deletingMessageId) return;
    if (!window.confirm(t("Supprimer ce message ?"))) return;
    setDeletingMessageId(message.id);
    setMessageError('');
    try {
      await api(`/conversations/${encodeURIComponent(activeConversationId)}/messages/${encodeURIComponent(message.id)}`, { method: 'DELETE' });
      setMessages((current) => current.filter((item) => item.id !== message.id));
      setNotice('Message supprimé.');
      window.setTimeout(() => setNotice(''), 3000);
      try { await refreshConversations(); } catch { /* Deletion remains complete if the inbox refresh fails. */ }
    } catch (error) {
      setMessageError(error.message || 'Le message n’a pas pu être supprimé.');
    } finally {
      setDeletingMessageId('');
    }
  }

  useEffect(() => {
    if (!messagesOpen || !user) return undefined;
    let active = true;
    const refresh = async () => {
      try {
        const items = await api('/conversations');
        if (active) setConversations(items.conversations || []);
        if (activeConversationId) {
          const result = await api(`/conversations/${encodeURIComponent(activeConversationId)}/messages`);
          if (active) setMessages(result.messages || []);
        }
      } catch (error) {
        if (active) setMessageError(error.message);
      }
    };
    const timer = window.setInterval(refresh, 8000);
    return () => { active = false; window.clearInterval(timer); };
  }, [messagesOpen, user, activeConversationId]);

  async function openProduct(product) {
    setSelectedProduct(product);
    setSellerProfile(null);
    if (product.sellerId) {
      try {
        const result = await api(`/users/${encodeURIComponent(product.sellerId)}`);
        setSellerProfile(result.seller);
      } catch { /* Public listing remains readable when a profile is unavailable. */ }
    }
  }

  async function publishListing(event) {
    event.preventDefault();
    if (!user) return requireAccount('register');
    if (user.accountType !== 'seller') {
      setSellOpen(false);
      showAccountTypeSettings('seller', true);
      return;
    }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const file = form.get('photo');
    let image = '';
    if (file instanceof File && file.size > 0) {
      if (file.size > 2_000_000) {
        setNotice('Choisis une photo de moins de 2 Mo.');
        return;
      }
      image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }
    const listing = {
      title: String(form.get('title')).trim(),
      category: String(form.get('category')),
      price: Number(form.get('price')),
      currency: String(form.get('currency')),
      city: String(form.get('city')).trim(),
      country: String(form.get('country')).trim(),
      description: String(form.get('description')).trim(),
      imageDataUrl: image,
    };
    try {
      const result = await api('/products', { method: 'POST', body: listing });
      setProducts((current) => [result.product, ...current]);
    } catch (error) {
      setNotice(error.message);
      return;
    }
    setCategory('Tout voir');
    setCountry('Partout');
    setShowFavorites(false);
    setQuery('');
    setSellOpen(false);
    setNotice('Ton annonce est publiée sur Rinivo.');
    window.setTimeout(() => setNotice(''), 4000);
    formElement.reset();
    setPhotoPreview('');
    document.querySelector('#explorer')?.scrollIntoView({ behavior: 'smooth' });
  }

  function choosePhoto(event) {
    const file = event.target.files?.[0];
    if (!file) return setPhotoPreview('');
    setPhotoPreview(URL.createObjectURL(file));
  }

  const safeConversations = Array.isArray(conversations)
    ? conversations.filter((conversation) => conversation && typeof conversation.id === 'string' && conversation.otherUser && typeof conversation.otherUser.displayName === 'string')
    : [];
  const activeConversation = safeConversations.find((conversation) => conversation.id === activeConversationId);
  const safeMessages = Array.isArray(messages)
    ? messages.filter((message) => message && typeof message.id === 'string' && typeof message.text === 'string')
    : [];

  return (
    <div className="app-shell">
      {!networkOnline && <div className="network-banner" role="status">{t('Tu es hors ligne. Reconnecte-toi avant de réessayer.')}</div>}
      <header className={`site-header${networkOnline ? '' : ' is-offline'}`}>
        <button
          ref={menuToggleRef}
          className="icon-button menu-toggle"
          aria-label={t(mobileMenuOpen ? 'Fermer le menu Rinivo' : 'Ouvrir le menu Rinivo')}
          aria-expanded={mobileMenuOpen}
          aria-controls="rinivo-menu"
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          {mobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <a className="brand" href="#top" onClick={() => setActiveTab('feed')} aria-label={t("Rinivo, accueil")}>
          <img className="brand-mark" src="/rinivo.svg" alt="" />
          <span className="brand-name">Rinivo</span>
        </a>
        <div className="global-search-wrap" ref={globalSearchWrapRef}>
          <form className="global-search" role="search" onSubmit={submitGlobalSearch}>
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={globalSearch}
              onFocus={() => setGlobalSearchOpen(true)}
              onChange={(event) => { setGlobalSearch(event.target.value); setGlobalSearchOpen(true); }}
              onKeyDown={(event) => { if (event.key === 'Escape') setGlobalSearchOpen(false); }}
              placeholder={t("Rechercher des personnes ou produits")}
              aria-label={t("Rechercher des personnes ou des produits")}
              aria-expanded={globalSearchOpen}
              aria-controls="global-search-results"
              autoComplete="off"
            />
            {globalSearch && <button className="global-search-clear" type="button" aria-label={t("Effacer la recherche")} onClick={() => { setGlobalSearch(''); setGlobalSearchOpen(true); }}><X size={15} /></button>}
            <button className="global-search-submit" type="submit" aria-label={t("Afficher les résultats de recherche")}><ArrowRight size={16} /></button>
          </form>
          {globalSearchOpen && <div className="global-search-results" id="global-search-results" role="listbox" aria-label={t("Résultats de recherche")}>
            {globalSearch.trim().length < 2 ? <p className="global-search-hint">{t("Tape au moins 2 caractères pour chercher.")}</p> : globalSearchLoading ? <p className="global-search-hint" role="status">{t("Recherche en cours…")}</p> : globalSearchError ? <p className="global-search-hint" role="alert">{t(globalSearchError)}</p> : !globalSearchResults.users.length && !globalSearchResults.products.length ? <p className="global-search-hint">{t("Aucun résultat. Essaie un autre nom ou produit.")}</p> : <>
              {globalSearchResults.users.length > 0 && <div className="global-search-group"><span className="global-search-group-title">{t("Personnes")}</span>{globalSearchResults.users.map((profile) => <button className="global-search-result" role="option" aria-selected="false" key={`user-${profile.id}`} onMouseDown={(event) => event.preventDefault()} onClick={() => openSearchUser(profile)}><span className="global-result-avatar"><UserRound size={16} /></span><span className="global-result-copy"><strong>{profile.displayName}</strong><small>{profile.accountType === 'seller' ? t("Vendeur") : t("Utilisateur")}{profile.country ? ` · ${t(profile.country)}` : ''}</small></span><ArrowRight size={15} /></button>)}</div>}
              {globalSearchResults.products.length > 0 && <div className="global-search-group"><span className="global-search-group-title">{t("Produits")}</span>{globalSearchResults.products.map((product) => <button className="global-search-result" role="option" aria-selected="false" key={`product-${product.id}`} onMouseDown={(event) => event.preventDefault()} onClick={() => { setGlobalSearchOpen(false); setActiveTab('market'); openProduct(product); }}><span className="global-result-product">{product.image ? <img src={imageSource(product.image)} alt="" /> : <Store size={16} />}</span><span className="global-result-copy"><strong>{product.title}</strong><small>{product.seller}{t(" · ")}{formatPrice(product.price, product.currency)}</small></span><ArrowRight size={15} /></button>)}</div>}
            </>}
          </div>}
        </div>
        <nav className="main-nav" aria-label={t("Navigation principale")}>
          <button className={`nav-link ${activeTab === 'feed' ? 'active' : ''}`} onClick={() => { setActiveTab('feed'); setFeedAction({ type: 'home-feed', nonce: Date.now() }); setMobileMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t("Fil d’actualité")}</button>
          <button className={`nav-link ${activeTab === 'market' ? 'active' : ''}`} onClick={() => { setActiveTab('market'); setMobileMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t("Marché")}</button>
        </nav>
        <div className="header-actions">
          {activeTab === 'market' && <label className="market-select" aria-label={t("Choisir le pays à explorer")}>
            <MapPin size={15} strokeWidth={2.1} />
            <select value={country} onChange={(event) => setCountry(event.target.value)}>
              {countries.map((item) => <option key={item} value={item}>{t(item)}</option>)}
            </select>
            <ChevronDown size={13} />
          </label>}
          <button className="header-message" onClick={openMessages} aria-label={t("Ouvrir les messages")}><MessageCircle size={16} /><span>{t("Messages")}</span></button>
          {user ? (
            <button type="button" className="account-button" onClick={() => void openMenuProfile()} aria-label={t("Ouvrir mon profil")} title={t("Ouvrir mon profil")}><span className="account-avatar"><UserRound size={15} /></span><span className="account-label">{user.displayName}</span></button>
          ) : (
            <button className="account-button" onClick={() => requireAccount('login')}><UserRound size={16} /><span>{t("Connexion")}</span></button>
          )}
          <button className="button button-dark header-sell" onClick={activeTab === 'feed' ? openFeedComposer : openSell}>
            <Tag size={15} />{t(" ")}{activeTab === 'feed' ? t("Créer") : t("Vendre un article")}
          </button>
        </div>
      </header>

      {mobileMenuOpen && <div className="app-menu-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileMenuOpen(false); }}>
        <section className="app-menu-panel" id="rinivo-menu" ref={menuPanelRef} role="dialog" aria-modal="true" aria-labelledby="app-menu-title">
          <div className="app-menu-heading">
            <div><span className="section-kicker">RINIVO</span><h2 id="app-menu-title">{t("Menu")}</h2></div>
            <button className="icon-button app-menu-close" aria-label={t("Fermer le menu")} onClick={() => setMobileMenuOpen(false)}><X size={20} /></button>
          </div>
          <label className="app-menu-language">
            <span>{t('Langue de l’application')}</span>
            <select aria-label={t('Langue de l’application')} value={language} onChange={(event) => setLanguage(event.target.value)}>
              <option value="fr">Français</option><option value="en">English</option><option value="zh">中文</option>
            </select>
          </label>
          <label className="app-menu-language app-menu-theme">
            <span>{t('Thème de l’interface')}</span>
            <select aria-label={t('Thème de l’interface')} value={theme} onChange={(event) => void updateTheme(event.target.value)}>
              <option value="classic">{t('Vert et crème')}</option><option value="blue">{t('Bleu et blanc')}</option>
            </select>
          </label>
          {themeSyncError && <p className="form-error" role="alert">{t(themeSyncError)}</p>}
          {user ? <div className="app-menu-account">
            <span className="app-menu-avatar">{user.displayName?.slice(0, 1)?.toUpperCase() || <UserRound size={20} />}</span>
            <div className="app-menu-account-copy"><strong>{user.displayName}</strong><small>{user.accountType === 'seller' ? t("Compte vendeur") : t("Utilisateur normal")}</small></div>
            <button type="button" className="app-menu-profile" onClick={() => void openMenuProfile()}>{t("Mon profil ")}<ArrowRight size={14} /></button>
          </div> : <div className="app-menu-account app-menu-guest">
            <span className="app-menu-avatar"><UserRound size={20} /></span>
            <div className="app-menu-account-copy"><strong>{t("Bienvenue sur Rinivo")}</strong><small>{t("Connecte-toi pour retrouver ton espace.")}</small></div>
            <button type="button" className="app-menu-profile" onClick={() => { setMobileMenuOpen(false); requireAccount('login'); }}>{t("Connexion ")}<ArrowRight size={14} /></button>
          </div>}
          <nav className="app-menu-nav" aria-label={t("Menu Rinivo")}>
            <div className="app-menu-group">
              <span className="app-menu-label">{t("Découvrir")}</span>
              <button type="button" className="app-menu-item" onClick={() => openMenuSection('feed')}><Home size={18} /><span>{t("Fil d’actualité")}</span></button>
              <button type="button" className="app-menu-item" onClick={() => openMenuSection('market')}><Store size={18} /><span>{t("Marché")}</span></button>
              <button type="button" className="app-menu-item" onClick={openMenuMessages}><MessageCircle size={18} /><span>{t("Messages")}</span></button>
            </div>
            <div className="app-menu-group">
              <span className="app-menu-label">{t("Mon espace")}</span>
              <button type="button" className="app-menu-item" onClick={() => void openMenuProfile()}><UserRound size={18} /><span>{t("Profil")}</span></button>
              <button type="button" className="app-menu-item" onClick={() => void openOrders()}><ShoppingBag size={18} /><span>{t("Mes commandes")}</span></button>
              <button type="button" className="app-menu-item" onClick={() => void openMenuFollowing()}><Users size={18} /><span>{t("Mes boutiques suivies")}</span></button>
              <button type="button" className="app-menu-item" onClick={openMenuFavorites}><Bookmark size={18} /><span>{t("Mes favoris")}</span><span className="app-menu-count">{favorites.length}</span></button>
            </div>
            <div className="app-menu-group app-menu-settings-group">
              <span className="app-menu-label">{t("Compte et préférences")}</span>
              <button type="button" className="app-menu-item" onClick={() => void openMenuAccountType()}><Users size={18} /><span>{t("Changer de type de compte")}</span><small>{user?.accountType === 'seller' ? t("Vendeur") : user ? t("Utilisateur") : t("Vendeur ou utilisateur")}</small></button>
              <button type="button" className="app-menu-item" onClick={() => { setMobileMenuOpen(false); void openPrivacySettings(); }}><Settings size={18} /><span>{t("Paramètres et confidentialité")}</span></button>
            </div>
          </nav>
          <div className="app-menu-footer">
            {user ? <button type="button" className="app-menu-logout" onClick={() => { setMobileMenuOpen(false); void logout(); }}><LogOut size={17} />{t(" Se déconnecter")}</button> : <button type="button" className="button button-dark app-menu-create" onClick={() => { setMobileMenuOpen(false); requireAccount('register'); }}>{t("Créer un compte ")}<ArrowRight size={15} /></button>}
            <p>{t("Ta confidentialité et tes conversations restent sous ton contrôle.")}</p>
          </div>
        </section>
      </div>}

      {activeTab === 'feed' ? <SocialFeed
        api={api}
        user={user}
        language={language}
        t={t}
        following={following}
        onRequireAccount={requireAccount}
        onOpenProfile={openProfileFeed}
        onChangeAccountType={() => showAccountTypeSettings()}
        onOpenSettings={openPrivacySettings}
        onFollow={toggleFollow}
        onMessageUser={beginConversationWithUser}
        onMarket={() => { setActiveTab('market'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        onMessages={openMessages}
        actionIntent={feedAction}
        onActionHandled={() => setFeedAction(null)}
        refreshKey={feedRefresh}
      /> : <main id="top">
        <section className="hero-wrap">
          <div className="hero-copy">
            {apiError && <div className="api-warning" role="status">{t(apiError)}</div>}
            <div className="eyebrow"><Sparkles size={14} />{t(" LE MARCHÉ DES CRÉATEURS ET DES TROUVAILLES")}</div>
            <h1>{t("De belles choses.")}<br /><em>{t("De partout.")}</em></h1>
            <p>{t("Découvre des produits uniques auprès de vendeurs indépendants, où qu’ils soient.")}</p>
            <form className="hero-search" role="search" onSubmit={(event) => { event.preventDefault(); document.querySelector('#explorer')?.scrollIntoView({ behavior: 'smooth' }); }}>
              <Search size={19} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Que cherches-tu aujourd’hui ?")}
                aria-label={t("Rechercher des produits, catégories ou pays")}
              />
              <button type="submit" aria-label={t("Lancer la recherche")}>
                <ArrowRight size={18} />
              </button>
            </form>
            <div className="hero-meta"><span><ShieldCheck size={15} />{t(" Des vendeurs à découvrir")}</span><span className="meta-dot" /><span>{t("Des marchés sans frontières")}</span></div>
          </div>
          <div className="hero-art" aria-label={t("Sélection de produits artisanaux")}>
            <img className="hero-image hero-image-main" src="https://images.unsplash.com/photo-1610701596007-11502861dcfa?auto=format&fit=crop&w=1200&q=88" alt={t("Objets artisanaux aux couleurs chaleureuses")} />
            <div className="hero-image-small"><img src="https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=700&q=85" alt={t("Vêtements d’un créateur indépendant")} /></div>
            <div className="floating-note"><span className="note-icon"><Sparkles size={16} /></span><span><strong>{t("Les petites marques")}</strong><small>{t("ont leur place ici.")}</small></span></div>
            <div className="hero-stamp">{t("MARKET")}<br />{t("WITHOUT")}<br />{t("BORDERS")}</div>
          </div>
          <div className="hero-bottom"><span>{t("01 / UN MARCHÉ PLUS OUVERT")}</span><span>{t("FAIT PAR VOUS, TROUVÉ PAR TOUS ")}<ArrowDownUp size={13} /></span></div>
        </section>

        <section className="category-section" aria-label={t("Catégories")}>
          <div className="section-kicker">{t("TROUVE TON PROCHAIN COUP DE CŒUR")}</div>
          <div className="category-row">
            {categories.map((item) => (
              <button key={item.name} className={`category-chip ${category === item.name ? 'selected' : ''}`} onClick={() => setCategory(item.name)}>
                <span className="category-symbol">{item.emoji}</span>{t(item.name)}
              </button>
            ))}
          </div>
        </section>

        <section className="market-section" id="explorer">
          <div className="market-heading">
            <div><div className="section-kicker">{t("LE MARCHÉ DU MOMENT")}</div><h2>{t("Des trouvailles ")}<em>{t("à garder.")}</em></h2></div>
            <div className="market-tools">
              <label className="country-filter"><MapPin size={14} /><select value={country} onChange={(event) => setCountry(event.target.value)} aria-label={t("Filtrer par pays")}>{countries.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select><ChevronDown size={13} /></label>
              <button className={`favorites-filter ${showFollowing ? 'active' : ''}`} onClick={openFollowing}><Store size={15} />{t(" Mes boutiques")}</button>
              <button className={`favorites-filter ${showFavorites ? 'active' : ''}`} onClick={() => setShowFavorites(!showFavorites)}><Heart size={15} fill={showFavorites ? 'currentColor' : 'none'} />{t(" Mes favoris")}</button>
            </div>
          </div>
          <div className="results-line"><span>{filteredProducts.length}{t(" produits à découvrir")}</span><button onClick={() => { setCategory('Tout voir'); setCountry('Partout'); setShowFavorites(false); setShowFollowing(false); setQuery(''); }}>{t("Réinitialiser ")}<X size={13} /></button></div>
          {filteredProducts.length ? (
            <div className="product-grid">
              {filteredProducts.map((product, index) => (
                <article className={`product-card card-tone-${product.color || 'sand'}`} key={product.id} style={{ '--card-index': index }}>
                  <div className="product-photo-wrap">
                    {product.image ? <img className="product-photo" src={imageSource(product.image)} alt={product.title} loading="lazy" /> : <div className="photo-placeholder"><Camera size={27} /><span>{t("Photo de l’annonce")}</span></div>}
                    <span className="product-badge">{product.badge || (product.isDemo ? t("Exemple") : t("Annonce"))}</span>
                    <button className={`favorite-button ${favorites.includes(product.id) ? 'is-favorite' : ''}`} aria-label={favorites.includes(product.id) ? `Retirer ${product.title} des favoris` : `Ajouter ${product.title} aux favoris`} onClick={() => toggleFavorite(product.id)}><Heart size={17} fill={favorites.includes(product.id) ? 'currentColor' : 'none'} /></button>
                  </div>
                  <div className="product-info">
                    <div className="product-category">{t(product.category)}<span>{t(product.country)}</span></div>
                    <button className="product-title-button" onClick={() => openProduct(product)}><h3>{product.title}</h3></button>
                    <div className="product-price">{formatPrice(product.price, product.currency)}</div>
                    {product.sellerId && !product.isDemo && product.sellerId !== user?.id && <button type="button" className="card-order-button" onClick={() => openOrder(product)}><ShoppingBag size={14} />{t(" Commander")}</button>}
                    <div className="seller-line"><span className="seller-avatar">{product.seller.slice(0, 1)}</span><span className="seller-name">{product.seller}{product.verified && <BadgeCheck size={13} />}</span><button className={`follow-small ${following.includes(product.sellerId) ? 'is-following' : ''}`} disabled={product.sellerId === user?.id} onClick={() => toggleFollow(product)}>{product.sellerId === user?.id ? t("Ta boutique") : following.includes(product.sellerId) ? t("Suivi") : t("Suivre")}</button><span className="product-location">{product.city}</span></div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state"><div className="empty-icon"><Search size={24} /></div><h3>{t("Rien ici pour le moment")}</h3><p>{t("Essaie une autre recherche ou explore un autre pays.")}</p><button className="button button-outline" onClick={() => { setCategory('Tout voir'); setCountry('Partout'); setShowFavorites(false); setShowFollowing(false); setQuery(''); }}>{t("Voir tout le marché")}</button></div>
          )}
          <div className="load-more-row"><span>{apiReady && !apiError ? t("Annonces partagées sur ce serveur.") : t("Tu es au début de la découverte.")}</span><button className="text-button" onClick={openSell}>{t("Ajouter ton produit ")}<ArrowRight size={15} /></button></div>
        </section>

        <section className="seller-banner" id="comment-ca-marche">
          <div className="seller-banner-shape shape-one" /><div className="seller-banner-shape shape-two" />
          <div className="banner-mark"><img className="brand-mark brand-mark-light" src="/rinivo.svg" alt="" /><span>{t("TA BOUTIQUE")}<br />{t("A SA PLACE")}</span></div>
          <div className="banner-copy"><div className="section-kicker">{t("TU CRÉES, TU VENDS")}</div><h2>{t("Ton prochain client")}<br />{t("est peut-être ")}<em>{t("ailleurs.")}</em></h2><p>{t("Présente tes produits à des acheteurs de plusieurs pays, depuis un seul endroit.")}</p></div>
          <button className="button button-light" onClick={openSell}>{t("Ouvrir ma boutique ")}<ArrowRight size={16} /></button>
          <div className="banner-foot"><span>{t("ANNONCES PUBLIÉES PAR LES VENDEURS")}</span><span>{t("UNE COMMUNAUTÉ, PLUSIEURS MARCHÉS")}</span></div>
        </section>
      </main>}

      <footer className="site-footer"><a className="brand footer-brand" href="#top" onClick={() => { setActiveTab('feed'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><img className="brand-mark" src="/rinivo.svg" alt="" /><span className="brand-name">Rinivo</span></a><span>{t("Un marché ouvert aux bonnes idées.")}</span><span>© 2026 Rinivo</span></footer>

      <nav className="mobile-bottom-nav" aria-label={t("Navigation rapide")}>
        <button className={`mobile-tab ${activeTab === 'feed' ? 'active' : ''}`} onClick={() => { setActiveTab('feed'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Sparkles size={19} /><span>{t("Fil")}</span></button>
        <button className={`mobile-tab ${activeTab === 'market' ? 'active' : ''}`} onClick={() => { setActiveTab('market'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Search size={19} /><span>{t("Marché")}</span></button>
        <button className="mobile-tab" onClick={openProfileFeed}><UserRound size={19} /><span>{t("Profil")}</span></button>
        <button className="mobile-tab" onClick={openMessages}><MessageCircle size={19} /><span>{t("Messages")}</span></button>
        <button className="mobile-tab add-tab" onClick={activeTab === 'feed' ? openFeedComposer : openSell}><span className="add-circle"><Tag size={18} /></span><span>{activeTab === 'feed' ? t("Publier") : t("Vendre")}</span></button>
      </nav>

      {sellOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSellOpen(false); }}>
          <section className="sell-modal" role="dialog" aria-modal="true" aria-labelledby="sell-title">
            <div className="modal-heading"><div><div className="section-kicker">{t("FAIS DÉCOUVRIR TON PRODUIT")}</div><h2 id="sell-title">{t("Créer une annonce")}</h2></div><button className="icon-button" aria-label={t("Fermer")} onClick={() => { setSellOpen(false); setNotice(''); }}><X size={21} /></button></div>
            <p className="modal-intro">{t("Présente ton produit et indique où il se trouve. Tu pourras compléter ta boutique plus tard.")}</p>
            <form className="sell-form" onSubmit={publishListing}>
              <label className="photo-upload">
                {photoPreview ? <img src={photoPreview} alt={t("Aperçu de la photo choisie")} /> : <span className="upload-icon"><Camera size={20} /></span>}
                <span><strong>{t("Ajouter une photo")}</strong><small>{t("JPG, PNG ou WebP · 2 Mo maximum")}</small></span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
              </label>
              <label>{t("Nom du produit")}<input name="title" required maxLength="70" placeholder={t("Ex. Sac tissé à la main")} /></label>
              <div className="form-row"><label>{t("Prix")}<input name="price" type="number" min="0.01" step="0.01" required placeholder={t("0,00")} /></label><label>{t("Devise")}<select name="currency" defaultValue="USD">{currencies.map((item) => <option key={item}>{item}</option>)}</select></label></div>
              <div className="form-row"><label>{t("Catégorie")}<select name="category" defaultValue="Mode">{categories.slice(1).map((item) => <option key={item.name} value={item.name}>{t(item.name)}</option>)}</select></label><label>{t("Ville")}<input name="city" required maxLength="60" placeholder={t("Ex. Port-au-Prince")} /></label></div>
              <label>{t("Pays")}<input name="country" required maxLength="60" placeholder={t("Ex. Haïti, Canada…")} /></label>
              <label>{t("Description")}<textarea name="description" maxLength="500" rows="3" placeholder={t("Parle des matériaux, de la taille ou de l’état du produit.")} /></label>
              {notice && <p className="form-notice" role="status">{t(notice)}</p>}
              <div className="form-footnote"><ShieldCheck size={15} />{t(" Publié sous le nom de ton compte : ")}{user?.displayName}</div>
              <button className="button button-dark publish-button" type="submit">{t("Publier l’annonce ")}<ArrowRight size={16} /></button>
            </form>
          </section>
        </div>
      )}
      {authOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setAuthOpen(false); setPendingIntent(null); } }}>
          <section className="sell-modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
            <div className="modal-heading"><div><div className="section-kicker">{t("TON ESPACE RINIVO")}</div><h2 id="auth-title">{authMode === 'register' ? t("Créer un compte") : authMode === 'forgot' ? t("Récupérer mon compte") : authMode === 'reset' ? t("Nouveau mot de passe") : t("Content de te revoir")}</h2></div><button className="icon-button" aria-label={t("Fermer")} onClick={() => { setAuthOpen(false); setPendingIntent(null); }}><X size={21} /></button></div>
            <p className="modal-intro">{authMode === 'forgot' ? t("Entre l’adresse e-mail de ton compte. Si elle existe, nous enverrons un lien sécurisé.") : authMode === 'reset' ? t("Choisis un nouveau mot de passe pour retrouver ton compte Rinivo.") : t("Un compte te permet de publier, suivre des boutiques et échanger avec les vendeurs.")}</p>
            <form className="sell-form" onSubmit={submitAuth}>
              {authMode === 'register' && <label>{t("Nom affiché")}<input name="displayName" required maxLength="60" autoComplete="name" placeholder={t("Ex. Atelier Lakay")} /></label>}
              {authMode === 'register' && <label>{t("Type de compte")}<select name="accountType" defaultValue={pendingIntent?.type === 'sell' ? 'seller' : 'buyer'}><option value="buyer">{t("Utilisateur normal — acheter, suivre et participer au fil")}</option><option value="seller">{t("Vendeur — vendre et aussi acheter auprès d’autres boutiques")}</option></select></label>}
              {authMode !== 'reset' && <label>{t("Adresse e-mail")}<input name="email" type="email" required maxLength="254" autoComplete="email" placeholder={t("nom@exemple.com")} /></label>}
              {authMode !== 'forgot' && <div className="password-field"><label htmlFor="auth-password">{authMode === 'reset' ? t("Nouveau mot de passe") : t("Mot de passe")}</label><div className="password-input-wrap"><input id="auth-password" name="password" type={showPassword ? 'text' : 'password'} required minLength={authMode === 'register' || authMode === 'reset' ? 12 : 1} maxLength="128" autoComplete={authMode === 'register' || authMode === 'reset' ? 'new-password' : 'current-password'} placeholder={t(authMode === 'register' || authMode === 'reset' ? '12 caractères minimum' : 'Ton mot de passe')} /><button className="password-visibility" type="button" aria-label={t(showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe')} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></div>}
              {authMode === 'reset' && <label>{t("Confirmer le nouveau mot de passe")}<input name="confirmPassword" type={showPassword ? 'text' : 'password'} required minLength="12" maxLength="128" autoComplete="new-password" placeholder={t("Retape le nouveau mot de passe")} /></label>}
              {authMode === 'register' && <label>{t("Pays")}<input name="country" required maxLength="80" autoComplete="country-name" placeholder={t("Ex. Haïti, Canada, France…")} /></label>}
              {authError && <p className="form-notice" role="alert">{t(authError)}</p>}
              {authSuccess && <p className="form-success" role="status">{t(authSuccess)}</p>}
              {recoveryLink && <a className="auth-recovery-link" href={recoveryLink}>{t("Ouvrir le lien de récupération (mode développement)")}</a>}
              <button className="button button-dark publish-button" type="submit" disabled={authBusy}>{authBusy ? t("Patiente…") : authMode === 'register' ? t("Créer mon compte") : authMode === 'forgot' ? t("Envoyer le lien") : authMode === 'reset' ? t("Enregistrer le nouveau mot de passe") : t("Me connecter")}{t(" ")}<ArrowRight size={16} /></button>
            </form>
            {authMode === 'login' && <p className="auth-switch"><button onClick={() => { setAuthMode('forgot'); setShowPassword(false); setAuthError(''); setAuthSuccess(''); }}>{t("Mot de passe oublié ?")}</button></p>}
            {authMode === 'forgot' && <p className="auth-switch">{t("Tu as retrouvé ton mot de passe ? ")}<button onClick={() => { setAuthMode('login'); setAuthError(''); setAuthSuccess(''); setRecoveryLink(''); }}>{t("Retour à la connexion")}</button></p>}
            {authMode === 'reset' && <p className="auth-switch">{t("Lien invalide ou expiré ? ")}<button onClick={() => { setRecoveryToken(''); setAuthMode('forgot'); setAuthError(''); setAuthSuccess(''); }}>{t("Demander un nouveau lien")}</button></p>}
            {authMode === 'register' && <p className="auth-switch">{t("Tu as déjà un compte ? ")}<button onClick={() => { setAuthMode('login'); setShowPassword(false); setAuthError(''); setAuthSuccess(''); }}>{t("Connexion")}</button></p>}
            {authMode === 'login' && <p className="auth-switch">{t("Nouveau sur Rinivo ? ")}<button onClick={() => { setAuthMode('register'); setShowPassword(false); setAuthError(''); setAuthSuccess(''); }}>{t("Créer un compte")}</button></p>}
          </section>
        </div>
      )}
      {accountTypeOpen && user && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setAccountTypeOpen(false); setOpenSellAfterRoleChange(false); } }}>
          <section className="sell-modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="account-type-title">
            <div className="modal-heading"><div><div className="section-kicker">{t("PARAMÈTRES DU COMPTE")}</div><h2 id="account-type-title">{t("Type de compte")}</h2></div><button className="icon-button" aria-label={t("Fermer")} onClick={() => { setAccountTypeOpen(false); setOpenSellAfterRoleChange(false); }}><X size={21} /></button></div>
            <p className="modal-intro">{t("Dans les deux types de compte, tu peux acheter auprès d’autres vendeurs et participer au fil. Le compte vendeur ajoute la possibilité de publier des annonces. Tu peux changer à tout moment; tes contenus restent conservés, mais un compte utilisateur normal ne peut pas publier de nouvelles annonces.")}</p>
            <fieldset className="account-type-picker">
              <legend>{t("Choisis ton type de compte")}</legend>
              <label className={accountTypeTarget === 'buyer' ? 'selected' : ''}><input type="radio" name="accountTypeTarget" value="buyer" checked={accountTypeTarget === 'buyer'} onChange={() => setAccountTypeTarget('buyer')} /><span><strong>{t("Utilisateur normal")}</strong><small>{t("Acheter, suivre des boutiques et participer au fil.")}</small></span></label>
              <label className={accountTypeTarget === 'seller' ? 'selected' : ''}><input type="radio" name="accountTypeTarget" value="seller" checked={accountTypeTarget === 'seller'} onChange={() => setAccountTypeTarget('seller')} /><span><strong>{t("Vendeur")}</strong><small>{t("Vendre ses produits et acheter auprès d’autres vendeurs.")}</small></span></label>
            </fieldset>
            {accountTypeError && <p className="form-notice" role="alert">{accountTypeError}</p>}
            <button className="button button-dark publish-button" onClick={() => void saveAccountType()} disabled={accountTypeBusy || accountTypeTarget === user.accountType}>{accountTypeBusy ? t("Enregistrement…") : accountTypeTarget === user.accountType ? t("Type de compte actuel") : accountTypeTarget === 'seller' ? t("Passer au compte vendeur") : t("Passer au compte utilisateur")}{t(" ")}<ArrowRight size={16} /></button>
          </section>
        </div>
      )}
      {settingsOpen && user && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
          <section className="sell-modal auth-modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="modal-heading"><div><div className="section-kicker">{t("TON COMPTE RINIVO")}</div><h2 id="settings-title">{t("Paramètres")}</h2></div><button className="icon-button" aria-label={t("Fermer les paramètres")} onClick={() => setSettingsOpen(false)}><X size={21} /></button></div>
            <p className="modal-intro">{t("Gère les informations visibles et les personnes qui peuvent commencer une conversation avec toi.")}</p>
            <form className="settings-form" onSubmit={savePrivacySettings}>
              <label className="settings-select settings-language"><span><strong>{t('Langue de l’application')}</strong><small>Français · English · 中文</small></span><select aria-label={t('Langue de l’application')} value={language} onChange={(event) => setLanguage(event.target.value)}><option value="fr">{t("Français")}</option><option value="en">{t("English")}</option><option value="zh">{t("中文")}</option></select></label>
              <label className="settings-select settings-theme"><span><strong>{t('Thème de l’interface')}</strong><small>{t('Ce thème suit ton compte sur tes autres appareils.')}</small></span><select aria-label={t('Thème de l’interface')} value={theme} onChange={(event) => void updateTheme(event.target.value)}><option value="classic">{t('Vert et crème')}</option><option value="blue">{t('Bleu et blanc')}</option></select></label>
              {themeSyncError && <p className="form-error" role="alert">{t(themeSyncError)}</p>}
              <section className="settings-section" aria-labelledby="privacy-title">
                <h3 id="privacy-title"><ShieldCheck size={16} />{t(" Confidentialité")}</h3>
                <label className="settings-toggle"><span><strong>{t("Apparaître dans les recherches de personnes")}</strong><small>{t("Si tu désactives cette option, tes produits restent visibles sur le marché.")}</small></span><input type="checkbox" checked={settingsDraft.discoverable} onChange={(event) => setSettingsDraft((current) => ({ ...current, discoverable: event.target.checked }))} /></label>
                <label className="settings-toggle"><span><strong>{t("Afficher mon pays sur mon profil et mes publications")}</strong><small>{t("Le pays indiqué sur tes annonces reste visible aux acheteurs.")}</small></span><input type="checkbox" checked={settingsDraft.showCountry} onChange={(event) => setSettingsDraft((current) => ({ ...current, showCountry: event.target.checked }))} /></label>
                <label className="settings-select"><span><strong>{t("Qui peut commencer une conversation ?")}</strong><small>{t("Les conversations déjà ouvertes restent accessibles à leurs participants.")}</small></span><select value={settingsDraft.messagePermission} onChange={(event) => setSettingsDraft((current) => ({ ...current, messagePermission: event.target.value }))}><option value="everyone">{t("Tout le monde")}</option><option value="following">{t("Les comptes que je suis")}</option><option value="nobody">{t("Personne")}</option></select></label>
              </section>
              <section className="settings-section" aria-labelledby="account-settings-title">
                <h3 id="account-settings-title"><UserRound size={16} />{t(" Compte")}</h3>
                <div className="settings-account-email"><span>{t("Adresse e-mail")}</span><strong>{user.email || t("Non renseignée")}</strong></div>
                <button type="button" className="button button-outline settings-role-button" onClick={() => { setSettingsOpen(false); showAccountTypeSettings(); }}>{t("Changer le type de compte ")}<ArrowRight size={14} /></button>
              </section>
              <div className="settings-security-note"><ShieldCheck size={15} /><span>{t("Les messages sont protégés pendant leur transmission et leur stockage. Seuls les membres de la conversation peuvent les lire.")}</span></div>
              {settingsError && <p className="form-notice" role="alert">{t(settingsError)}</p>}
              <div className="settings-actions"><button type="button" className="button button-outline" onClick={() => setSettingsOpen(false)}>{t("Annuler")}</button><button type="submit" className="button button-dark" disabled={settingsSaving}>{settingsSaving ? t("Enregistrement…") : t("Enregistrer les paramètres")}</button></div>
            </form>
            <button className="settings-logout" type="button" onClick={() => { setSettingsOpen(false); void logout(); }}><LogOut size={15} />{t(" Se déconnecter")}</button>
          </section>
        </div>
      )}
      {orderProduct && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOrderProduct(null); }}>
          <section className="sell-modal order-modal" role="dialog" aria-modal="true" aria-labelledby="order-title">
            <div className="modal-heading"><div><div className="section-kicker">{t("Commander ce produit")}</div><h2 id="order-title">{orderReceipt ? t("Commande envoyée") : orderProduct.title}</h2></div><button className="icon-button" aria-label={t("Fermer")} onClick={() => setOrderProduct(null)}><X size={21} /></button></div>
            {orderReceipt ? (
              <div className="order-receipt" aria-live="polite">
                <div className="order-receipt-icon"><Check size={22} /></div>
                <p>{t("Le vendeur a reçu ta demande. Le paiement et la livraison ne sont pas encore gérés par RINIVO.")}</p>
                <div className="order-reference"><span>{t("Référence de commande")}</span><strong>{orderReceipt.orderCode}</strong></div>
                <div className="order-receipt-total"><span>{t("Sous-total : ")}</span><strong>{formatPrice(orderReceipt.subtotal, orderReceipt.currency)}</strong></div>
                <button className="button button-dark publish-button" type="button" onClick={() => setOrderProduct(null)}>{t("Fermer")}</button>
              </div>
            ) : (
              <>
                <p className="modal-intro">{orderProduct.seller}{t(" · ")}{orderProduct.city}{t(", ")}{t(orderProduct.country)}</p>
                <form className="sell-form order-form" onSubmit={submitOrder}>
                  <div className="order-product-summary"><span>{t("Quantité")}</span><strong>{formatPrice(orderProduct.price, orderProduct.currency)} {t("par article")}</strong></div>
                  <label>{t("Nom complet")}<input name="buyerName" required maxLength="80" autoComplete="name" defaultValue={user?.displayName || ''} /></label>
                  <div className="form-row"><label>{t("Téléphone / WhatsApp")}<input name="buyerPhone" type="tel" required maxLength="30" autoComplete="tel" placeholder="+509..." /></label><label>{t("E-mail (facultatif)")}<input name="buyerEmail" type="email" maxLength="254" autoComplete="email" defaultValue={user?.email || ''} /></label></div>
                  <div className="form-row"><label>{t("Pays")}<input name="buyerCountry" required maxLength="80" autoComplete="country-name" defaultValue={user?.country || ''} /></label><label>{t("Ville")}<input name="buyerCity" required maxLength="80" autoComplete="address-level2" /></label></div>
                  <label>{t("Mode de remise")}<select value={orderFulfillmentMethod} onChange={(event) => setOrderFulfillmentMethod(event.target.value)}><option value="pickup">{t("Retrait auprès du vendeur")}</option><option value="delivery">{t("Livraison à l'adresse")}</option></select></label>
                  {orderFulfillmentMethod === 'delivery' && <label>{t("Adresse de livraison")}<textarea name="deliveryAddress" required maxLength="300" rows="2" autoComplete="street-address" /></label>}
                  <label>{t("Message au vendeur (facultatif)")}<textarea name="buyerNote" maxLength="500" rows="3" /></label>
                  <label>{t("Quantité")}<input name="quantity" type="number" min="1" max="99" step="1" required value={orderQuantity} onChange={(event) => setOrderQuantity(Math.max(1, Math.min(99, Number(event.target.value) || 1)))} /></label>
                  <div className="order-total"><span>{t("Sous-total : ")}</span><strong>{formatPrice(Number(orderProduct.price) * orderQuantity, orderProduct.currency)}</strong></div>
                  <div className="order-no-payment"><ShieldCheck size={16} /><span>{t("Aucun paiement n’est effectué maintenant. Le vendeur confirme la disponibilité et les modalités de remise.")}</span></div>
                  {orderError && <p className="form-notice" role="alert">{t(orderError)}</p>}
                  <button className="button button-dark publish-button" type="submit" disabled={orderBusy}>{orderBusy ? t("Envoi de la commande...") : <>{t("Envoyer la commande")} <ArrowRight size={16} /></>}</button>
                </form>
              </>
            )}
          </section>
        </div>
      )}
      {selectedProduct && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedProduct(null); }}>
          <section className="product-detail-modal" role="dialog" aria-modal="true" aria-labelledby="product-detail-title">
            <button className="icon-button detail-close" aria-label={t("Fermer")} onClick={() => setSelectedProduct(null)}><X size={20} /></button>
            <div className="detail-photo">{selectedProduct.image ? <img src={imageSource(selectedProduct.image)} alt={selectedProduct.title} /> : <div className="photo-placeholder"><Camera size={30} /><span>{t("Photo de l’annonce")}</span></div>}</div>
            <div className="detail-content"><div className="section-kicker">{t(selectedProduct.category)}{t(" · ")}{t(selectedProduct.country)}</div><h2 id="product-detail-title">{selectedProduct.title}</h2><div className="detail-price">{formatPrice(selectedProduct.price, selectedProduct.currency)}</div><p className="detail-description">{selectedProduct.description || t("Le vendeur n’a pas encore ajouté de description.")}</p><div className="detail-seller"><span className="seller-avatar">{selectedProduct.seller.slice(0, 1)}</span><span><strong>{selectedProduct.seller}</strong><small><MapPin size={12} />{t(" ")}{selectedProduct.city}{t(", ")}{t(selectedProduct.country)}</small></span></div>{sellerProfile && <p className="seller-stats">{sellerProfile.followerCount}{t(sellerProfile.followerCount === 1 ? " abonné · " : " abonnés · ")}{sellerProfile.productCount}{t(sellerProfile.productCount === 1 ? " annonce" : " annonces")}</p>}<div className={selectedProduct.sellerId && !selectedProduct.isDemo && selectedProduct.sellerId !== user?.id ? "detail-actions has-order" : "detail-actions"}><button className="button button-outline" onClick={() => toggleFollow(selectedProduct)} disabled={selectedProduct.sellerId === user?.id}>{following.includes(selectedProduct.sellerId) ? t("Boutique suivie") : t("Suivre la boutique")}</button><button className="button button-dark" onClick={() => beginConversation(selectedProduct)} disabled={selectedProduct.sellerId === user?.id}><MessageCircle size={16} />{t(" ")}{selectedProduct.sellerId === user?.id ? t("Ta propre annonce") : t("Écrire au vendeur")}</button>{selectedProduct.sellerId && !selectedProduct.isDemo && selectedProduct.sellerId !== user?.id && <button className="button button-dark" onClick={() => openOrder(selectedProduct)}><ShoppingBag size={16} />{t(" Commander")}</button>}</div>{user?.accountType === 'seller' && selectedProduct.sellerId !== user.id && <p className="seller-buyer-note">{t("En tant que vendeur, tu peux aussi commander auprès d’autres boutiques depuis cette fiche.")}</p>}<div className="form-footnote"><ShieldCheck size={15} />{t(" Messagerie privée : seuls les participants ont accès à la conversation.")}</div></div>
          </section>
        </div>
      )}
      {ordersOpen && user && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOrdersOpen(false); }}>
          <section className="sell-modal orders-modal" role="dialog" aria-modal="true" aria-labelledby="orders-title" aria-busy={Boolean(orderUpdatingId)}>
            <div className="modal-heading"><div><div className="section-kicker">RINIVO</div><h2 id="orders-title">{t("Mes commandes")}</h2></div><button className="icon-button" aria-label={t("Fermer")} onClick={() => setOrdersOpen(false)}><X size={21} /></button></div>
            <p className="modal-intro">{t("Les nouvelles commandes des clients et tes demandes d’achat apparaîtront ici.")}</p>
            <div className="orders-toolbar"><button className="button button-outline" type="button" onClick={exportOrdersCsv} disabled={!orders.length}><Download size={15} />{t("Exporter les commandes (CSV)")}</button></div>
            {ordersLoading ? <p className="orders-state" role="status">{t("Chargement des commandes...")}</p> : ordersError ? <p className="form-notice" role="alert">{t(ordersError)}</p> : !orders.length ? <p className="orders-state">{t("Aucune commande pour le moment.")}</p> : (
              <div className="orders-list">
                {orders.map((order) => {
                  const isSale = order.sellerId === user.id;
                  const statusLabel = ({ pending: 'En attente', confirmed: 'Confirmée', preparing: 'En préparation', ready: 'Prête', completed: 'Terminée', rejected: 'Refusée', cancelled: 'Annulée' })[order.status] || 'En attente';
                  const nextSellerAction = ({ pending: ['confirmed', 'Confirmer la commande'], confirmed: ['preparing', 'Passer en préparation'], preparing: ['ready', 'Marquer comme prête'], ready: ['completed', 'Terminer la commande'] })[order.status];
                  return <article className="order-card" key={order.id}>
                    <div className="order-card-heading"><div><span className="order-role">{t(isSale ? 'Commande reçue' : 'Ma demande')}</span><h3>{order.productTitle}</h3></div><span className={`order-status status-${order.status}`}>{t(statusLabel)}</span></div>
                    <div className="order-card-meta"><span>{t("Référence de commande")}: <strong>{order.orderCode}</strong></span><time>{new Date(order.createdAt).toLocaleString(language === 'zh' ? 'zh-CN' : language)}</time></div>
                    <div className="order-card-details">
                      <span>{t("Quantité")}: {order.quantity}</span><strong>{t("Sous-total : ")}{formatPrice(order.subtotal, order.currency)}</strong>
                      <span>{t("Mode : ")}{t(order.fulfillmentMethod === 'delivery' ? 'Livraison à l’adresse' : 'Retrait auprès du vendeur')}</span>
                      <span>{t(isSale ? 'Client' : 'Vendeur')}: {isSale ? order.buyerName : order.sellerName}</span>
                      <span>{t("Téléphone : ")}{order.buyerPhone}</span>
                      {order.buyerEmail && <span>{t("E-mail : ")}{order.buyerEmail}</span>}
                      <span>{t("Ville")}: {order.buyerCity}{t(", ")}{t(order.buyerCountry)}</span>
                      {order.fulfillmentMethod === 'delivery' && order.deliveryAddress && <span className="order-address">{t("Adresse : ")}{order.deliveryAddress}</span>}
                      {order.buyerNote && <span className="order-address">{t("Note : ")}{order.buyerNote}</span>}
                    </div>
                    {(isSale && nextSellerAction || !isSale && order.buyerId === user.id && order.status === 'pending') && <div className="order-actions">
                      {isSale && nextSellerAction && <button className="button button-dark" type="button" disabled={Boolean(orderUpdatingId)} onClick={() => void updateOrderStatus(order, nextSellerAction[0])}>{orderUpdatingId === order.id ? t("Mise à jour...") : t(nextSellerAction[1])}</button>}
                      {isSale && ['pending', 'confirmed', 'preparing'].includes(order.status) && <button className="button button-outline order-reject" type="button" disabled={Boolean(orderUpdatingId)} onClick={() => void updateOrderStatus(order, 'rejected')}>{orderUpdatingId === order.id ? t("Mise à jour...") : t("Refuser la commande")}</button>}
                      {!isSale && order.buyerId === user.id && order.status === 'pending' && <button className="button button-outline order-reject" type="button" disabled={Boolean(orderUpdatingId)} onClick={() => void updateOrderStatus(order, 'cancelled')}>{orderUpdatingId === order.id ? t("Mise à jour...") : t("Annuler ma demande")}</button>}
                    </div>}
                  </article>;
                })}
              </div>
            )}
            {ordersError && !ordersLoading && orders.length > 0 && <p className="form-notice" role="alert">{t(ordersError)}</p>}
          </section>
        </div>
      )}
      {messagesOpen && user && (
        <div className="modal-backdrop messages-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMessagesOpen(false); }}>
          <section className="messages-modal" role="dialog" aria-modal="true" aria-labelledby="messages-title">
            <div className="messages-heading"><div><div className="section-kicker">{t("ÉCHANGE ENTRE MEMBRES")}</div><h2 id="messages-title">{t("Messages")}</h2></div><button className="icon-button" aria-label={t("Fermer les messages")} onClick={() => setMessagesOpen(false)}><X size={21} /></button></div>
            <div className="messages-layout">
              <aside className="conversation-list" aria-label={t("Conversations")}>
                <label className="message-search-wrap">
                  <span>{t("Nouveau message")}</span>
                  <span className="message-search-field"><Search size={14} aria-hidden="true" /><input type="search" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder={t("Chercher un membre par nom")} aria-label={t("Chercher un membre par nom")} autoComplete="off" /></span>
                </label>
                {messageSearch.trim().length >= 2 ? <div className="message-search-results" aria-live="polite">
                  {messageSearchLoading ? <p className="message-search-hint" role="status">{t("Recherche en cours…")}</p> : messageSearchError ? <p className="message-search-hint" role="alert">{t(messageSearchError)}</p> : !messageSearchResults.length ? <p className="message-search-hint">{t("Aucun membre trouvé.")}</p> : messageSearchResults.filter((person) => person.id !== user.id).map((person) => <button className="message-search-result" key={person.id} onClick={() => { setMessageSearch(''); setMessageSearchResults([]); void beginConversationWithUser(person); }}><span className="seller-avatar">{person.displayName.slice(0, 1)}</span><span><strong>{person.displayName}</strong><small>{person.accountType === 'seller' ? t("Vendeur") : t("Utilisateur")}{person.country ? ` · ${t(person.country)}` : ''}</small></span><MessageCircle size={14} /></button>)}
                </div> : <div className="conversation-items">
                {safeConversations.length ? safeConversations.map((conversation) => {
                  const presence = presenceLabel(conversation.otherUser.lastSeenAt, language, t);
                  return <button key={conversation.id} className={`conversation-item ${activeConversationId === conversation.id ? 'selected' : ''}`} onClick={() => selectConversation(conversation)}><span className="seller-avatar presence-avatar">{conversation.otherUser.displayName.slice(0, 1)}{presence.online && <i className="presence-avatar-dot" aria-hidden="true" />}</span><span><strong>{conversation.otherUser.displayName}</strong><small className={`presence-line ${presence.online ? 'is-online' : ''}`}><i className="presence-dot" aria-hidden="true" />{presence.label}</small><small>{conversation.latestMessage || t("Nouvelle conversation")}</small></span></button>;
                }) : <p className="conversation-empty">{t("Aucune conversation pour le moment.")}</p>}
                </div>}
              </aside>
              <div className="message-thread">
                {activeConversation ? <>
                  <div className="thread-heading"><span className="seller-avatar">{activeConversation.otherUser.displayName.slice(0, 1)}</span><span className="thread-contact"><strong>{activeConversation.otherUser.displayName}</strong>{(() => { const presence = presenceLabel(activeConversation.otherUser.lastSeenAt, language, t); return <small className={`presence-line ${presence.online ? 'is-online' : ''}`} role="status"><i className="presence-dot" aria-hidden="true" />{presence.label}</small>; })()}</span></div>
                  <div className="message-list" aria-live="polite">{safeMessages.map((message) => { const timestamp = new Date(message.createdAt); const isMine = message.senderId === user.id; return <div key={message.id} className={`message-bubble ${isMine ? 'mine' : ''}`}><p>{message.text}</p><div className="message-bubble-footer">{!Number.isNaN(timestamp.getTime()) && <time>{timestamp.toLocaleTimeString(language === 'zh' ? 'zh-CN' : language, { hour: '2-digit', minute: '2-digit' })}</time>}{isMine && <button className="message-delete" type="button" aria-label={t("Supprimer mon message")} title={t("Supprimer mon message")} disabled={deletingMessageId === message.id} onClick={() => void deleteMessage(message)}><Trash2 size={13} /></button>}</div></div>; })}</div>
                  <form className="message-compose" onSubmit={sendMessage}><input value={messageText} onChange={(event) => setMessageText(event.target.value)} maxLength="2000" placeholder={t("Écris ton message…")} aria-label={t("Écrire un message")} /><button className="button button-dark" type="submit" aria-label={t(messageSending ? "Envoi en cours…" : "Envoyer le message")} title={t(messageSending ? "Envoi en cours…" : "Envoyer le message")} aria-busy={messageSending} disabled={messageSending || !messageText.trim()}><Send size={16} /><span className="sr-only">{t(messageSending ? "Envoi en cours…" : "Envoyer le message")}</span></button></form>
                </> : <div className="thread-empty"><MessageCircle size={27} /><h3>{t("Écris à un vendeur")}</h3><p>{t("Choisis une annonce, puis ouvre une conversation privée avec sa boutique.")}</p><button className="button button-outline" onClick={() => { setMessagesOpen(false); setActiveTab('market'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t("Explorer le marché")}</button></div>}
                <div className="message-security-note"><ShieldCheck size={14} />{t(" Conversation privée, accès réservé aux participants.")}</div>
                {messageError && <p className="form-notice" role="alert">{t(messageError)}</p>}
              </div>
            </div>
          </section>
        </div>
      )}
      {notice && !sellOpen && <div className="toast" role="status"><Check size={16} />{t(notice)}</div>}
    </div>
  );
}
