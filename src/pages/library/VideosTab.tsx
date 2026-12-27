import { usePhoneLayout, isDesktopLayout } from '../../hooks/usePhoneLayout';
import { PhonePicker, PhoneToolbar } from '../../components/PhoneToolbar';
import { usesSessionLists } from '../../lib/nativePlatform';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { motion } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { PlayCircle, Plus, Search, ExternalLink, Film, CreditCard as Edit2, Trash2, MoreVertical, X, MessageCircle, Send, Loader2, Bell, BellOff, Eye } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Modal } from '../../components/Modal';
import { Select } from '../../components/Select';
import { EmptyState } from '../../components/EmptyState';
import type { Video } from '../../types';
import { cacheSnapshot, loadSnapshot } from '../../lib/syncedPreferences';
import { listCacheScope, peekListSnapshot, invalidateDeviceSnapshots, readDeviceSnapshot, writeDeviceSnapshot } from '../../lib/deviceCache';
import { useNativeCachedImage } from '../../lib/nativeImageCache';
import { matchVideoSetlist, type VideoSetlist } from '../../lib/videoSetlist';
import { VideoSetlistSongs } from '../../components/VideoSetlistSongs';

const categories = ['General', 'Worship', 'Tutorial', 'Sermon', 'Conference', 'Other'];
const VIDEOS_PER_PAGE = 20;
const VIDEO_SNAPSHOT_KEY = 'library:videos';
const VIDEO_SETS_SNAPSHOT_KEY = 'library:video-sets';

interface VideoSetlistLibrary {
  identity: string;
  items: VideoSetlist[];
  status: 'loading' | 'ready' | 'saved' | 'unavailable';
}

const categoryColors: Record<string, string> = {
  Worship: 'bg-brand-100 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300',
  Tutorial: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
  Sermon: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300',
  Conference: 'bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300',
  Other: 'bg-gray-100 dark:bg-white/[0.07] text-gray-600 dark:text-gray-400',
  General: 'bg-gray-100 dark:bg-white/[0.07] text-gray-600 dark:text-gray-400',
};

const containerVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12, filter: 'blur(4px)' },
  show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] } },
};

interface VideoComment {
  id: string;
  video_id: string;
  user_id: string;
  content: string;
  created_at: string;
  profiles?: { first_name: string; last_name: string; avatar_url: string | null } | null;
}

interface VideoViewer {
  user_id: string;
  first_viewed_at: string;
  last_viewed_at: string;
  view_count: number;
  profiles?: { first_name: string; last_name: string; avatar_url: string | null } | null;
}

interface YouTubeMetadata {
  title: string;
  thumbnail_url: string;
}

function VideoThumbnail({ url, alt, className, loading = 'lazy', fallback = null }: {
  url: string;
  alt: string;
  className: string;
  loading?: 'lazy' | 'eager';
  fallback?: React.ReactNode;
}) {
  const image = useNativeCachedImage(url, { lazy: loading === 'lazy' });
  if (loading === 'lazy') return (
    <div ref={image.observeRef} className="h-full w-full">
      {image.src
        ? <img src={image.src} alt={alt} loading={loading} className={className} onError={() => { image.retryRemoteOnError(); }} />
        : fallback}
    </div>
  );
  if (!image.src) return <>{fallback}</>;
  return <img src={image.src} alt={alt} loading={loading} className={className} onError={() => { image.retryRemoteOnError(); }} />;
}

function timestampToSeconds(value: string) {
  const parts = value.split(':').map(Number);
  if (parts.some(part => !Number.isFinite(part))) return null;
  if (parts.length === 2) {
    const [minutes, seconds] = parts;
    return seconds < 60 ? minutes * 60 + seconds : null;
  }
  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts;
    return minutes < 60 && seconds < 60 ? hours * 3600 + minutes * 60 + seconds : null;
  }
  return null;
}

function TimestampedComment({ content, onSeek }: { content: string; onSeek: (seconds: number) => void }) {
  const parts = content.split(/(\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)/g);
  return (
    <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-gray-600 dark:text-white/65">
      {parts.map((part, index) => {
        const seconds = timestampToSeconds(part);
        return seconds === null ? part : (
          <button
            key={`${part}-${index}`}
            type="button"
            onClick={() => onSeek(seconds)}
            className="mx-0.5 inline-flex rounded-md bg-emerald-500/12 px-1.5 font-mono text-xs font-black text-emerald-600 transition-colors hover:bg-emerald-500/22 dark:text-emerald-400"
            aria-label={`Play video from ${part}`}
          >
            {part}
          </button>
        );
      })}
    </p>
  );
}

function getYouTubeId(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.hostname === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] || null;
    if (!url.hostname.endsWith('youtube.com')) return null;
    if (url.pathname === '/watch') return url.searchParams.get('v');
    const [, type, id] = url.pathname.split('/');
    return ['embed', 'shorts', 'live'].includes(type) ? id || null : null;
  } catch {
    return null;
  }
}

function getYouTubeEmbedUrl(value: string) {
  const id = getYouTubeId(value);
  return id ? `https://www.youtube.com/embed/${id}` : '';
}

function getVideoSortDate(video: Video) {
  const monthDate = video.title.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\b/i);
  if (monthDate) {
    const uploadedYear = new Date(video.created_at).getFullYear();
    const year = monthDate[3] || (Number.isFinite(uploadedYear) ? String(uploadedYear) : String(new Date().getFullYear()));
    const parsed = Date.parse(`${monthDate[1].replace('.', '')} ${monthDate[2]}, ${year}`);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.parse(video.created_at);
}

