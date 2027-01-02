import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, Check, Clock3, ExternalLink, Megaphone, Newspaper, Plus, Radio, Send, Users, X } from 'lucide-react';
import { api, upload } from './api';
import type { Me, Room } from './types';

type Post = {
  id: string; kind: 'event' | 'announcement'; title: string; body: string; roomId: string | null;
  imageId: string | null; startsAt: string | null; location: string; publishedAt: string;
  going: number; interested: number; myRsvp: 'going' | 'interested' | null; author: string;
};
type NewsItem = { id: number; title: string; summary: string; url: string; category: string; publishedAt: string | null; source: string; sourceId: string };
type Source = { id: string; name: string; category: string; enabled: boolean; lastSyncedAt: string | null };
type Proposal = { id: string; title: string; body: string; startsAt: string; location: string; createdAt: string; roomId: string | null; author: string };

const dateLabel = (value?: string | null) => value
  ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
  : 'Date non précisée';

export default function CommunityCenter({ me, rooms, refreshKey = 0 }: { me: Me; rooms: Room[]; refreshKey?: number }) {
  const [tab, setTab] = useState<'news' | 'events' | 'announcements'>('news');
  const [posts, setPosts] = useState<Post[]>([]);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [category, setCategory] = useState('Toutes');
  const [draftKind, setDraftKind] = useState<'event' | 'announcement'>('event');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const canManage = !!me.permissions.manage_rooms;
  const categories = ['Toutes', ...new Set(news.map((item) => item.category))];

  async function load() {
    try {
      const data = await api<{ posts: Post[]; news: NewsItem[]; sources: Source[] }>('/community');
      setPosts(data.posts); setNews(data.news); setSources(data.sources);
      if (canManage) {
        const [s, p] = await Promise.all([
          api<Source[]>('/admin/news-sources'),
          api<Proposal[]>('/admin/community/proposals'),
        ]);
        setSources(s); setProposals(p);
      }
      setError('');
    } catch (e) { setError((e as Error).message); }
  }
  useEffect(() => { void load(); }, [refreshKey]); // eslint-disable-line
  useEffect(() => { setDraftKind(tab === 'announcements' ? 'announcement' : 'event'); }, [tab]);

  async function respond(post: Post, status: 'going' | 'interested') {
    try {
      await api(`/community/posts/${post.id}/rsvp`, 'PUT', { status: post.myRsvp === status ? null : status });
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    setBusy(true); setError(''); setNotice('');
    try {
      const kind = canManage ? String(f.get('kind') || draftKind) as 'event' | 'announcement' : 'event';
      if (!canManage) {
        await api('/community/proposals', 'POST', {
          title: f.get('title'), body: f.get('body'), startsAt: new Date(String(f.get('startsAt') || '')).toISOString(),
          location: f.get('location'), roomId: f.get('roomId') || null,
        });
        setNotice('Proposition transmise à l’administration pour validation.');
      } else {
        let imageId: string | null = null;
        const file = (form.elements.namedItem('visual') as HTMLInputElement | null)?.files?.[0];
        if (file) {
          const image = await upload(file, file.name, { purpose: 'background' }, () => {});
          imageId = image.id;
        }
        await api('/admin/community/posts', 'POST', {
          kind, title: f.get('title'), body: f.get('body'), location: f.get('location'),
          roomId: f.get('roomId') || null, imageId,
          startsAt: kind === 'event' ? new Date(String(f.get('startsAt') || '')).toISOString() : null,
          publishAt: f.get('publishAt') ? new Date(String(f.get('publishAt'))).toISOString() : undefined,
        });
        setNotice('Publication enregistrée. Sa programmation sera respectée.');
      }
      form.reset();
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function review(id: string, decision: 'approve' | 'reject') {
    try {
      await api(`/admin/community/proposals/${id}/decision`, 'POST', { decision });
      setNotice(decision === 'approve' ? 'Événement approuvé.' : 'Proposition refusée.');
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  async function toggleSource(source: Source) {
    try {
      await api(`/admin/news-sources/${source.id}`, 'PATCH', { enabled: !source.enabled });
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  async function cancelPost(post: Post) {
    if (!confirm(`Annuler « ${post.title} » ?`)) return;
    try { await api(`/admin/community/posts/${post.id}`, 'DELETE'); await load(); }
    catch (e) { setError((e as Error).message); }
  }

  const visibleNews = news.filter((item) => category === 'Toutes' || item.category === category);
  const visiblePosts = posts.filter((post) => tab === 'events' ? post.kind === 'event' : post.kind === 'announcement');

  return (
    <div className="page scroll community-page">
      <section className="community-hero">
        <div className="community-hero-orbit" aria-hidden="true" />
        <span className="community-kicker"><Radio /> GANG NETWORK · LIVE FEED</span>
        <h1>Le monde du <em>Gang.</em></h1>
        <p>Les nouvelles, les rendez-vous et les annonces de ta communauté.</p>
        <div className="community-tabs" role="tablist" aria-label="Espace communauté">
          <button type="button" role="tab" aria-selected={tab === 'news'} className={tab === 'news' ? 'on' : ''} onClick={() => setTab('news')}><Newspaper /> Actualités</button>
          <button type="button" role="tab" aria-selected={tab === 'events'} className={tab === 'events' ? 'on' : ''} onClick={() => setTab('events')}><CalendarDays /> Événements</button>
          <button type="button" role="tab" aria-selected={tab === 'announcements'} className={tab === 'announcements' ? 'on' : ''} onClick={() => setTab('announcements')}><Megaphone /> Annonces</button>
        </div>
      </section>

      {notice && <div className="community-notice" role="status"><Check /> {notice}<button type="button" onClick={() => setNotice('')} aria-label="Fermer"><X /></button></div>}
      {error && <p className="error" role="alert">{error}</p>}

      {tab === 'news' && <>
        <section className="community-section-head">
          <div><span>VEILLE AUTOMATISÉE</span><h2>À la une</h2><p>Articles publiés par des sources indépendantes, sans republier leur contenu intégral.</p></div>
          <span className="community-count">{visibleNews.length} ARTICLES</span>
        </section>
        <div className="community-filter" aria-label="Filtrer les actualités">
          {categories.map((item) => <button key={item} type="button" className={category === item ? 'on' : ''} onClick={() => setCategory(item)}>{item}</button>)}
        </div>
        <div className="community-news-grid">
          {visibleNews.map((item) => <article key={item.id} className="community-news-card">
            <div className="community-card-meta"><span>{item.category}</span><time>{dateLabel(item.publishedAt)}</time></div>
            <h3>{item.title}</h3>
            {item.summary && <p>{item.summary}</p>}
            <footer><span>{item.source}</span><a href={item.url} target="_blank" rel="noopener noreferrer">Lire la source <ExternalLink /></a></footer>
          </article>)}
        </div>
        {!visibleNews.length && <div className="community-empty"><Newspaper /><b>Aucune actualité disponible</b><span>Les sources activées seront affichées dès qu’elles auront fourni de nouveaux articles.</span></div>}
        {canManage && <section className="community-panel">
          <div className="community-section-head"><div><span>CONTRÔLE ÉDITORIAL</span><h2>Sources connectées</h2><p>Les flux RSS sont limités à une liste de domaines approuvés.</p></div></div>
          <div className="community-source-list">{sources.map((source) => <label key={source.id} className="community-source">
            <span><b>{source.name}</b><small>{source.category}{source.lastSyncedAt ? ' · Synchronisé ' + dateLabel(source.lastSyncedAt) : ''}</small></span>
            <input type="checkbox" checked={source.enabled} onChange={() => void toggleSource(source)} aria-label={`Activer ${source.name}`} />
          </label>)}</div>
        </section>}
      </>}

      {tab !== 'news' && <>
        <section className="community-section-head">
          <div><span>{tab === 'events' ? 'RENDEZ-VOUS DU GANG' : 'COMMUNICATION OFFICIELLE'}</span><h2>{tab === 'events' ? 'Prochains événements' : 'Annonces du Gang'}</h2><p>{tab === 'events' ? 'Participe aux rendez-vous et manifeste ton intérêt.' : 'Les informations officielles de la communauté.'}</p></div>
          <span className="community-count">{visiblePosts.length} PUBLICATIONS</span>
        </section>
        <div className="community-post-list">
          {visiblePosts.map((post) => <article className="community-post-card" key={post.id}>
            <div className="community-card-meta"><span>{post.kind === 'event' ? 'ÉVÉNEMENT' : 'ANNONCE'}</span><time>{dateLabel(post.publishedAt)}</time></div>
            <h3>{post.title}</h3>
            <p>{post.body}</p>
            {post.kind === 'event' && <div className="community-event-meta">
              <span><CalendarDays /> {dateLabel(post.startsAt)}</span>
              {post.location && <span><Radio /> {post.location}</span>}
              <span><Users /> {post.going} participant(s) · {post.interested} intéressé(s)</span>
            </div>}
            {post.imageId && <img className="community-post-image" src={`/api/files/${post.imageId}`} alt="" loading="lazy" />}
            {post.roomId && <small className="community-post-room">Salon : {rooms.find((r) => r.id === post.roomId)?.name || 'Espace du Gang'}</small>}
            <footer>
              <span>Publié par {post.author || 'Administration'}</span>
              {post.kind === 'event' && <div className="community-rsvp">
                <button type="button" className={post.myRsvp === 'going' ? 'on' : ''} onClick={() => void respond(post, 'going')}><Check /> Je participe</button>
                <button type="button" className={post.myRsvp === 'interested' ? 'on' : ''} onClick={() => void respond(post, 'interested')}>Intéressé</button>
              </div>}
              {canManage && <button type="button" className="community-cancel" onClick={() => void cancelPost(post)}>Annuler</button>}
            </footer>
          </article>)}
        </div>
        {!visiblePosts.length && <div className="community-empty"><CalendarDays /><b>Rien de programmé pour l’instant</b><span>Les publications apparaîtront ici après leur date de diffusion.</span></div>}
      </>}

      {(canManage || tab === 'events') && <section className="community-panel community-create">
        <div className="community-section-head"><div><span>{canManage ? 'COMMAND CENTER' : 'PARTICIPATION DES MEMBRES'}</span><h2>{canManage ? 'Programmer une publication' : 'Proposer un événement'}</h2><p>{canManage ? 'Prépare une annonce ou un événement et choisis son moment de diffusion.' : 'Ta proposition sera examinée par l’administration avant publication.'}</p></div><Plus /></div>
        <form className="community-create-form" onSubmit={create}>
          {canManage && <label>TYPE DE PUBLICATION<select name="kind" value={draftKind} onChange={(e) => setDraftKind(e.target.value as 'event' | 'announcement')}><option value="event">Événement</option><option value="announcement">Annonce</option></select></label>}
          <label>TITRE<input name="title" required minLength={3} maxLength={100} placeholder="Nom de l’événement ou de l’annonce" /></label>
          <label>DESCRIPTION<textarea name="body" required minLength={1} maxLength={3000} rows={4} placeholder="Donne les informations utiles…" /></label>
          <div className="community-form-grid">
            {(!canManage || draftKind === 'event') && <label>DATE DE L’ÉVÉNEMENT<input name="startsAt" type="datetime-local" required /></label>}
            <label>LIEU / SALON<input name="location" maxLength={160} placeholder="Ex. : En ligne, QG Gaming…" /></label>
          </div>
          <label>SALON CONCERNÉ<select name="roomId" defaultValue=""><option value="">Toute la communauté</option>{rooms.filter((r) => r.kind !== 'dm').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          {canManage && <>
            <label>DATE DE PUBLICATION<input name="publishAt" type="datetime-local" /></label>
            <label>VISUEL (OPTIONNEL)<input name="visual" type="file" accept="image/jpeg,image/png,image/webp,image/gif" /></label>
          </>}
          <button className="primary" disabled={busy}><Send /> {busy ? 'Enregistrement…' : canManage ? 'Enregistrer et programmer' : 'Envoyer la proposition'}</button>
        </form>
      </section>}

      {canManage && tab === 'events' && <section className="community-panel">
        <div className="community-section-head"><div><span>VALIDATION ADMINISTRATIVE</span><h2>Propositions reçues</h2><p>Les idées des membres restent invisibles publiquement jusqu’à leur approbation.</p></div></div>
        <div className="community-proposal-list">
          {proposals.map((proposal) => <article key={proposal.id} className="community-proposal">
            <div><b>{proposal.title}</b><small>{proposal.author} · {dateLabel(proposal.startsAt)}</small><p>{proposal.body}</p>{proposal.location && <small>{proposal.location}</small>}</div>
            <div><button type="button" className="primary" onClick={() => void review(proposal.id, 'approve')}>Approuver</button><button type="button" onClick={() => void review(proposal.id, 'reject')}>Refuser</button></div>
          </article>)}
          {!proposals.length && <p className="community-muted">Aucune proposition en attente.</p>}
        </div>
      </section>}
    </div>
  );
}
