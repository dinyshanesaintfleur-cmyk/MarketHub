import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Camera, Check, Clock3, Heart, ImagePlus, Video,
  MapPin, MessageCircle, Plus, Send, Settings, Share2, ShoppingBag,
  Sparkles, Store, Trash2, Users, X,
} from 'lucide-react';

const apiBase = (import.meta.env.DEV ? '' : import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const MAX_VIDEO_BYTES = 25_000_000;
const MAX_VIDEO_SECONDS = 120;

function imageSource(image) {
  if (!image) return '';
  if (image.startsWith('http')) return image;
  const normalizedPath = image.startsWith('/') ? image : `/${image}`;
  if (normalizedPath === '/uploads/markethub-sneaker-promo-18s.mp4') {
    return `${window.location.origin}/uploads/rinivo-sneaker-promo-18s.mp4`;
  }
  return `${apiBase}${image}`;
}

function timeAgo(value, language) {
  const timestamp = Date.parse(value);
  const locale = language === 'zh' ? 'zh-CN' : language;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (!Number.isFinite(timestamp)) return relative.format(0, 'second');
  const minutes = Math.max(1, Math.floor((Date.now() - timestamp) / 60000));
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, 'hour');
  return relative.format(-Math.floor(hours / 24), 'day');
}

function normalizeComment(comment) {
  if (!comment || typeof comment !== 'object') return null;
  return {
    id: String(comment.id || `${comment.userId || 'member'}-${comment.createdAt || Date.now()}`),
    author: typeof comment.author === 'string' && comment.author.trim() ? comment.author.trim() : 'Membre',
    text: typeof comment.text === 'string' ? comment.text : '',
    createdAt: comment.createdAt || '',
  };
}

function photoToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function PostMedia({ post, t, onOpenImage }) {
  const [failed, setFailed] = useState(false);
  const isVideo = post.mediaType === 'video' || /\.mp4(?:$|[?#])/i.test(post.image || '');

  if (!post.image || failed) {
    return <div className="post-media-unavailable" role="status">
      {isVideo && <Video size={22} aria-hidden="true" />}
      <span>{t(isVideo ? 'Cette vidéo n’est plus accessible pour le moment.' : 'Cette image n’est plus accessible pour le moment.')}</span>
    </div>;
  }

  if (isVideo) {
    return <video className="post-video" src={imageSource(post.image)} controls preload="metadata" playsInline aria-label={`${t('Vidéo publiée par')} ${post.author}`} onError={() => setFailed(true)} />;
  }

  return <button className="post-image-button" aria-label={`${t('Ouvrir la photo de')} ${post.author}`} onClick={onOpenImage}>
    <img src={imageSource(post.image)} alt={`Publication de ${post.author}`} loading="lazy" onError={() => setFailed(true)} />
  </button>;
}

export default function SocialFeed({ api, user, following = [], onRequireAccount, onOpenProfile, onChangeAccountType, onOpenSettings, onFollow, onMessageUser, onMarket, onMessages, actionIntent, onActionHandled, refreshKey = 0, language, t }) {
  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [postOpen, setPostOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [selectedStory, setSelectedStory] = useState(null);
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [activeFilter, setActiveFilter] = useState('Pour toi');
  const [commentsOpen, setCommentsOpen] = useState('');
  const [commentsByPost, setCommentsByPost] = useState({});
  const [commentsLoading, setCommentsLoading] = useState({});
  const [commentsErrors, setCommentsErrors] = useState({});
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [composerCaption, setComposerCaption] = useState('');
  const [storyCaption, setStoryCaption] = useState('');
  const [imageData, setImageData] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [videoData, setVideoData] = useState('');
  const [videoPreview, setVideoPreview] = useState('');
  const [composerError, setComposerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingPostId, setDeletingPostId] = useState('');
  const [deletingStoryId, setDeletingStoryId] = useState('');
  const [notice, setNotice] = useState('');

  async function deletePost(post) {
    if (!user || post.userId !== user.id || deletingPostId) return;
    if (!window.confirm(t("Supprimer cette publication ?"))) return;
    setDeletingPostId(post.id);
    try {
      await api(`/posts/${encodeURIComponent(post.id)}`, { method: 'DELETE' });
      setPosts((current) => current.filter((item) => item.id !== post.id));
      setCommentsOpen((current) => current === post.id ? '' : current);
      setNotice('Publication supprimée.');
      window.setTimeout(() => setNotice(''), 3000);
    } catch (error) {
      setNotice(error.message || 'La publication n’a pas pu être supprimée.');
    } finally {
      setDeletingPostId('');
    }
  }

  async function deleteStory(story) {
    if (!user || story.userId !== user.id || deletingStoryId) return;
    if (!window.confirm(t("Supprimer cette story ?"))) return;
    setDeletingStoryId(story.id);
    try {
      await api(`/stories/${encodeURIComponent(story.id)}`, { method: 'DELETE' });
      setStories((current) => current.filter((item) => item.id !== story.id));
      setSelectedStory((current) => current?.id === story.id ? null : current);
      setNotice(t("Story supprimée."));
      window.setTimeout(() => setNotice(''), 3000);
    } catch (error) {
      setNotice(error.message || 'La story n’a pas pu être supprimée.');
    } finally {
      setDeletingStoryId('');
    }
  }

  async function loadFeed() {
    setLoading(true);
    try {
      const [feed, activeStories] = await Promise.all([api('/feed'), api('/stories')]);
      setPosts(feed.posts || []);
      setStories(activeStories.stories || []);
      setFeedError('');
    } catch (error) {
      setFeedError(error.message || 'Le fil ne peut pas être chargé pour le moment.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadFeed(); }, [refreshKey]);

  useEffect(() => {
    if (loading || !posts.length || !window.location.hash.startsWith('#post-')) return;
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) window.requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [loading, posts.length]);

  useEffect(() => {
    if (!actionIntent) return;
    if (actionIntent.type === 'post') setPostOpen(true);
    if (actionIntent.type === 'story') setStoryOpen(true);
    if (actionIntent.type === 'profile') {
      const profile = actionIntent.profile || user;
      setSelectedProfile(profile ? { id: profile.id, displayName: profile.displayName, country: profile.country } : null);
    }
    if (actionIntent.type === 'home-feed') {
      setSelectedProfile(null);
      setActiveFilter('Pour toi');
      setCommentsOpen('');
    }
    if (actionIntent.type === 'following-feed') { setSelectedProfile(null); setActiveFilter('Abonnements'); }
    if (actionIntent.type === 'feed-comments') {
      setCommentsOpen(actionIntent.postId);
      void loadComments(actionIntent.postId);
    }
    onActionHandled?.();
  }, [actionIntent]);

  const visiblePosts = useMemo(() => posts.filter((post) => {
    if (selectedProfile) return post.userId === selectedProfile.id;
    if (activeFilter === 'Abonnements' && following.length) return following.includes(post.userId) || post.userId === user?.id;
    if (activeFilter === 'Abonnements') return post.userId === user?.id;
    return true;
  }), [posts, selectedProfile, activeFilter, following, user]);

  const suggestedMembers = useMemo(() => {
    const members = new Map();
    for (const post of posts) {
      if (!post.userId || post.userId === user?.id || members.has(post.userId)) continue;
      members.set(post.userId, {
        id: post.userId,
        displayName: post.author,
        country: post.country,
      });
    }
    return [...members.values()].slice(0, 4);
  }, [posts, user]);

  async function toggleLike(post) {
    if (!user) return onRequireAccount('login', { type: 'feed-like', postId: post.id });
    try {
      const result = await api(`/posts/${encodeURIComponent(post.id)}/like`, { method: post.likedByMe ? 'DELETE' : 'POST' });
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, likedByMe: result.liked, likeCount: result.likeCount } : item));
    } catch (error) { setNotice(error.message); }
  }

  async function loadComments(postId) {
    setCommentsLoading((current) => ({ ...current, [postId]: true }));
    setCommentsErrors((current) => ({ ...current, [postId]: '' }));
    try {
      const result = await api(`/posts/${encodeURIComponent(postId)}/comments`);
      const nextComments = Array.isArray(result.comments)
        ? result.comments.map(normalizeComment).filter(Boolean)
        : [];
      setCommentsByPost((current) => ({ ...current, [postId]: nextComments }));
    } catch (error) {
      setCommentsErrors((current) => ({ ...current, [postId]: error.message || 'Les commentaires ne peuvent pas être chargés.' }));
    } finally {
      setCommentsLoading((current) => ({ ...current, [postId]: false }));
    }
  }

  async function openComments(post) {
    if (commentsOpen === post.id) return setCommentsOpen('');
    setCommentsOpen(post.id);
    await loadComments(post.id);
  }

  async function submitComment(event, postId) {
    event.preventDefault();
    if (!user) return onRequireAccount('login', { type: 'feed-comments', postId });
    const text = commentDraft.trim();
    if (!text || commentSubmitting) return;
    setCommentSubmitting(true);
    setCommentsErrors((current) => ({ ...current, [postId]: '' }));
    try {
      const result = await api(`/posts/${encodeURIComponent(postId)}/comments`, { method: 'POST', body: { text } });
      const savedComment = normalizeComment(result.comment);
      if (!savedComment) throw new Error('Le commentaire n’a pas pu être confirmé. Réessaie.');
      setCommentsByPost((current) => ({
        ...current,
        [postId]: [...(current[postId] || []), savedComment],
      }));
      setPosts((current) => current.map((post) => post.id === postId
        ? { ...post, commentCount: (Number(post.commentCount) || 0) + 1 }
        : post));
      setCommentDraft('');
    } catch (error) {
      setCommentsErrors((current) => ({ ...current, [postId]: error.message || 'Le commentaire n’a pas pu être publié.' }));
    } finally {
      setCommentSubmitting(false);
    }
  }

  async function sharePost(post) {
    const shareUrl = `${window.location.origin}/#post-${encodeURIComponent(post.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: `Publication de ${post.author}`, text: post.caption, url: shareUrl });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setNotice('Lien copié. Tu peux le partager.');
        window.setTimeout(() => setNotice(''), 2600);
      } else setNotice('Le partage n’est pas disponible sur cet appareil.');
    } catch (error) {
      if (error?.name !== 'AbortError') setNotice('Le partage n’a pas abouti.');
    }
  }

  function resetComposer() {
    setPostOpen(false);
    setStoryOpen(false);
    setComposerCaption('');
    setStoryCaption('');
    setImageData('');
    setImagePreview('');
    setVideoData('');
    setVideoPreview('');
    setComposerError('');
  }

  async function chooseImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) {
      setComposerError('Choisis une photo de moins de 2 Mo.');
      event.target.value = '';
      return;
    }
    setComposerError('');
    setVideoData('');
    setVideoPreview('');
    setImagePreview(URL.createObjectURL(file));
    try { setImageData(await photoToDataUrl(file)); }
    catch { setComposerError('Cette photo ne peut pas être lue. Essaie un autre fichier.'); }
  }

  async function chooseVideo(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (file.type !== 'video/mp4' || !file.name.toLowerCase().endsWith('.mp4')) {
      setComposerError('Choisis une vidéo MP4.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setComposerError('La vidéo doit peser au maximum 25 Mo.');
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const metadata = document.createElement('video');
    metadata.preload = 'metadata';
    metadata.onloadedmetadata = async () => {
      URL.revokeObjectURL(objectUrl);
      if (!Number.isFinite(metadata.duration) || metadata.duration <= 0 || metadata.duration > MAX_VIDEO_SECONDS) {
        setComposerError('La vidéo doit durer au maximum 2 minutes.');
        return;
      }
      setComposerError('');
      setImageData('');
      setImagePreview('');
      setVideoPreview(URL.createObjectURL(file));
      try { setVideoData(await photoToDataUrl(file)); }
      catch { setComposerError('Cette vidéo ne peut pas être lue. Essaie un autre fichier.'); }
    };
    metadata.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setComposerError('Impossible de lire cette vidéo MP4.');
    };
    metadata.src = objectUrl;
  }

  async function publishPost(event) {
    event.preventDefault();
    if (!user) return onRequireAccount('register', { type: 'post' });
    if (!composerCaption.trim() && !imageData && !videoData) return setComposerError('Ajoute un texte, une photo ou une vidéo à ta publication.');
    setBusy(true);
    setComposerError('');
    try {
      const result = await api('/posts', { method: 'POST', body: { caption: composerCaption, imageDataUrl: imageData, videoDataUrl: videoData } });
      setPosts((current) => [result.post, ...current]);
      resetComposer();
      setNotice('Ta publication est en ligne.');
      window.setTimeout(() => setNotice(''), 2600);
    } catch (error) { setComposerError(error.message); }
    finally { setBusy(false); }
  }

  async function publishStory(event) {
    event.preventDefault();
    if (!user) return onRequireAccount('register', { type: 'story' });
    if (!imageData) return setComposerError('Ajoute une photo pour créer ta story.');
    setBusy(true);
    setComposerError('');
    try {
      const result = await api('/stories', { method: 'POST', body: { caption: storyCaption, imageDataUrl: imageData } });
      setStories((current) => [result.story, ...current]);
      resetComposer();
      setNotice('Ta story restera visible pendant 24 heures.');
      window.setTimeout(() => setNotice(''), 3000);
    } catch (error) { setComposerError(error.message); }
    finally { setBusy(false); }
  }

  async function openProfile(profile) {
    setSelectedProfile(profile);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function requestProfile() {
    if (onOpenProfile) return void onOpenProfile();
    if (!user) return onRequireAccount('login', { type: 'profile' });
    void openProfile({ id: user.id, displayName: user.displayName, country: user.country });
  }

  return (
    <main className="social-page" id="top">
      <div className="social-layout">
        <aside className="social-side-nav" aria-label={t("Navigation du fil")}>
          <button className={!selectedProfile && activeFilter === 'Pour toi' ? 'is-active' : ''} onClick={() => { setSelectedProfile(null); setActiveFilter('Pour toi'); }}><Sparkles size={18} />{t(" Pour toi")}</button>
          <button className={activeFilter === 'Abonnements' ? 'is-active' : ''} onClick={() => { if (!user) return onRequireAccount('login', { type: 'following-feed' }); setSelectedProfile(null); setActiveFilter('Abonnements'); }}><Users size={18} />{t(" Abonnements")}</button>
          <button onClick={onMarket}><ShoppingBag size={18} />{t(" Le marché")}</button>
          <button onClick={onMessages}><MessageCircle size={18} />{t(" Messages")}</button>
          <button onClick={requestProfile}><Store size={18} />{t(" Mon espace")}</button>
          <button className="social-side-publish" onClick={() => user ? setPostOpen(true) : onRequireAccount('register', { type: 'post' })}><Plus size={18} />{t(" Créer")}</button>
          <div className="social-side-foot"><strong>Rinivo</strong><span>{t("Les idées voyagent.")}</span></div>
        </aside>

        <section className="social-timeline" aria-label={selectedProfile ? `${t('Publications de')} ${selectedProfile.displayName}` : t('Fil d’actualité')}>
          {selectedProfile && <div className="profile-banner"><button aria-label={t("Retour au fil")} onClick={() => setSelectedProfile(null)}><ArrowLeft size={18} /></button><div className="profile-avatar">{selectedProfile.displayName?.slice(0, 1) || t("M")}</div><div className="profile-banner-copy"><h1>{selectedProfile.displayName}</h1><p><MapPin size={13} />{t(" ")}{selectedProfile.country ? t(selectedProfile.country) : t("Communauté Rinivo")}{t(" · ")}{posts.filter((post) => post.userId === selectedProfile.id).length}{t(" publications")}</p>{selectedProfile.id === user?.id && <span className="profile-role">{user.accountType === 'seller' ? t("Compte vendeur") : t("Utilisateur normal")}</span>}</div><div className="profile-banner-actions">{selectedProfile.id === user?.id ? <><button className="button button-outline" onClick={onChangeAccountType}>{t("Type de compte")}</button><button className="button button-outline profile-settings-button" onClick={onOpenSettings}><Settings size={15} />{t(" Paramètres")}</button></> : <><button className="button button-outline" onClick={() => onFollow?.({ sellerId: selectedProfile.id, seller: selectedProfile.displayName })}>{following.includes(selectedProfile.id) ? t("Suivi") : t("Suivre")}</button>{user && following.includes(selectedProfile.id) && <button className="button button-dark" onClick={() => onMessageUser?.({ id: selectedProfile.id, displayName: selectedProfile.displayName })}><MessageCircle size={15} />{t(" Écrire")}</button>}</>}</div></div>}

          {!selectedProfile && <>
            <section className="stories-panel" aria-label={t("Stories")}>
              <div className="feed-section-heading"><div><span className="section-kicker">{t("LES MOMENTS DU JOUR")}</span><h1>{t("Moments partagés")}</h1></div><span className="story-lifetime"><Clock3 size={13} />{t(" 24 h")}</span></div>
              <div className="stories-strip">
                <button className="story-card story-own" onClick={() => user ? setStoryOpen(true) : onRequireAccount('register', { type: 'story' })}>
                  <span className="story-cover own-cover"><span className="story-add"><Plus size={17} /></span></span>
                  <span className="story-author">{t("Votre story")}</span>
                </button>
                {stories.map((story) => <button className="story-card" key={story.id} onClick={() => setSelectedStory(story)} aria-label={`${t('Voir la story de')} ${story.author}`}>
                  <span className="story-cover" style={{ backgroundImage: `url("${imageSource(story.image)}")` }}><span className="story-avatar-ring"><span>{story.author.slice(0, 1)}</span></span></span>
                  <span className="story-author">{story.author}</span>
                </button>)}
                {!loading && !stories.length && <p className="stories-empty">{t("Les stories des membres apparaîtront ici.")}</p>}
              </div>
            </section>

            <section className="composer-prompt" aria-label={t("Créer une publication")}>
              <div className="feed-avatar">{user?.displayName?.slice(0, 1) || t("M")}</div>
              <button className="composer-open" onClick={() => user ? setPostOpen(true) : onRequireAccount('register', { type: 'post' })}>{t("Quoi de neuf ?")}</button>
              <button className="composer-photo" aria-label={t("Créer une publication photo")} onClick={() => user ? setPostOpen(true) : onRequireAccount('register', { type: 'post' })}><ImagePlus size={19} /></button>
              <button className="composer-photo" aria-label={t("Publier une vidéo")} onClick={() => user ? setPostOpen(true) : onRequireAccount('register', { type: 'post' })}><Video size={19} /></button>
            </section>

            <div className="feed-filter-row"><div><span className="section-kicker">{t("LE FIL RINIVO")}</span><h2>{t("Fil d’actualité")}</h2></div><div className="feed-filter-buttons"><button className={activeFilter === 'Pour toi' ? 'selected' : ''} onClick={() => setActiveFilter('Pour toi')}>{t("Pour toi")}</button><button className={activeFilter === 'Abonnements' ? 'selected' : ''} onClick={() => { if (!user) return onRequireAccount('login', { type: 'following-feed' }); setActiveFilter('Abonnements'); }}>{t("Abonnements")}</button></div></div>
          </>}

          {feedError && <div className="feed-error" role="alert">{t(feedError)}<button onClick={loadFeed}>{t("Réessayer")}</button></div>}
          {loading && <div className="feed-loading" aria-label={t("Chargement du fil")}><span /><span /><span /></div>}
          {!loading && !visiblePosts.length && <div className="feed-empty"><div className="empty-icon"><Sparkles size={24} /></div><h3>{selectedProfile ? t("Pas encore de publication") : activeFilter === 'Abonnements' ? t("Ton fil commence ici") : t("Le fil se prépare")}</h3><p>{selectedProfile ? t("Cette boutique partagera bientôt ses nouveautés.") : t("Suis des personnes pour voir leurs publications et leurs idées.")}</p><button className="button button-dark" onClick={selectedProfile ? () => setSelectedProfile(null) : onMarket}>{selectedProfile ? t("Retour au fil") : t("Découvrir le marché")}{t(" ")}<ArrowRight size={15} /></button></div>}

          {visiblePosts.map((post) => <article className="social-post" id={`post-${post.id}`} key={post.id}>
            <header className="post-header"><button className="post-author-avatar" onClick={() => void openProfile({ id: post.userId, displayName: post.author, country: post.country })}>{post.author.slice(0, 1)}</button><div className="post-author-copy"><button className="post-author-name" onClick={() => void openProfile({ id: post.userId, displayName: post.author, country: post.country })}>{post.author}</button><span>{post.country ? `${t(post.country)} · ` : ''}{timeAgo(post.createdAt, language)}</span></div>{post.userId === user?.id && <div className="post-header-actions"><button className="post-delete" aria-label={t("Supprimer ma publication")} title={t("Supprimer ma publication")} disabled={deletingPostId === post.id} onClick={() => void deletePost(post)}><Trash2 size={16} />{t(deletingPostId === post.id ? "Suppression…" : "Supprimer")}</button></div>}{post.userId !== user?.id && <div className="post-header-actions"><button className="post-follow" onClick={() => onFollow?.({ sellerId: post.userId, seller: post.author })}>{following.includes(post.userId) ? t("Suivi") : t("Suivre")}</button>{user && following.includes(post.userId) && <button className="post-message" onClick={() => onMessageUser?.({ id: post.userId, displayName: post.author })}><MessageCircle size={13} />{t(" Écrire")}</button>}</div>}</header>
            {post.caption && <p className="post-caption">{post.caption}</p>}
            {(post.image || post.mediaType === 'video') && <PostMedia post={post} t={t} onOpenImage={() => setSelectedStory({ ...post, author: post.author, image: post.image })} />}
            <div className="post-stats"><span><span className="like-dot"><Heart size={11} fill="currentColor" /></span>{post.likeCount || 0}{t((post.likeCount || 0) === 1 ? " réaction" : " réactions")}</span><button onClick={() => void openComments(post)}>{post.commentCount || 0}{t((post.commentCount || 0) === 1 ? " commentaire" : " commentaires")}</button></div>
            <div className="post-actions"><button className={post.likedByMe ? 'liked' : ''} onClick={() => void toggleLike(post)}><Heart size={18} fill={post.likedByMe ? 'currentColor' : 'none'} />{t(" J’aime")}</button><button onClick={() => void openComments(post)}><MessageCircle size={18} />{t(" Commenter")}</button><button onClick={() => void sharePost(post)}><Share2 size={17} />{t(" Partager")}</button></div>
            {commentsOpen === post.id && <div className="post-comments"><div className="comment-list">{(commentsByPost[post.id] || []).map((comment) => <div className="post-comment" key={comment.id}><span className="comment-avatar">{comment.author.slice(0, 1)}</span><p><strong>{comment.author}</strong>{comment.text}<time>{timeAgo(comment.createdAt, language)}</time></p></div>)}{commentsLoading[post.id] && !(commentsByPost[post.id] || []).length && <p className="no-comments">{t("Chargement des commentaires…")}</p>}{!commentsLoading[post.id] && !commentsErrors[post.id] && !(commentsByPost[post.id] || []).length && <p className="no-comments">{t("Pas encore de commentaire. Lance la conversation.")}</p>}{commentsErrors[post.id] && <p className="no-comments" role="status">{t(commentsErrors[post.id])}{t(" ")}<button type="button" onClick={() => void loadComments(post.id)}>{t("Réessayer")}</button></p>}</div><form className="comment-form" onSubmit={(event) => void submitComment(event, post.id)}><input value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} maxLength="500" placeholder={t("Écrire un commentaire…")} aria-label={t("Écrire un commentaire")} /><button type="submit" aria-label={t("Publier le commentaire")} disabled={!commentDraft.trim() || commentSubmitting}><Send size={16} /></button></form></div>}
          </article>)}
        </section>

        <aside className="social-right-rail" aria-label={t("Découvertes Rinivo")}>
          <section className="people-suggestions" aria-label={t("Membres à découvrir")}>
            <div className="suggestions-heading"><div><span className="section-kicker">{t("TA COMMUNAUTÉ")}</span><h2>{t("Membres à découvrir")}</h2></div><Users size={18} /></div>
            {suggestedMembers.length ? suggestedMembers.map((member) => {
              const isFollowing = following.includes(member.id);
              return <div className="suggested-member" key={member.id}>
                <button className="suggested-member-profile" onClick={() => void openProfile(member)}>
                  <span className="suggested-member-avatar">{member.displayName?.slice(0, 1) || t("M")}</span>
                  <span className="suggested-member-copy"><strong>{member.displayName}</strong><small>{member.country ? t(member.country) : t("Membre Rinivo")}</small></span>
                </button>
                <button className={isFollowing ? "suggestion-message" : "suggestion-follow"} onClick={() => isFollowing
                  ? onMessageUser?.({ id: member.id, displayName: member.displayName })
                  : onFollow?.({ sellerId: member.id, seller: member.displayName })}>
                  {isFollowing ? <MessageCircle size={14} /> : <Plus size={14} />}
                  {t(isFollowing ? "Écrire" : "Suivre")}
                </button>
              </div>;
            }) : <p className="suggestions-empty">{t("Les nouveaux membres apparaîtront ici.")}</p>}
          </section>
          <section className="market-mini-card market-mini-card-compact">
            <span className="market-mini-icon"><ShoppingBag size={17} /></span>
            <div><div className="section-kicker">{t("LE MARCHÉ")}</div><p>{t("Découvre les produits partagés par la communauté.")}</p></div>
            <button className="market-mini-link" onClick={onMarket}>{t("Explorer le marché")}<ArrowRight size={15} /></button>
          </section>
          <p className="social-legal">{t("Rinivo · Les idées voyagent.")}<br />{t("Les stories disparaissent après 24 heures.")}</p>
        </aside>
      </div>

      {selectedStory && <div className="story-viewer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedStory(null); }}><section className="story-viewer" role="dialog" aria-modal="true" aria-label={`${t('Story de')} ${selectedStory.author}`}><img src={imageSource(selectedStory.image)} alt="" /><div className="story-viewer-shade" /><div className="story-progress"><span /></div><div className="story-viewer-head"><span className="story-avatar-ring"><span>{selectedStory.author.slice(0, 1)}</span></span><strong>{selectedStory.author}</strong><small>{selectedStory.createdAt ? timeAgo(selectedStory.createdAt, language) : t("À la une")}</small>{selectedStory.expiresAt && selectedStory.userId === user?.id && <button aria-label={t("Supprimer ma story")} title={t("Supprimer ma story")} disabled={deletingStoryId === selectedStory.id} onClick={() => void deleteStory(selectedStory)}><Trash2 size={19} /></button>}<button aria-label={t("Fermer la story")} onClick={() => setSelectedStory(null)}><X size={21} /></button></div><div className="story-viewer-caption">{selectedStory.caption || t("À découvrir sur Rinivo")}</div></section></div>}

      {(postOpen || storyOpen) && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) resetComposer();
        }}>
          <section className="sell-modal social-composer-modal" role="dialog" aria-modal="true" aria-labelledby="social-compose-title">
            <div className="modal-heading">
              <div>
                <div className="section-kicker">{storyOpen ? t("VISIBLE PENDANT 24 HEURES") : t("PARTAGER AVEC LA COMMUNAUTÉ")}</div>
                <h2 id="social-compose-title">{storyOpen ? t("Créer une story") : t("Nouvelle publication")}</h2>
              </div>
              <button className="icon-button" aria-label={t("Fermer")} onClick={resetComposer}><X size={20} /></button>
            </div>
            <form className="sell-form" onSubmit={storyOpen ? publishStory : publishPost}>
              <label>
                {storyOpen ? t("Ta story") : t("Ton message")}
                <textarea
                  value={storyOpen ? storyCaption : composerCaption}
                  onChange={(event) => storyOpen ? setStoryCaption(event.target.value) : setComposerCaption(event.target.value)}
                  rows={3}
                  maxLength={storyOpen ? 180 : 2200}
                  placeholder={t(storyOpen ? "Ajoute une légende courte…" : "Partage ce que tu veux raconter…")}
                />
              </label>
              <label className="photo-upload">
                {imagePreview ? <img src={imagePreview} alt={t("Aperçu de la photo")} /> : <span className="upload-icon"><Camera size={20} /></span>}
                <span><strong>{t("Ajouter une photo")}</strong><small>{t("JPG, PNG ou WebP · 2 Mo maximum")}</small></span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void chooseImage(event)} />
              </label>
              {videoPreview && !storyOpen && <video className="compose-video-preview" src={videoPreview} controls muted playsInline aria-label={t("Aperçu de la vidéo choisie")} />}
              {!storyOpen && <label className="photo-upload">
                <span className="upload-icon"><Video size={20} /></span>
                <span><strong>{videoPreview ? t("Remplacer la vidéo") : t("Ajouter une vidéo")}</strong><small>{t("MP4 · 2 minutes maximum · 25 Mo maximum")}</small></span>
                <input type="file" accept="video/mp4,.mp4" onChange={(event) => void chooseVideo(event)} />
              </label>}
              {composerError && <p className="form-notice" role="alert">{t(composerError)}</p>}
              <button className="button button-dark publish-button" type="submit" disabled={busy}>
                {busy ? t("Publication…") : storyOpen ? t("Publier la story") : t("Publier")}<ArrowRight size={16} />
              </button>
            </form>
          </section>
        </div>
      )}
      {notice && <div className="toast" role="status"><Check size={16} />{t(notice)}</div>}
    </main>
  );
}