function splitVideoTitleDate(title: string) {
  const match = title.match(/^\s*((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+\d{4})\s*[-–—]\s*(.+?)\s*$/i);
  if (!match) return { dateLabel: '', displayTitle: title };
  const parsedDate = Date.parse(match[1].replace('.', ''));
  return {
    dateLabel: Number.isFinite(parsedDate) ? format(new Date(parsedDate), 'MMM d, yyyy') : match[1],
    displayTitle: match[2],
  };
}

async function fetchYouTubeMetadata(url: string): Promise<YouTubeMetadata> {
  if (!getYouTubeId(url)) throw new Error('Only valid YouTube links can be added.');
  const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
  if (!response.ok) throw new Error('YouTube could not read this video. Check that it is public or unlisted.');
  const metadata = await response.json() as YouTubeMetadata;
  if (!metadata.title) throw new Error('YouTube did not return a title for this video.');
  return metadata;
}

export function VideosTab() {
  const phone = usePhoneLayout();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, organization, offlineMode, isProductionDirector } = useAuth();
  const cacheScope = listCacheScope(user?.id, organization?.id);
  const listIdentity = JSON.stringify([user?.id ?? null, organization?.id ?? null]);
  const { toast } = useToast();
  const [videos, setVideos] = useState<Video[]>([]);
  const [videosIdentity, setVideosIdentity] = useState(listIdentity);
  const [cacheStatus, setCacheStatus] = useState<'none' | 'refreshing' | 'saved' | 'offline' | 'updated'>('none');
  const requestGeneration = useRef(0);
  const currentIdentity = useRef(listIdentity);
  const hasVisibleList = useRef(false);
  currentIdentity.current = listIdentity;
  const [viewCounts, setViewCounts] = useState<Record<string, number>>({});
  const [viewers, setViewers] = useState<VideoViewer[]>([]);
  const [viewersVideo, setViewersVideo] = useState<Video | null>(null);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [showSets, setShowSets] = useState(false);
  const [visibleCount, setVisibleCount] = useState(VIDEOS_PER_PAGE);
  const [showCreate, setShowCreate] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [showNotify, setShowNotify] = useState(false);
  const [selectedVideo, setSelectedVideo] = useState<Video | null>(null);
  const [creating, setCreating] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [createLinks, setCreateLinks] = useState('');
  const [createCategory, setCreateCategory] = useState('General');
  const [createDescription, setCreateDescription] = useState('');
  const [createNotifyMembers, setCreateNotifyMembers] = useState(false);
  const [showPlayer, setShowPlayer] = useState(false);
  const [playerUnavailable, setPlayerUnavailable] = useState(false);
  const [playerSetlistId, setPlayerSetlistId] = useState<string | null>(null);
  const [setlistLibrary, setSetlistLibrary] = useState<VideoSetlistLibrary>({ identity: listIdentity, items: [], status: 'loading' });
  const setlistRequestGeneration = useRef(0);

  const fetchVideoSetlists = useCallback(async () => {
    const generation = ++setlistRequestGeneration.current;
    const identity = listIdentity;
    const isCurrent = () => currentIdentity.current === identity && setlistRequestGeneration.current === generation;
    setSetlistLibrary({ identity, items: [], status: 'loading' });
    if (!user?.id || !organization?.id) return;
    let networkApplied = false;
    let savedItems: VideoSetlist[] | null = null;
    const savedRead = Promise.all([
      readDeviceSnapshot<VideoSetlist[]>(cacheScope, VIDEO_SETS_SNAPSHOT_KEY),
      readDeviceSnapshot<{ setlists: VideoSetlist[] }>(cacheScope, 'library:songs-sets'),
    ]).then(([videoSets, songLibrary]) => {
      const items = videoSets?.value || songLibrary?.value.setlists;
      if (!isCurrent() || networkApplied || !Array.isArray(items)) return;
      savedItems = items;
      setSetlistLibrary({ identity, items, status: 'saved' });
    }).catch(() => {});
    if (offlineMode) {
      await savedRead;
      if (isCurrent() && !savedItems) setSetlistLibrary({ identity, items: [], status: 'unavailable' });
      return;
    }
    try {
      const { data, error } = await supabase.from('setlists')
        .select('id, status, event_id, events(title, event_date, event_type), setlist_songs(id, position, performed_key, songs(title, artist, song_key))')
        .eq('org_id', organization.id).eq('status', 'approved').order('created_at', { ascending: false });
      if (!isCurrent()) return;
      if (error) throw error;
      const items = (data || []) as unknown as VideoSetlist[];
      networkApplied = true;
      setSetlistLibrary({ identity, items, status: 'ready' });
      void writeDeviceSnapshot(cacheScope, VIDEO_SETS_SNAPSHOT_KEY, items).catch(() => {});
    } catch {
      await savedRead;
      if (isCurrent() && !savedItems) setSetlistLibrary({ identity, items: [], status: 'unavailable' });
    }
  }, [listIdentity, user?.id, organization?.id, cacheScope, offlineMode]);

  useEffect(() => {
    void fetchVideoSetlists();
    return () => { setlistRequestGeneration.current += 1; };
  }, [fetchVideoSetlists]);

  useEffect(() => {
    const state = location.state as { openModal?: string } | null;
    if (state?.openModal !== 'upload-video') return;
    setShowCreate(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentContent, setCommentContent] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const playerRef = useRef<HTMLIFrameElement>(null);
  const [form, setForm] = useState({
    title: '', description: '', video_url: '', thumbnail_url: '', category: 'General',
  });

  const fetchVideos = async (reset = false) => {
    const generation = ++requestGeneration.current;
    const identity = listIdentity;
    const scope = cacheScope;
    const isCurrent = () => currentIdentity.current === identity && requestGeneration.current === generation;
    if (reset) {
      const saved = peekListSnapshot<Video[]>(scope, VIDEO_SNAPSHOT_KEY);
      hasVisibleList.current = Boolean(saved);
      setVideos(saved ?? []);
      setVideosIdentity(identity);
      setViewCounts({});
      setSelectedVideo(null);
      setViewersVideo(null);
      setShowPlayer(false);
      setShowEdit(false);
      setShowDelete(false);
      setShowNotify(false);
      setOpenMenuId(null);
      setCacheStatus('none');
    }
    setLoading(!hasVisibleList.current);
    setLoadError('');
    if (scope) setCacheStatus(hasVisibleList.current ? 'refreshing' : 'none');
    let networkFinished = false;
    const savedRead = scope && !hasVisibleList.current
      ? readDeviceSnapshot<Video[]>(scope, VIDEO_SNAPSHOT_KEY).then(snapshot => {
          if (!isCurrent() || networkFinished || hasVisibleList.current || !snapshot || !Array.isArray(snapshot.value)) return;
          hasVisibleList.current = true;
          setVideos(snapshot.value);
          setVideosIdentity(identity);
          setLoading(false);
          setCacheStatus('saved');
        })
      : Promise.resolve();
    if (!user?.id || !organization?.id) {
      await savedRead;
      if (isCurrent()) { setLoading(false); setCacheStatus('none'); }
      return;
    }
    if (offlineMode) {
      await savedRead;
      if (isCurrent()) { setLoading(false); setCacheStatus('offline'); }
      return;
    }
    const { data, error } = await supabase
      .from('videos')
      .select('*')
      .order('created_at', { ascending: false });
    if (!isCurrent()) return;
    if (error) {
      await savedRead;
      if (!isCurrent()) return;
      if (scope) {
        setCacheStatus(hasVisibleList.current ? 'offline' : 'none');
        setLoadError(hasVisibleList.current ? 'Showing saved videos. Refresh when back online.' : 'The video library could not be loaded. Please try again.');
      } else {
        const snapshot = loadSnapshot<Video[]>('videos');
        if (snapshot) {
          hasVisibleList.current = true;
          setVideos(snapshot.value);
          setVideosIdentity(identity);
          setLoadError('Showing the last saved copy while the video library reconnects.');
        } else {
          setVideos([]);
          setLoadError('The video library could not be loaded. Please try again.');
        }
      }
    } else {
      const baseVideos = (data || []) as Video[];
      if (usesSessionLists() && !hasVisibleList.current) {
        // Uploader names and viewer counts can fill in after the videos appear.
        hasVisibleList.current = true;
        setVideos(baseVideos);
        setVideosIdentity(identity);
        setLoading(false);
      }
      const uploaderIds = [...new Set(baseVideos.map(video => video.uploaded_by).filter(Boolean))];
      const { data: uploaders } = uploaderIds.length
        ? await supabase.from('profiles').select('id, first_name, last_name').in('id', uploaderIds)
        : { data: [] };
      if (!isCurrent()) return;
      const uploaderMap = new Map((uploaders || []).map(profile => [profile.id, profile]));
      const hydratedVideos = baseVideos.map(video => ({ ...video, profiles: uploaderMap.get(video.uploaded_by) } as Video));
      networkFinished = true;
      hasVisibleList.current = true;
      setVideos(hydratedVideos);
      setVideosIdentity(identity);
      if (scope) {
        setCacheStatus('updated');
        void writeDeviceSnapshot(scope, VIDEO_SNAPSHOT_KEY, hydratedVideos);
      } else {
        cacheSnapshot('videos', hydratedVideos);
      }
      setLoading(false);

      // Viewer analytics are intentionally non-blocking: the library remains usable
      // even if this newer table is unavailable or its policy is still refreshing.
      const { data: viewRows, error: viewError } = await supabase.from('video_views').select('video_id');
      if (isCurrent() && !viewError) {
        setViewCounts((viewRows || []).reduce<Record<string, number>>((counts, row) => {
          counts[row.video_id] = (counts[row.video_id] || 0) + 1;
          return counts;
        }, {}));
      }
    }
    if (isCurrent()) setLoading(false);
  };

  useLayoutEffect(() => {
    void fetchVideos(true);
    return () => { requestGeneration.current += 1; };
    // The identity captures both account and organization; a new one starts a fresh read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listIdentity, offlineMode]);

  useEffect(() => {
    setVisibleCount(VIDEOS_PER_PAGE);
  }, [search, categoryFilter]);

  useEffect(() => {
    if (!showPlayer) return;
    const handlePlayerMessage = (event: MessageEvent) => {
      if (!event.origin.endsWith('youtube.com') && !event.origin.endsWith('youtube-nocookie.com')) return;
      try {
        const payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (payload?.event === 'onError') setPlayerUnavailable(true);
      } catch {
        // Ignore unrelated YouTube player messages.
      }
    };
    window.addEventListener('message', handlePlayerMessage);
    return () => window.removeEventListener('message', handlePlayerMessage);
  }, [showPlayer]);

  useEffect(() => {
    const handleClickOutside = () => setOpenMenuId(null);
    if (openMenuId) {
      document.addEventListener('click', handleClickOutside);
      return () => document.removeEventListener('click', handleClickOutside);
    }
  }, [openMenuId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const links = [...new Set(createLinks.split(/\s+/).map(link => link.trim()).filter(Boolean))];
    if (links.length === 0) {
      toast('info', 'Paste at least one YouTube link.');
      return;
    }
    setCreating(true);
    let rows: Array<Record<string, string | boolean>>;
    try {
      rows = await Promise.all(links.map(async videoUrl => {
        const metadata = await fetchYouTubeMetadata(videoUrl);
        return {
          title: metadata.title,
          description: createDescription.trim(),
          video_url: videoUrl,
          thumbnail_url: metadata.thumbnail_url,
          category: createCategory,
          uploaded_by: user.id,
          notify_members: isProductionDirector ? createNotifyMembers : true,
        };
      }));
    } catch (error) {
      setCreating(false);
      toast('error', error instanceof Error ? error.message : 'Could not read one of the YouTube links.');
      return;
    }
    const { error } = await supabase.from('videos').insert(rows);
    setCreating(false);
    if (error) { toast('error', error.message || 'Failed to add videos'); return; }
    if (currentIdentity.current !== listIdentity) return;
    requestGeneration.current += 1;
    if (cacheScope) await invalidateDeviceSnapshots(cacheScope, ['library:videos']);
    if (currentIdentity.current !== listIdentity) return;
    toast('success', `${rows.length} video${rows.length === 1 ? '' : 's'} added to the library`);
    setShowCreate(false);
    setCreateLinks('');
    setCreateCategory('General');
    setCreateDescription('');
    setCreateNotifyMembers(false);
    void fetchVideos();
  };

  const fetchComments = async (videoId: string) => {
    setCommentsLoading(true);
    const { data, error } = await supabase
      .from('video_comments')
      .select('id, video_id, user_id, content, created_at, profiles!video_comments_user_id_fkey(first_name, last_name, avatar_url)')
      .eq('video_id', videoId)
      .order('created_at', { ascending: true });
    setCommentsLoading(false);
    if (error) {
      toast('error', 'Comments could not be loaded.');
      return;
    }
    setComments((data || []) as unknown as VideoComment[]);
  };

  const openVideo = (video: Video) => {
    setSelectedVideo(video);
    setPlayerSetlistId(null);
    setPlayerUnavailable(false);
    setShowPlayer(true);
    setCommentContent('');
    void fetchComments(video.id);
    void supabase.rpc('record_video_view', { p_video_id: video.id }).then(() => {
      setViewCounts(current => ({ ...current, [video.id]: Math.max(1, current[video.id] || 0) }));
    });
  };

  const openViewers = async (video: Video, event: React.SyntheticEvent) => {
    event.preventDefault(); event.stopPropagation();
    setViewersVideo(video); setViewersLoading(true);
    const { data, error } = await supabase
      .from('video_views')
      .select('user_id, first_viewed_at, last_viewed_at, view_count, profiles!video_views_user_id_fkey(first_name, last_name, avatar_url)')
      .eq('video_id', video.id)
      .order('last_viewed_at', { ascending: false });
    setViewersLoading(false);
    if (error) { toast('error', 'Viewer history could not be loaded.'); setViewers([]); return; }
    setViewers((data || []) as unknown as VideoViewer[]);
  };

  useEffect(() => {
    if (loading || videos.length === 0) return;
    const videoId = new URLSearchParams(window.location.search).get('video');
    if (!videoId) return;
    const video = videos.find(item => item.id === videoId);
    if (video) openVideo(video);
    const url = new URL(window.location.href);
    url.searchParams.delete('video');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    // This runs only when the requested video becomes available after loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, videos]);

  const handlePlayerLoad = () => {
    playerRef.current?.contentWindow?.postMessage(JSON.stringify({
      event: 'command',
      func: 'addEventListener',
      args: ['onError'],
    }), '*');
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = commentContent.trim();
    if (!user || !organization || !selectedVideo || !content) return;
    setCommentSubmitting(true);
    const { error } = await supabase.from('video_comments').insert({
      org_id: organization.id,
      video_id: selectedVideo.id,
      user_id: user.id,
      content,
    });
    setCommentSubmitting(false);
    if (error) {
      toast('error', error.message || 'Comment could not be posted.');
      return;
    }
    setCommentContent('');
    await fetchComments(selectedVideo.id);
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!selectedVideo) return;
    const { error } = await supabase.from('video_comments').delete().eq('id', commentId);
    if (error) {
      toast('error', 'Comment could not be deleted.');
      return;
    }
    await fetchComments(selectedVideo.id);
  };

  const seekVideo = (seconds: number) => {
    const playerWindow = playerRef.current?.contentWindow;
    if (!playerWindow) return;
    playerWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [seconds, true] }), 'https://www.youtube.com');
    window.setTimeout(() => {
      playerWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), 'https://www.youtube.com');
    }, 80);
  };

  const handleEdit = (video: Video, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedVideo(video);
    setForm({ title: video.title, description: video.description || '', video_url: video.video_url, thumbnail_url: video.thumbnail_url || '', category: video.category });
    setShowEdit(true);
    setOpenMenuId(null);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVideo) return;
    setUpdating(true);
    const { error } = await supabase.from('videos').update(form).eq('id', selectedVideo.id);
    setUpdating(false);
    if (error) { toast('error', 'Failed to update video'); return; }
    if (currentIdentity.current !== listIdentity) return;
    requestGeneration.current += 1;
    if (cacheScope) {
      await invalidateDeviceSnapshots(cacheScope, ['library:videos']);
      if (currentIdentity.current !== listIdentity) return;
      const updated = videos.map(video => video.id === selectedVideo.id ? { ...video, ...form } : video);
      hasVisibleList.current = true;
      setVideos(updated);
      void writeDeviceSnapshot(cacheScope, VIDEO_SNAPSHOT_KEY, updated);
    }
    toast('success', 'Video updated');
    setShowEdit(false);
    setSelectedVideo(null);
    setForm({ title: '', description: '', video_url: '', thumbnail_url: '', category: 'General' });
    void fetchVideos();
  };

  const handleDeleteClick = (video: Video, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedVideo(video);
    setShowDelete(true);
    setOpenMenuId(null);
  };

  const handleDelete = async () => {
    if (!selectedVideo) return;
    setDeleting(true);
    const { error } = await supabase.from('videos').delete().eq('id', selectedVideo.id);
    setDeleting(false);
    if (error) { toast('error', 'Failed to delete video'); return; }
    if (currentIdentity.current !== listIdentity) return;
    requestGeneration.current += 1;
    if (cacheScope) {
      await invalidateDeviceSnapshots(cacheScope, ['library:videos']);
      if (currentIdentity.current !== listIdentity) return;
      const remaining = videos.filter(video => video.id !== selectedVideo.id);
      hasVisibleList.current = true;
      setVideos(remaining);
      void writeDeviceSnapshot(cacheScope, VIDEO_SNAPSHOT_KEY, remaining);
    }
    toast('success', 'Video deleted');
    setShowDelete(false);
    setSelectedVideo(null);
    void fetchVideos();
  };

  const handleNotifyClick = (video: Video, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedVideo(video);
    setShowNotify(true);
    setOpenMenuId(null);
  };

  const handleNotifyTeam = async () => {
    if (!selectedVideo || !isProductionDirector) return;
    setNotifying(true);
    const { data, error } = await supabase.rpc('notify_team_about_video', { p_video_id: selectedVideo.id });
    setNotifying(false);
    if (error) {
      toast('error', error.message || 'The team could not be notified.');
      return;
    }
    toast('success', `Notification sent to ${Number(data) || 0} team member${Number(data) === 1 ? '' : 's'}.`);
    setShowNotify(false);
    setSelectedVideo(null);
  };

  const canManageVideo = (video: Video) => (!cacheScope || cacheStatus === 'updated') && (video.uploaded_by === user?.id || isProductionDirector);

  const scopedVideos = videosIdentity === listIdentity ? videos : [];
  const setlistStatus = setlistLibrary.identity === listIdentity ? setlistLibrary.status : 'loading';
  const videoSetlistMatches = useMemo(() => {
    const scopedSetlists = setlistLibrary.identity === listIdentity ? setlistLibrary.items : [];
    return new Map((videosIdentity === listIdentity ? videos : []).map(video => [video.id, matchVideoSetlist(video.title, scopedSetlists)]));
  }, [videos, videosIdentity, listIdentity, setlistLibrary]);
  const playerMatch = selectedVideo ? videoSetlistMatches.get(selectedVideo.id) : undefined;
  const playerSetlist = playerMatch?.kind === 'matched' ? playerMatch.setlist
    : playerMatch?.kind === 'ambiguous' ? playerMatch.setlists.find(setlist => setlist.id === playerSetlistId) : undefined;
  const filtered = [...scopedVideos].sort((a, b) => {
    const dateDifference = getVideoSortDate(b) - getVideoSortDate(a);
    return dateDifference || Date.parse(b.created_at) - Date.parse(a.created_at);
  }).filter(v => {
    const matchedSet = videoSetlistMatches.get(v.id);
    const query = search.toLowerCase();
    const matchSearch = !search || v.title.toLowerCase().includes(query) || (v.description || '').toLowerCase().includes(query)
      || (matchedSet?.kind === 'matched' && matchedSet.setlist.setlist_songs?.some(song => song.songs?.title.toLowerCase().includes(query)));
    const matchCat = !categoryFilter || v.category === categoryFilter;
    return matchSearch && matchCat;
  });
  const visibleVideos = filtered.slice(0, visibleCount);

  const categoryOptions = [
    { label: 'All', value: '', count: scopedVideos.length },
    ...categories
      .map(category => ({
        label: category,
        value: category,
        count: scopedVideos.filter(video => video.category === category).length,
      }))
      .filter(option => option.count || option.value === categoryFilter),
  ];
  const getYouTubeThumb = (url: string) => {
    const id = getYouTubeId(url);
    return id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : '';
  };

  if (loading || videosIdentity !== listIdentity) {
    return (
      <div className="space-y-4 pt-1">
        <div className="flex gap-2">
          <div className="skeleton h-10 flex-1 rounded-2xl" />
          <div className="skeleton h-10 w-28 rounded-2xl" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="rounded-3xl overflow-hidden bg-white dark:bg-white/[0.025] border border-gray-200/80 dark:border-white/[0.06]">
              <div className="aspect-video skeleton rounded-none" />
              <div className="p-3.5 space-y-2">
                <div className="skeleton h-4 w-3/4 rounded-lg" />
                <div className="skeleton h-3 w-1/2 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const setsSwitch = (
    <button
      type="button"
      role="switch"
      aria-checked={showSets}
      aria-label="Show sets"
      onClick={() => setShowSets(current => !current)}
      className="group/sets inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl text-[13px] font-medium text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:text-white/90 max-[374px]:gap-1.5 max-[374px]:text-xs sm:px-2"
    >
      <span>Show Sets</span>
      <span
        aria-hidden="true"
        className={`relative h-[31px] w-[51px] shrink-0 rounded-full p-0.5 shadow-[inset_0_1px_2px_rgb(0_0_0/0.1)] motion-safe:transition-colors motion-safe:duration-200 ${showSets ? 'bg-[#34c759] dark:bg-[#30d158]' : 'bg-[#e5e5ea] dark:bg-[#39393d]'}`}
      >
        <span
          className={`block size-[27px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.22),0_2px_5px_rgb(0_0_0/0.12)] motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.22,1.35,0.36,1)] motion-safe:group-active/sets:scale-x-[1.13] ${showSets ? 'origin-right translate-x-5' : 'origin-left translate-x-0'}`}
        />
      </span>
    </button>
  );

  return (
    <div className="space-y-4 pb-2">

      {phone ? (
        <PhoneToolbar
          placeholder="Search videos or songs"
          search={search}
          onSearch={setSearch}
          action={
            <button type="button" className="phone-action" aria-label="Add Video" aria-haspopup="dialog" onClick={() => setShowCreate(true)}>
              <Plus className="size-4" /> Add
            </button>
          }
        >
          <PhonePicker
            label="Video category"
            value={categoryFilter}
            options={categoryOptions.map(option => option.value ? option : { ...option, label: 'All videos' })}
            count={filtered.length}
            onChange={setCategoryFilter}
          />
          {setsSwitch}
        </PhoneToolbar>
      ) : (
        <>
          <motion.div
            initial={isDesktopLayout() ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="desktop-video-filters -mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {[{ label: 'All', value: '', count: scopedVideos.length }, ...categories
                .filter(cat => scopedVideos.some(v => v.category === cat))
                .map(cat => ({ label: cat, value: cat, count: scopedVideos.filter(v => v.category === cat).length }))]
                .map(filter => {
                  const active = categoryFilter === filter.value;
                  return (
                    <button
                      key={filter.label}
                      type="button"
                      onClick={() => setCategoryFilter(active && filter.value ? '' : filter.value)}
                      aria-pressed={active}
                      className={`inline-flex h-11 shrink-0 items-center gap-3 rounded-full px-5 text-sm font-black transition-all active:scale-[0.98] ${
                        active
                          ? 'filter-selected'
                          : 'border border-gray-200 bg-white text-gray-700 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 dark:border-white/[0.08] dark:bg-white/[0.095] dark:text-white/[0.82] dark:hover:border-white/[0.08] dark:hover:bg-white/[0.14] dark:hover:text-white'
                      }`}
                    >
                      <span>{filter.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${active ? 'bg-black/15' : 'bg-gray-100 text-gray-600 dark:bg-white/[0.09] dark:text-white/[0.68]'}`}>
                        {filter.count}
                      </span>
                    </button>
                  );
                })}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
              <button
                type="button"
                role="switch"
                aria-checked={showSets}
                aria-label="Show sets"
                onClick={() => setShowSets(current => !current)}
                className="inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg px-1 text-xs font-semibold text-gray-600 transition-colors hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500 dark:text-white/65 dark:hover:text-emerald-300 sm:px-2"
              >
                <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${showSets ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-white/20'}`}>
                  <span className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${showSets ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                </span>
                Show sets
              </button>
              <button aria-haspopup="dialog"
                onClick={() => setShowCreate(true)}
                className="glass-action inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white/70 px-5 text-[13px] font-black text-gray-800 hover:bg-emerald-50 hover:text-emerald-800 dark:bg-white/[0.09] dark:text-white dark:hover:bg-white/[0.14]"
              >
                <Plus className="h-4 w-4" /> Add Video
              </button>
            </div>
          </motion.div>

          {/* ── Toolbar ───────────────────────────────────── */}
          <motion.div
            initial={isDesktopLayout() ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search videos or songs…"
                className="h-12 w-full rounded-full border border-slate-200 bg-white pl-10 pr-9 text-[13px] text-slate-900 outline-none transition-all placeholder:text-slate-500 focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-500/30 dark:border-white/[0.08] dark:bg-white/[0.055] dark:text-white dark:placeholder-white/30"
              />
              {search && (
                <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </motion.div>
        </>
      )}

      {loadError && cacheStatus !== 'offline' && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/[0.08] dark:text-amber-200">
          <span>{loadError}</span>
          <button type="button" onClick={() => void fetchVideos()} className="shrink-0 rounded-full bg-amber-100 px-3 py-1.5 text-xs font-black hover:bg-amber-200 dark:bg-white/10 dark:hover:bg-white/15">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="flex min-h-52 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-400" /></div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Film className="h-8 w-8" />}
          title="No videos found"
          description={search || categoryFilter ? 'Try adjusting your search or filter.' : 'Add a video to share with your team.'}
          action={!search && !categoryFilter ? <button aria-haspopup="dialog" onClick={() => setShowCreate(true)} className="glass-action glass-accent btn-primary"><Plus className="h-4 w-4" /> Add Video</button> : undefined}
        />
      ) : (
        <>
          <motion.div
            variants={containerVariants}
            initial={isDesktopLayout() ? false : "hidden"}
            animate="show"
            className={`grid ${showSets ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2'} gap-2.5 overflow-visible md:gap-4 lg:grid-cols-3`}
          >
            {visibleVideos.map(video => {
              const thumb = video.thumbnail_url || getYouTubeThumb(video.video_url);
              const canManage = canManageVideo(video);
              const catColor = categoryColors[video.category] ?? categoryColors.General;
              const titleParts = splitVideoTitleDate(video.title);
              const setlistMatch = videoSetlistMatches.get(video.id);
              return (
                <motion.div
                  key={video.id}
                  variants={itemVariants}
                  className="desktop-video-card group relative overflow-hidden rounded-2xl border border-gray-200 bg-white transition-colors duration-200 hover:border-emerald-200 hover:bg-emerald-50/30 dark:border-white/[0.08] dark:bg-white/[0.025] dark:hover:border-white/[0.08] dark:hover:bg-white/[0.045]"
                >
                  <button aria-haspopup="dialog"
                    type="button"
                    onClick={() => openVideo(video)}
                    className="block w-full text-left"
                  >
                    <div>
                      <div className="relative aspect-video w-full overflow-hidden bg-gray-100 dark:bg-white/[0.055]">
                      <VideoThumbnail
                        url={thumb}
                        alt={video.title}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                        fallback={<div className="flex h-full items-center justify-center"><Film className="h-8 w-8 text-white/18" /></div>}
                      />

                        <div className="desktop-video-overlay absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 backdrop-blur-md ring-1 ring-white/40">
                            <PlayCircle className="h-6 w-6 text-white" />
                          </div>
                        </div>
                        {titleParts.dateLabel && (
                          <span className="absolute bottom-2 left-2 z-10 inline-flex rounded-full bg-black/95 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-[0.08em] text-white shadow-[0_5px_18px_rgba(0,0,0,0.75)] ring-2 ring-white/45 sm:bottom-3 sm:left-3 sm:px-3 sm:text-[11px]">
                            {titleParts.dateLabel}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 p-3 sm:p-4 md:p-5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.1em] ${catColor}`}>
                            {video.category}
                          </span>
                        </div>
                        <p className="mt-1.5 min-w-0 text-[1rem] font-black leading-tight text-gray-900 dark:text-white sm:text-[1.12rem]" title={video.title}>
                          {titleParts.dateLabel
                            ? <span className="block truncate">{titleParts.displayTitle}</span>
                            : video.title}
                        </p>
                        {video.description && (
                          <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-gray-600 dark:text-white/48 sm:line-clamp-1">{video.description}</p>
                        )}
                        {showSets && setlistMatch?.kind === 'matched' && <VideoSetlistSongs setlist={setlistMatch.setlist} compact saved={setlistStatus === 'saved'} />}
                        {showSets && setlistMatch?.kind === 'ambiguous' && <p className="mt-3 border-t border-gray-100 pt-2.5 text-[11px] text-gray-500 dark:border-white/[0.07] dark:text-white/45">{setlistMatch.setlists.length} possible sets · Choose when viewing</p>}
                        {showSets && setlistMatch?.kind === 'unmatched' && setlistMatch.date && <p className="mt-3 text-[11px] text-gray-400 dark:text-white/35">{setlistStatus === 'loading' ? 'Loading matching set…' : setlistStatus === 'unavailable' ? 'Matching set unavailable' : 'No matching approved set yet'}</p>}
                        <div className="mt-2 flex min-w-0 flex-nowrap items-center justify-between gap-2 text-[10px] font-semibold text-gray-500 dark:text-white/32 sm:text-[11px]">
                          <span className="whitespace-nowrap text-gray-500 dark:text-white/48">
                            <span className="sr-only sm:not-sr-only">Uploaded </span><span className="font-mono">{format(parseISO(video.created_at), 'MMM d, yyyy')}</span>
                          </span>
                          <span aria-haspopup="dialog" role="button" tabIndex={0} onClick={event => openViewers(video, event)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') openViewers(video, event); }} className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-white/48 dark:hover:bg-white/10 dark:hover:text-white" aria-label={`See who viewed ${video.title}`}>
                            <Eye className="h-3.5 w-3.5" /> {viewCounts[video.id] || 0}
                          </span>
                        </div>
                      </div>
                    </div>

                  </button>

                  {/* Manage menu */}
                  {canManage && (
                    <div className="absolute right-2 top-2 z-20 sm:right-3 sm:top-3">
                      <div className="relative">
                        <button
                          onClick={e => { e.preventDefault(); e.stopPropagation(); setOpenMenuId(openMenuId === video.id ? null : video.id); }}
                          aria-label={`Manage ${video.title}`}
                          aria-expanded={openMenuId === video.id}
                          aria-haspopup="menu"
                          className="p-1.5 rounded-full bg-white/[0.075] text-white/60 backdrop-blur-sm ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.12] hover:text-white"
                        >
                          <MoreVertical className="h-3.5 w-3.5" />
                        </button>
                        {openMenuId === video.id && (
                          <div role="menu" className="absolute right-0 mt-1 w-36 bg-white dark:bg-[#232325] rounded-2xl shadow-xl ring-1 ring-black/[0.07] dark:ring-white/[0.08] py-1 z-30">
                            <button aria-haspopup="dialog"
                              onClick={e => handleEdit(video, e)}
                              className="w-full px-3 py-2 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.05] flex items-center gap-2 transition-colors"
                            >
                              <Edit2 className="h-3.5 w-3.5 text-gray-400" /> Edit
                            </button>
                            {isProductionDirector && (
                              <button aria-haspopup="dialog"
                                onClick={e => handleNotifyClick(video, e)}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/20"
                              >
                                <Bell className="h-3.5 w-3.5" /> Notify team
                              </button>
                            )}
                            <button aria-haspopup="dialog"
                              onClick={e => handleDeleteClick(video, e)}
                              className="w-full px-3 py-2 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-2 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </motion.div>

          {visibleCount < filtered.length && (
            <div className="flex justify-center pt-3">
              <button
                type="button"
                onClick={() => setVisibleCount(count => count + VIDEOS_PER_PAGE)}
                className="inline-flex h-11 items-center justify-center rounded-full border border-gray-200 bg-white px-6 text-sm font-black text-gray-800 transition-all hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] dark:border-white/[0.08] dark:bg-white/[0.095] dark:text-white dark:hover:border-white/[0.08] dark:hover:bg-white/[0.14] dark:hover:text-white"
              >
                Show more <span className="ml-2 text-gray-500 dark:text-white/45">{Math.min(VIDEOS_PER_PAGE, filtered.length - visibleCount)}</span>
              </button>
            </div>
          )}

          {!categoryFilter && !search && (
            <p className="text-center text-[11px] font-mono text-gray-400 dark:text-white/30 pt-1 tracking-wide">
              Showing {visibleVideos.length} of {scopedVideos.length} video{scopedVideos.length !== 1 ? 's' : ''}
            </p>
          )}
        </>
      )}

      {/* Create modal */}
      <Modal open={Boolean(viewersVideo)} onClose={() => { setViewersVideo(null); setViewers([]); }} title="Viewed by">
        <div className="space-y-3">
          <div><p className="font-black text-gray-900 dark:text-white">{viewersVideo?.title}</p><p className="mt-1 text-xs text-gray-500 dark:text-white/45">Only members who opened this video appear here.</p></div>
          {viewersLoading ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-emerald-500" /></div> : viewers.length === 0 ? (
            <p className="rounded-2xl bg-gray-50 px-4 py-8 text-center text-sm text-gray-500 dark:bg-white/[0.04] dark:text-white/45">No one has viewed this video yet.</p>
          ) : viewers.map(viewer => {
            const name = `${viewer.profiles?.first_name || ''} ${viewer.profiles?.last_name || ''}`.trim() || 'Team member';
            return <div key={viewer.user_id} className="flex items-center gap-3 rounded-2xl border border-gray-200 p-3 dark:border-white/10">
              {viewer.profiles?.avatar_url ? <img src={viewer.profiles.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-sm font-black text-emerald-500">{name.charAt(0)}</div>}
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-black text-gray-900 dark:text-white">{name}</p><p className="mt-0.5 text-xs text-gray-500 dark:text-white/45">Last viewed {format(parseISO(viewer.last_viewed_at), 'MMM d, yyyy · h:mm a')}</p></div>
              {viewer.view_count > 1 && <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-black text-gray-600 dark:bg-white/10 dark:text-white/60">{viewer.view_count}×</span>}
            </div>;
          })}
        </div>
      </Modal>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Add YouTube Videos">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">YouTube links</label>
            <textarea
              value={createLinks}
              onChange={e => setCreateLinks(e.target.value)}
              className="input-field min-h-36 resize-y"
              placeholder={'Paste one or several links\nOne link per line'}
              required
            />
            <p className="mt-2 text-xs leading-5 text-gray-400 dark:text-white/35">Titles and thumbnails are taken directly from YouTube. Public and unlisted videos are supported.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Category</label>
            <Select value={createCategory} onChange={setCreateCategory} options={categories.map(c => ({ value: c, label: c }))} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Shared description <span className="font-normal text-gray-400">(optional)</span></label>
            <textarea value={createDescription} onChange={e => setCreateDescription(e.target.value)} className="input-field h-20 resize-none" />
          </div>
          {isProductionDirector && (
            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-gray-200 bg-gray-50 p-4 dark:border-white/10 dark:bg-white/[0.035]">
              <span className="flex min-w-0 gap-3">
                <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${createNotifyMembers ? 'bg-emerald-500/15 text-emerald-500' : 'bg-gray-200 text-gray-500 dark:bg-white/10 dark:text-white/45'}`}>
                  {createNotifyMembers ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                </span>
                <span>
                  <span className="block text-sm font-bold text-gray-900 dark:text-white">Notify team members</span>
                  <span className="mt-1 block text-xs leading-5 text-gray-500 dark:text-white/45">
                    {createNotifyMembers
                      ? 'Each added video will send its own notification.'
                      : 'No notifications will be sent for this import. Recommended for backlog batches.'}
                  </span>
                </span>
              </span>
              <input
                type="checkbox"
                checked={createNotifyMembers}
                onChange={e => setCreateNotifyMembers(e.target.checked)}
                className="mt-2 h-5 w-5 shrink-0 accent-emerald-500"
                aria-label="Notify team members about these videos"
              />
            </label>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={creating} className="btn-primary">
              {creating ? <><Loader2 className="h-4 w-4 animate-spin" /> Reading YouTube…</> : 'Add videos'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Video player and discussion */}
      <Modal
        open={showPlayer}
        onClose={() => { setShowPlayer(false); setComments([]); setSelectedVideo(null); }}
        title={selectedVideo?.title || 'Video'}
        size="xl"
        bodyClassName="video-discussion-modal-body"
      >
        {selectedVideo && (
          <div className="video-discussion-layout flex min-h-[calc(90dvh-6.5rem)] flex-col gap-5 sm:min-h-0">
            <div className="video-discussion-player relative aspect-video shrink-0 overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
              {getYouTubeEmbedUrl(selectedVideo.video_url) && !playerUnavailable ? (
                <iframe
                  ref={playerRef}
                  className="h-full w-full"
                  src={`${getYouTubeEmbedUrl(selectedVideo.video_url)}?rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                  title={selectedVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  onLoad={handlePlayerLoad}
                />
              ) : (
                <div className="relative flex h-full items-center justify-center overflow-hidden">
                  {(selectedVideo.thumbnail_url || getYouTubeThumb(selectedVideo.video_url)) && (
                    <VideoThumbnail
                      url={selectedVideo.thumbnail_url || getYouTubeThumb(selectedVideo.video_url)}
                      alt=""
                      loading="eager"
                      className="absolute inset-0 h-full w-full scale-105 object-cover opacity-35 blur-sm"
                    />
                  )}
                  <div className="absolute inset-0 bg-black/65" />
                  <div className="relative z-10 max-w-sm px-6 text-center">
                    <p className="text-base font-black text-white">This video is restricted on embedded players.</p>
                    <p className="mt-2 text-sm text-white/60">You can still watch it directly on YouTube.</p>
                    <a href={selectedVideo.video_url} target="_blank" rel="noreferrer" className="btn-primary mt-5">
                      <ExternalLink className="h-4 w-4" /> Watch on YouTube
                    </a>
                  </div>
                </div>
              )}
              {!playerUnavailable && getYouTubeEmbedUrl(selectedVideo.video_url) && (
                <a
                  href={selectedVideo.video_url}
                  target="_blank"
                  rel="noreferrer"
                  className="absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-bold text-white/85 backdrop-blur-md transition-colors hover:bg-black/85 hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> YouTube
                  </a>
              )}
            </div>

            <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-white/45">
              <span>
                Uploaded by <strong className="font-bold text-gray-700 dark:text-white/70">{`${selectedVideo.profiles?.first_name || ''} ${selectedVideo.profiles?.last_name || ''}`.trim() || 'Team member'}</strong>
              </span>
              <span className="font-mono">{format(parseISO(selectedVideo.created_at), 'MMM d, yyyy')}</span>
            </div>

            {showSets && <section aria-label="Songs from Sets" className="space-y-3">
              {playerMatch?.kind === 'ambiguous' && <div className="rounded-2xl border border-gray-200 p-4 dark:border-white/10">
                <p className="text-sm font-bold text-gray-900 dark:text-white">Choose the matching set</p>
                <p className="mt-1 text-xs text-gray-500 dark:text-white/45">More than one approved set is available for this date.</p>
                <div className="mt-3 flex flex-wrap gap-2">{playerMatch.setlists.map(setlist => <button key={setlist.id} type="button" aria-pressed={playerSetlistId === setlist.id} onClick={() => setPlayerSetlistId(setlist.id)} className={`min-h-11 max-w-full rounded-xl border px-3 py-2 text-left text-xs font-semibold ${playerSetlistId === setlist.id ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'border-gray-200 text-gray-600 hover:border-emerald-300 dark:border-white/10 dark:text-white/60'}`}>
                  {setlist.events?.event_type || 'Approved set'}{setlist.events?.title ? ` · ${setlist.events.title}` : ''}
                </button>)}</div>
              </div>}
              {playerSetlist ? <VideoSetlistSongs setlist={playerSetlist} saved={setlistStatus === 'saved'} /> : playerMatch?.kind !== 'ambiguous' && <div className="rounded-2xl border border-gray-200 p-4 text-xs text-gray-500 dark:border-white/10 dark:text-white/45">
                {setlistStatus === 'loading' ? 'Loading matching set…' : setlistStatus === 'unavailable' ? 'The approved sets could not be loaded. You can still watch the video.' : playerMatch?.kind === 'unmatched' && !playerMatch.date ? 'No matching set found. Dated video titles can be matched to approved sets.' : 'No matching approved set for this date yet.'}
                {setlistStatus === 'unavailable' && !offlineMode && <button type="button" onClick={() => void fetchVideoSetlists()} className="ml-2 font-bold text-emerald-700 dark:text-emerald-300">Retry sets</button>}
              </div>}
            </section>}

            <div className="border-b border-gray-200 pb-4 dark:border-white/10">
              <div className="flex items-center justify-between gap-3">
                <p className="font-black text-gray-900 dark:text-white">Discussion</p>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-500 dark:bg-white/[0.06] dark:text-white/45">
                  <MessageCircle className="h-3.5 w-3.5" /> {comments.length}
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-400 dark:text-white/35">Share observations, questions, or helpful notes with the team.</p>
            </div>

            <div className="video-discussion-comments min-h-24 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1 sm:max-h-64 sm:flex-none">
              {commentsLoading ? (
                <div className="flex items-center justify-center py-8 text-gray-400"><Loader2 className="h-5 w-5 animate-spin" /></div>
              ) : comments.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400 dark:text-white/35">No comments yet. Start the conversation.</p>
              ) : comments.map(comment => {
                const name = `${comment.profiles?.first_name || ''} ${comment.profiles?.last_name || ''}`.trim() || 'Team member';
                return (
                  <div key={comment.id} data-app-nonselect="true" className="flex gap-2.5 rounded-xl bg-gray-50 p-2.5 dark:bg-white/[0.035]">
                    {comment.profiles?.avatar_url ? (
                      <img src={comment.profiles.avatar_url} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-black text-emerald-500">{name.slice(0, 1).toUpperCase()}</div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <p className="truncate text-[13px] font-black text-gray-800 dark:text-white/85">{name}</p>
                          <p className="whitespace-nowrap text-[10px] text-gray-400 dark:text-white/30">{format(parseISO(comment.created_at), 'MMM d, yyyy · h:mm a')}</p>
                        </div>
                        {comment.user_id === user?.id && (
                          <button type="button" onClick={() => void handleDeleteComment(comment.id)} className="shrink-0 text-[10px] font-bold text-red-500/70 hover:text-red-500">Delete</button>
                        )}
                      </div>
                      <TimestampedComment content={comment.content} onSeek={seekVideo} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="video-comment-composer sticky -bottom-5 z-10 -mx-5 border-t border-gray-200 bg-white px-5 pb-1 pt-3 shadow-[0_-16px_30px_-24px_rgba(0,0,0,0.35)] dark:border-white/10 dark:bg-[#1c1b1e]">
              <form onSubmit={handleAddComment} className="flex items-end gap-2">
                <textarea
                  value={commentContent}
                  onChange={e => setCommentContent(e.target.value)}
                  maxLength={2000}
                  rows={2}
                  className="video-comment-input input-field min-h-[3.25rem] flex-1 resize-none"
                  placeholder="Add a comment…"
                  aria-label="Add a comment"
                />
                <button type="submit" disabled={commentSubmitting || !commentContent.trim()} className="btn-primary h-[3.25rem] px-4">
                  {commentSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  <span className="hidden sm:inline">Post</span>
                </button>
              </form>
              <p className="video-comment-tip mt-2 text-[11px] text-gray-400 dark:text-white/30">Tip: add a timestamp such as <span className="font-mono font-bold text-emerald-500">1:23</span> or <span className="font-mono font-bold text-emerald-500">1:02:15</span>. It becomes a link to that moment.</p>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit modal */}
      <Modal open={showEdit} onClose={() => setShowEdit(false)} title="Edit Video">
        <form onSubmit={handleUpdate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Title</label>
            <input type="text" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="input-field" required />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Video URL</label>
            <input type="url" value={form.video_url} onChange={e => setForm({ ...form, video_url: e.target.value })} className="input-field" placeholder="YouTube or other video URL" required />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Thumbnail URL <span className="text-gray-400 font-normal">(optional)</span></label>
            <input type="url" value={form.thumbnail_url} onChange={e => setForm({ ...form, thumbnail_url: e.target.value })} className="input-field" placeholder="Auto-detected for YouTube" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Category</label>
            <Select value={form.category} onChange={v => setForm({ ...form, category: v })} options={categories.map(c => ({ value: c, label: c }))} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Description</label>
            <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="input-field h-20 resize-none" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setShowEdit(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={updating} className="btn-primary">{updating ? 'Updating...' : 'Update Video'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={showNotify} onClose={() => setShowNotify(false)} title="Notify Team" size="sm">
        <div className="space-y-4">
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            Send one in-app and push notification to your team that <span className="font-bold text-gray-900 dark:text-white">{selectedVideo?.title}</span> is now available. The notification will open this video directly.
          </p>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowNotify(false)} className="btn-secondary">Cancel</button>
            <button type="button" onClick={handleNotifyTeam} disabled={notifying} className="btn-primary">
              {notifying ? 'Sending...' : 'Notify Team'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete modal */}
      <Modal open={showDelete} onClose={() => setShowDelete(false)} title="Delete Video" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Are you sure you want to delete "{selectedVideo?.title}"? This action cannot be undone.
          </p>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowDelete(false)} className="btn-secondary">Cancel</button>
            <button onClick={handleDelete} disabled={deleting} className="btn-danger">{deleting ? 'Deleting...' : 'Delete Video'}</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
