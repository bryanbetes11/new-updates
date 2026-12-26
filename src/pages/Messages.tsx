import { GlassMotionPanel } from '../components/GlassMotionPanel';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion, type PanInfo } from 'framer-motion';
import {
  Archive, ArrowLeft, ChevronLeft, Send, ImageIcon, X, Pin, CornerUpLeft, Camera,
  MessageCircle, Plus, Search, Trash2, MoreHorizontal, ChevronRight, Check,
  CalendarDays, Music2, Copy, Paperclip, FileText, Download, ExternalLink, UserPlus,
  Calendar, Clock, LogOut, PlayCircle, RefreshCw, Share2, Flag, UserX,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { draftRecoveryKey, readRecovery, writeRecovery } from '../lib/draftRecovery';
import { formatTime12Hour } from '../lib/timeFormat';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useConversations, type Conversation } from '../hooks/useConversations';
import { createChatOpener, INITIAL_CHAT_SIZE, useMessages, type Message } from '../hooks/useMessages';
import { ConversationSwipe, type ConversationSwipeProps } from '../components/ConversationSwipe';
import { isIosDevice } from '../lib/device';
import { usesSessionLists } from '../lib/nativePlatform';
import { usePhoneLayout } from '../hooks/usePhoneLayout';
import { supabase } from '../lib/supabase';
import { chatMediaReferences, chatMediaUrl, useChatMediaUrls } from '../lib/chatMedia';
import { Avatar } from '../components/Avatar';
import { EventArtwork } from '../components/EventArtwork';
import { Modal } from '../components/Modal';
import { ContentReportDialog, type ReportTarget } from '../components/ContentReportDialog';
import { MentionTextarea } from '../components/MentionTextarea';
import { ReactionFlightAnimation, type ReactionFlightPath } from '../components/ReactionFlightAnimation';
import { playInteractionSound, primeInteractionSounds } from '../lib/interactionSounds';
import { isFileSaveCanceled, openRemoteFile, saveRemoteFile, shareRemoteFile, usesNativeAndroidFiles } from '../lib/nativeFiles';
import { nativeBackHandlers } from '../lib/nativeBack';
import {
  createChatEventReference,
  getChatCommandQuery,
  getInlineSongShortcut,
  getInlineSongSegments,
  getSongYoutubeTarget,
  parseChatEventReference,
  type ChatEventReference,
} from '../lib/chatEventReferences';

// ─── Helpers ────────────────────────────────────────────────────────────────

type AttachmentAction = 'open' | 'save' | 'share';
type AttachmentToast = ReturnType<typeof useToast>['toast'];
const inFlightAttachmentUrls = new Set<string>();

async function runAttachmentAction(action: AttachmentAction, file: { url: string; name: string }, toast: AttachmentToast) {
  if (inFlightAttachmentUrls.has(file.url)) return;
  inFlightAttachmentUrls.add(file.url);
  toast('info', action === 'save' ? 'Preparing file to save…' : action === 'share' ? 'Preparing file to share…' : 'Opening file…');
  try {
    if (action === 'open') await openRemoteFile(file);
    if (action === 'save') {
      await saveRemoteFile(file);
      toast('success', 'File saved');
    }
    if (action === 'share') await shareRemoteFile(file);
  } catch (error) {
    if (isFileSaveCanceled(error)) return;
    toast('error', error instanceof Error ? error.message : `Unable to ${action} file`);
  } finally {
    inFlightAttachmentUrls.delete(file.url);
  }
}

function attachmentName(url: string) {
  try { return decodeURIComponent(new URL(url).pathname.split('/').pop() || 'image'); }
  catch { return 'image'; }
}

function formatConvTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'now';
  if (diffMins < 60) return `${diffMins}m`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return date.toLocaleDateString([], { weekday: 'short' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatMsgTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateDivider(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = Math.round((today.getTime() - msgDay.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return date.toLocaleDateString([], { weekday: 'long' });
  return date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

type MsgContent =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string }
  | { type: 'file'; url: string; name: string; size: number }
  | ChatEventReference
  | { type: 'delete_request'; requestedBy: string; requesterName: string; requestedAt: string };
function parseContent(content: string): MsgContent {
  const normalizeParsedContent = (value: unknown): MsgContent | null => {
    if (!value || typeof value !== 'object') return null;
    const p = value as Record<string, unknown>;
    if (p.type === 'image' && typeof p.url === 'string') return { type: 'image', url: chatMediaUrl(p.url) };
    if (p.type === 'file' && typeof p.url === 'string') return { type: 'file', url: chatMediaUrl(p.url), name: typeof p.name === 'string' ? p.name : 'File', size: typeof p.size === 'number' ? p.size : 0 };
    const eventReference = parseChatEventReference(value);
    if (eventReference) return eventReference;
    if (p.type === 'delete_request') {
      const requestedBy = typeof p.requestedBy === 'string'
        ? p.requestedBy
        : typeof p.requested_by === 'string'
          ? p.requested_by
          : '';
      if (!requestedBy) return null;
      return {
        type: 'delete_request',
        requestedBy,
        requesterName: typeof p.requesterName === 'string'
          ? p.requesterName
          : typeof p.requester_name === 'string'
            ? p.requester_name
            : 'Someone',
        requestedAt: typeof p.requestedAt === 'string'
          ? p.requestedAt
          : typeof p.requested_at === 'string'
            ? p.requested_at
            : '',
      };
    }
    return null;
  };

  try {
    const parsed = JSON.parse(content);
    const normalized = normalizeParsedContent(parsed);
    if (normalized) return normalized;
    if (typeof parsed === 'string') {
      const nested = normalizeParsedContent(JSON.parse(parsed));
      if (nested) return nested;
    }
  } catch {
    // Treat non-JSON content as a plain text message.
  }
  if (content.includes('"type"') && content.includes('delete_request')) {
    return { type: 'delete_request', requestedBy: '', requesterName: 'Someone', requestedAt: '' };
  }
  return { type: 'text', text: content };
}

interface MessageActionAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  boundaryLeft?: number;
  boundaryTop?: number;
  boundaryRight?: number;
  boundaryBottom?: number;
}

type MessageReactionFlight = ReactionFlightPath & {
  messageId: string;
  token: number;
};

interface MessageActionOverlayProps {
  open: boolean;
  anchorRect: MessageActionAnchorRect | null;
  canCopy: boolean;
  isMine: boolean;
  isPinned: boolean;
  onClose: () => void;
  onReply: () => void;
  onCopy: () => void;
  onReact: () => void;
  onTogglePin: () => void;
  onDelete: () => void;
  onReport: () => void;
}

interface MessageActionPlacement {
  left: number;
  top: number;
  width: number;
  opensAbove: boolean;
  opensFromRight: boolean;
}

interface MessageActionViewport {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MESSAGE_ACTION_MARGIN = 12;
const MESSAGE_ACTION_GAP = 6;
const MESSAGE_POPOVER_CHROME_CLASS = 'border border-slate-200 bg-white text-slate-900 shadow-[0_10px_28px_-12px_rgba(15,23,42,0.28)] dark:border-white/[0.1] dark:bg-[#202124] dark:text-white dark:shadow-[0_12px_32px_-14px_rgba(0,0,0,0.72)]';
const MESSAGE_GROUP_WINDOW_MS = 5 * 60 * 1000;

function messagesBelongToSameGroup(previous: Message | undefined, current: Message | undefined) {
  if (!previous || !current || previous.sender_id !== current.sender_id) return false;

  const previousDate = new Date(previous.created_at);
  const currentDate = new Date(current.created_at);
  return previousDate.toDateString() === currentDate.toDateString()
    && currentDate.getTime() - previousDate.getTime() <= MESSAGE_GROUP_WINDOW_MS;
}

function getMessageBubbleShapeClass({
  isMine,
  joinsPrevious,
  joinsNext,
}: {
  isMine: boolean;
  joinsPrevious: boolean;
  joinsNext: boolean;
}) {
  const joinedTopCorner = joinsPrevious
    ? isMine ? 'rounded-tr-[5px]' : 'rounded-tl-[5px]'
    : '';
  const joinedBottomCorner = joinsNext
    ? isMine ? 'rounded-br-[5px]' : 'rounded-bl-[5px]'
    : '';

  return `${joinedTopCorner} ${joinedBottomCorner}`;
}

function clampToViewport(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

function readMessageActionViewport(): MessageActionViewport {
  const visualViewport = window.visualViewport;
  return visualViewport
    ? {
        left: visualViewport.offsetLeft,
        top: visualViewport.offsetTop,
        width: visualViewport.width,
        height: visualViewport.height,
      }
    : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

function MessageActionOverlay({
  open,
  anchorRect,
  canCopy,
  isMine,
  isPinned,
  onClose,
  onReply,
  onCopy,
  onReact,
  onTogglePin,
  onDelete,
  onReport,
}: MessageActionOverlayProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const prefersReducedMotion = useReducedMotion();
  const [viewport, setViewport] = useState(readMessageActionViewport);
  const [placement, setPlacement] = useState<MessageActionPlacement | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') || []);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const handleResize = () => setViewport(readMessageActionViewport());
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('scroll', handleResize);
    dialogRef.current?.focus({ preventScroll: true });

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('scroll', handleResize);
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!anchorRect) {
      setPlacement(null);
      return;
    }
    if (!open) return;
    const dialogHeight = dialogRef.current?.getBoundingClientRect().height || 220;
    const viewportRight = viewport.left + viewport.width;
    const viewportBottom = viewport.top + viewport.height;
    const boundaryLeft = Math.max(viewport.left, anchorRect.boundaryLeft ?? viewport.left) + MESSAGE_ACTION_MARGIN;
    const boundaryTop = Math.max(viewport.top, anchorRect.boundaryTop ?? viewport.top) + MESSAGE_ACTION_MARGIN;
    const boundaryRight = Math.min(viewportRight, anchorRect.boundaryRight ?? viewportRight) - MESSAGE_ACTION_MARGIN;
    const boundaryBottom = Math.min(viewportBottom, anchorRect.boundaryBottom ?? viewportBottom) - MESSAGE_ACTION_MARGIN;
    const width = Math.min(200, boundaryRight - boundaryLeft);
    const roomBelow = boundaryBottom - anchorRect.bottom;
    const roomAbove = anchorRect.top - boundaryTop;
    const opensAbove = roomBelow < dialogHeight + MESSAGE_ACTION_GAP && roomAbove > roomBelow;
    const opensFromRight = (anchorRect.left + (anchorRect.width / 2)) > ((boundaryLeft + boundaryRight) / 2);
    const preferredLeft = opensFromRight ? anchorRect.right - width : anchorRect.left;
    const left = clampToViewport(preferredLeft, boundaryLeft, boundaryRight - width);
    const preferredTop = opensAbove
      ? anchorRect.top - dialogHeight - MESSAGE_ACTION_GAP
      : anchorRect.bottom + MESSAGE_ACTION_GAP;
    const top = clampToViewport(preferredTop, boundaryTop, boundaryBottom - dialogHeight);
    setPlacement({ left, top, width, opensAbove, opensFromRight });
  }, [anchorRect, canCopy, isMine, open, viewport]);

  if (!anchorRect) return null;

  const actionClass = 'flex h-10 w-full items-center gap-2.5 rounded-lg bg-transparent px-3 text-left text-sm font-medium text-slate-700 transition-[background-color,color,transform] duration-150 hover:bg-slate-100 active:scale-[0.985] focus-visible:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 dark:text-white/75 dark:hover:bg-white/[0.07] dark:focus-visible:bg-white/[0.07]';
  const replyActionClass = `${actionClass} hover:!bg-emerald-50 hover:!text-emerald-700 focus-visible:!bg-emerald-50 focus-visible:!text-emerald-700 dark:hover:!bg-emerald-400/10 dark:hover:!text-emerald-200 dark:focus-visible:!bg-emerald-400/10 dark:focus-visible:!text-emerald-200`;
  const destructiveActionClass = `${actionClass} !text-red-600 hover:!bg-red-50 hover:!text-red-700 focus-visible:!bg-red-50 focus-visible:!text-red-700 dark:!text-red-300 dark:hover:!bg-red-500/10 dark:hover:!text-red-200 dark:focus-visible:!bg-red-500/10 dark:focus-visible:!text-red-200`;

  return createPortal(
    <AnimatePresence>
    {open && <motion.div
      key="message-action-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: prefersReducedMotion ? 0.06 : 0.1, ease: 'easeOut' }}
      className="pointer-events-none fixed inset-0 z-[2147483647]"
      role="presentation"
      data-app-nonselect="true"
    >
      <div aria-hidden="true" onClick={onClose} className="pointer-events-auto fixed inset-0 bg-transparent" />

      <div
        ref={dialogRef}
        tabIndex={-1}
        className="pointer-events-auto fixed"
        style={placement ? {
          left: placement.left,
          top: placement.top,
          width: placement.width,
        } : { left: MESSAGE_ACTION_MARGIN, top: anchorRect.bottom + MESSAGE_ACTION_GAP, width: Math.min(212, viewport.width - 24), visibility: 'hidden' }}
        onClick={event => event.stopPropagation()}
      >
        <motion.div
          role="menu"
          aria-label="Message options"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: placement?.opensAbove ? 2 : -2 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: placement?.opensAbove ? 1 : -1 }}
          transition={{ duration: prefersReducedMotion ? 0.06 : 0.14, ease: [0.22, 1, 0.36, 1] }}
          className={`overflow-hidden rounded-xl ${MESSAGE_POPOVER_CHROME_CLASS}`}
          style={{ transformOrigin: `${placement?.opensAbove ? 'bottom' : 'top'} ${placement?.opensFromRight ? 'right' : 'left'}` }}
        >
          <div className="flex flex-col py-1.5 px-1.5">
            <button type="button" onClick={onReply} className={replyActionClass}><CornerUpLeft className="h-[18px] w-[18px]" /> Reply</button>
            <button type="button" onClick={onReact} className={actionClass}><span className="flex h-[18px] w-[18px] items-center justify-center text-[16px] leading-none">😊</span> React</button>
            {canCopy && <button type="button" onClick={onCopy} className={actionClass}><Copy className="h-[18px] w-[18px]" /> Copy</button>}
            <button type="button" onClick={onTogglePin} className={actionClass}><Pin className="h-[18px] w-[18px]" /> {isPinned ? 'Unpin' : 'Pin'}</button>
            {!isMine && <button type="button" onClick={onReport} className={destructiveActionClass}><Flag className="h-[18px] w-[18px]" /> Report Message</button>}
            {isMine && <button type="button" onClick={onDelete} className={destructiveActionClass}><Trash2 className="h-[18px] w-[18px]" /> Delete Message</button>}
          </div>
        </motion.div>
      </div>
    </motion.div>}
    </AnimatePresence>,
    document.body,
  );
}

function getOtherMember(conv: Conversation, myId: string) {
  return conv.members.find(m => m.user_id !== myId);
}

function getFullName(profile: { first_name: string | null; last_name: string | null } | null | undefined, fallback = 'Unknown'): string {
  const fullName = `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim();
  return fullName || profile?.first_name || fallback;
}

function getConvName(conv: Conversation, myId: string): string {
  if (conv.name) return conv.name;
  if (conv.type === 'personal') {
    const other = getOtherMember(conv, myId);
    return getFullName(other?.profile);
  }
  return 'Group Chat';
}

function getSenderName(sender: { first_name: string | null; last_name: string | null; nickname: string | null }): string {
  return getFullName(sender);
}

function formatMentionToken(token: string): string {
  return token.replace(/_/g, ' ');
}

function humanizeMentions(text: string): string {
  return text
    .replace(/@everyone\b/gi, '@everyone')
    .replace(/@([^\s@]+_[^\s@]+)/g, (_match, handle: string) => `@${formatMentionToken(handle)}`);
}

function renderMessageText(text: string, isMe: boolean) {
  const parts = text.split(/(@everyone\b|@[^\s@]+_[^\s@]+)/gi);
  return parts.map((part, index) => {
    if (!part.match(/^(@everyone\b|@[^\s@]+_[^\s@]+)$/i)) {
      return <span key={`${part}-${index}`}>{part}</span>;
    }

    return (
      <span
        key={`${part}-${index}`}
        className={`rounded-md px-1 py-0.5 font-semibold ${
          isMe
            ? 'bg-white/15 text-white'
            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
        }`}
      >
        {part.toLowerCase() === '@everyone' ? '@everyone' : formatMentionToken(part)}
      </span>
    );
  });
}

function getConversationListName(conv: Conversation, myId: string): string {
  const name = getConvName(conv, myId);
  if (conv.type !== 'event') return name;

  const adminTestPrefix = name.startsWith('[Admin Test] ') ? '[Admin Test] ' : '';
  const baseName = adminTestPrefix ? name.slice(adminTestPrefix.length) : name;
  const parts = baseName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name;

  const hasHonorific = /^(sis|bro|ptr|pastor)\.?$/i.test(parts[0]);
  const shortenedName = hasHonorific ? `${parts[0]} ${parts[1]}` : parts[0];
  return `${adminTestPrefix}${shortenedName}`;
}

function InlineSongReference({ reference, eventSongs, isMe }: {
  reference: ChatEventReference;
  eventSongs: EventDiscussionDetails['songs'];
  isMe: boolean;
}) {
  const song = reference.song;
  if (!song || !reference.messageText) return null;
  const candidates = [
    ...eventSongs.map(item => ({ id: item.id, title: item.title, artist: item.artist, key: item.performed_key || item.song_key, youtubeUrl: item.youtube_url })),
    ...(reference.songMentions || []),
    song,
  ];
  const segments = getInlineSongSegments(reference.messageText, candidates);

  return (
    <p
      className="text-[14px] whitespace-pre-wrap break-words"
      style={{ overflowWrap: 'anywhere', wordSpacing: '0.12em' }}
    >
      {segments.map((segment, index) => segment.type === 'text' ? (
        <span key={`text-${index}`}>{segment.text}</span>
      ) : (
        <a
          key={`${segment.song.id}-${index}`}
          href={getSongYoutubeTarget(segment.song)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={event => event.stopPropagation()}
          style={{ wordSpacing: 'normal' }}
          className={`mx-0.5 inline-flex min-h-7 max-w-full items-center gap-1 rounded-lg border px-2 py-0.5 align-middle font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 ${
            isMe
              ? 'border-white/20 bg-black/[0.14] text-white/95 hover:bg-black/[0.2] focus-visible:ring-white/70'
              : 'border-violet-300/70 bg-violet-100 text-violet-800 hover:bg-violet-200 focus-visible:ring-violet-400 dark:border-violet-400/25 dark:bg-violet-500/15 dark:text-violet-200 dark:hover:bg-violet-500/25'
          }`}
          aria-label={`Open ${segment.song.title} on YouTube`}
        >
          <Music2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{segment.song.title}</span>
          {segment.song.key && <span className="rounded bg-black/5 px-1 text-[10px] opacity-70 dark:bg-white/10">{segment.song.key}</span>}
        </a>
      ))}
    </p>
  );
}

function ChatEventReferenceCard({ reference, eventSongs, isMe, onOpenSetlist }: {
  reference: ChatEventReference;
  eventSongs: EventDiscussionDetails['songs'];
  isMe: boolean;
  onOpenSetlist: (songId?: string) => void;
}) {
  const navigate = useNavigate();
  const isSetlist = reference.reference === 'setlist';
  const isSong = reference.reference === 'song';
  const isObservation = reference.reference === 'observation';
  const setlistSongs = isSetlist
    ? (reference.setlistSongs?.length
      ? reference.setlistSongs
      : eventSongs.map(item => ({
        id: item.id,
        title: item.title,
        artist: item.artist,
        key: item.performed_key || item.song_key,
        youtubeUrl: item.youtube_url,
      })))
    : [];
  const destination = isObservation
    ? `/events/${reference.eventId}?addObservation=1`
    : `/events/${reference.eventId}`;
  const label = isSong
    ? 'Setlist song'
    : isObservation
      ? 'Post-event observation'
      : 'Event reference';
  const action = isObservation ? 'Add observation' : isSong ? 'Open setlist' : 'View event';

  if (isSong && reference.messageText) {
    return <InlineSongReference reference={reference} eventSongs={eventSongs} isMe={isMe} />;
  }

  if (isSetlist) {
    return (
      <div className="w-[min(18rem,72vw)] overflow-hidden rounded-2xl border border-gray-200/80 bg-white text-left text-gray-900 shadow-sm dark:border-white/[0.08] dark:bg-[#1b1b1e] dark:text-white">
        <div className="flex items-start gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
            <Music2 className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[9px] font-black uppercase tracking-[0.16em] text-gray-400 dark:text-white/35">Event setlist</span>
            <span className="mt-1 block truncate text-[14px] font-bold leading-tight">{reference.eventTitle}</span>
            <span className="mt-1 block text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
              {setlistSongs.length || reference.songCount || 0} {(setlistSongs.length || reference.songCount || 0) === 1 ? 'song' : 'songs'}
            </span>
          </span>
        </div>
        {setlistSongs.length > 0 && (
          <div className="border-t border-gray-100 px-2.5 py-1.5 dark:border-white/[0.06]">
            {setlistSongs.map((song, index) => (
              <div key={`${song.id}-${index}`} className="flex min-w-0 items-center gap-2 rounded-xl px-1 py-1.5 transition-colors hover:bg-gray-50 dark:hover:bg-white/[0.035]">
                <span className="w-4 shrink-0 text-right text-[10px] font-bold tabular-nums text-gray-300 dark:text-white/25">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold leading-tight text-gray-800 dark:text-white/90">{song.title}</span>
                  {song.artist && (
                    <span className="mt-0.5 block truncate text-[10px] leading-tight text-gray-400 dark:text-white/35">{song.artist}</span>
                  )}
                </span>
                {song.key && (
                  <span className="shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-500 dark:bg-white/[0.06] dark:text-white/45">
                    {song.key}
                  </span>
                )}
                <a
                  href={getSongYoutubeTarget(song)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={event => event.stopPropagation()}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-red-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70 dark:text-red-400 dark:hover:bg-red-500/10 dark:hover:text-red-300"
                  aria-label={`Open ${song.title} on YouTube`}
                  title={`Open ${song.title} on YouTube`}
                >
                  <PlayCircle className="h-4 w-4" />
                </a>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={event => {
        event.stopPropagation();
        if (isSong) onOpenSetlist(reference.song?.id);
        else navigate(destination);
      }}
      className="block w-[min(18rem,72vw)] overflow-hidden rounded-2xl border border-gray-200/80 bg-white text-left text-gray-900 shadow-sm transition-transform hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 dark:border-white/[0.08] dark:bg-[#1b1b1e] dark:text-white"
    >
      <span className="flex items-start gap-3 p-3.5">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          isSong
            ? 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300'
            : isObservation
              ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300'
              : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300'
        }`}>
          {isSong ? <Music2 className="h-5 w-5" /> : isObservation ? <MessageCircle className="h-5 w-5" /> : <CalendarDays className="h-5 w-5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[9px] font-black uppercase tracking-[0.16em] text-gray-400 dark:text-white/35">{label}</span>
          <span className="mt-1 block truncate text-[14px] font-bold leading-tight">
            {isSong ? reference.song?.title : reference.eventTitle}
          </span>
          {isSong && reference.song && (
            <span className="mt-1 block truncate text-[11px] text-gray-500 dark:text-white/45">
              {[reference.song.artist, reference.song.key ? `Key ${reference.song.key}` : null].filter(Boolean).join(' · ')}
            </span>
          )}
          {!isSong && (
            <span className="mt-1 block text-[11px] text-gray-500 dark:text-white/45">
              {format(parseISO(reference.eventDate), 'EEE, MMM d, yyyy')}{reference.eventType ? ` · ${reference.eventType}` : ''}
            </span>
          )}
        </span>
      </span>
      <span className="flex items-center justify-between border-t border-gray-100 px-3.5 py-2 text-[11px] font-bold text-emerald-600 dark:border-white/[0.06] dark:text-emerald-300">
        {action}
        <ChevronRight className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}

function getConversationAvatarSrc(conv: Conversation, myId: string): string | undefined {
  if (conv.type === 'personal') {
    return getOtherMember(conv, myId)?.profile?.avatar_url ?? undefined;
  }
  return conv.photo_url ? chatMediaUrl(conv.photo_url) || undefined : undefined;
}

function getConversationAvatarName(conv: Conversation, myId: string): { firstName: string; lastName?: string } {
  if (conv.type === 'personal') {
    const other = getOtherMember(conv, myId);
    return {
      firstName: other?.profile?.first_name || getConvName(conv, myId).charAt(0) || '?',
      lastName: other?.profile?.last_name ?? undefined,
    };
  }

  const name = getConvName(conv, myId).trim() || 'Group Chat';
  const [firstWord = 'G', ...rest] = name.split(/\s+/);
  return {
    firstName: firstWord,
    lastName: rest.length > 0 ? rest[rest.length - 1] : undefined,
  };
}

function previewContent(content: string): string {
  const parsed = parseContent(content);
  if (parsed.type === 'image') return '📷 Photo';
  if (parsed.type === 'file') return `📎 ${parsed.name}`;
  if (parsed.type === 'event_reference') {
    if (parsed.reference === 'song' && parsed.messageText) return parsed.messageText.length > 60 ? `${parsed.messageText.slice(0, 60)}…` : parsed.messageText;
    if (parsed.reference === 'song') return `🎵 ${parsed.song?.title || 'Song'}`;
    if (parsed.reference === 'setlist') return `🎶 Setlist · ${parsed.eventTitle}`;
    if (parsed.reference === 'observation') return `📝 Post-event observation · ${parsed.eventTitle}`;
    return `📅 ${parsed.eventTitle}`;
  }
  if (parsed.type === 'delete_request') return 'Delete chat request';
  const text = humanizeMentions(parsed.text);
  return text.length > 60 ? text.slice(0, 60) + '…' : text;
}

function replyPreviewContent(content: string): string {
  const parsed = parseContent(content);
  if (parsed.type === 'image') return 'Photo';
  if (parsed.type === 'file') return parsed.name;
  if (parsed.type === 'event_reference') {
    if (parsed.reference === 'song' && parsed.messageText) return parsed.messageText;
    if (parsed.reference === 'song') return parsed.song?.title || 'Song reference';
    if (parsed.reference === 'setlist') return `Setlist · ${parsed.eventTitle}`;
    if (parsed.reference === 'observation') return `Post-event observation · ${parsed.eventTitle}`;
    return parsed.eventTitle;
  }
  if (parsed.type === 'delete_request') return 'Delete chat request';
  return humanizeMentions(parsed.text);
}

function ReplyQuotedPreview({
  content,
  senderName,
  isMine,
  canJump,
  onJump,
}: {
  content: string;
  senderName: string;
  isMine: boolean;
  canJump: boolean;
  onJump: () => void;
}) {
  const parsed = parseContent(content);
  const isVideoFile = parsed.type === 'file' && /\.(mp4|mov|m4v|webm)$/i.test(parsed.name);
  const media = parsed.type === 'image'
    ? <img src={parsed.url} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
    : parsed.type === 'file'
      ? (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isMine ? 'bg-white/15' : 'bg-white/80 dark:bg-white/10'}`}>
            {isVideoFile ? <PlayCircle className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
          </span>
        )
      : parsed.type === 'event_reference'
        ? (
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isMine ? 'bg-white/15' : 'bg-white/80 dark:bg-white/10'}`}>
              {parsed.reference === 'song' || parsed.reference === 'setlist'
                ? <Music2 className="h-4 w-4" />
                : <CalendarDays className="h-4 w-4" />}
            </span>
          )
        : null;
  const preview = parsed.type === 'image'
    ? 'Photo'
    : isVideoFile
      ? 'Video'
      : replyPreviewContent(content);

  return (
    <button
      type="button"
      disabled={!canJump}
      aria-label={canJump ? `Go to original message from ${senderName}` : `Original message from ${senderName} is unavailable`}
      onClick={event => {
        event.stopPropagation();
        if (canJump) onJump();
      }}
      className={`group/quote block w-0 min-w-full max-w-full overflow-hidden rounded-xl border-l-[3px] px-2.5 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-200 disabled:cursor-default ${
        isMine
          ? 'border-l-emerald-100/90 bg-emerald-950/15 hover:bg-emerald-950/20'
          : 'border-l-slate-400 bg-slate-200/75 hover:bg-slate-200 dark:border-l-slate-400 dark:bg-white/[0.08] dark:hover:bg-white/[0.11]'
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">
        {media}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[11px] font-bold leading-tight ${isMine ? 'text-white' : 'text-slate-800 dark:text-white/85'}`}>
            {senderName}
          </span>
          <span className={`mt-0.5 block truncate text-[12px] leading-snug ${isMine ? 'text-white/75' : 'text-slate-600 dark:text-white/55'}`}>
            {preview}
          </span>
        </span>
      </span>
    </button>
  );
}

function formatTypingUsers(users: Array<{ name: string }>): string {
  if (users.length === 0) return '';
  if (users.length === 1) return `${users[0].name} is typing`;
  if (users.length === 2) return `${users[0].name} and ${users[1].name} are typing`;
  return `${users[0].name} and ${users.length - 1} others are typing`;
}

const QUICK_REACTIONS = [
  { emoji: '👍', label: 'Like' },
  { emoji: '❤️', label: 'Love' },
  { emoji: '😂', label: 'Haha' },
  { emoji: '😊', label: 'Yay' },
  { emoji: '😮', label: 'Wow' },
  { emoji: '😢', label: 'Sad' },
  { emoji: '😠', label: 'Angry' },
] as const;
const mobilePanelTransition = { type: 'spring' as const, stiffness: 380, damping: 36, mass: 0.88 };
const mobilePanelShadow = '0 24px 70px -34px rgba(15, 23, 42, 0.65)';
const REPLY_DRAG_THRESHOLD = 56;

// ─── Emoji Picker ────────────────────────────────────────────────────────────

function EmojiPicker({
  onPick,
  selectedEmojis,
}: {
  onPick: (emoji: string, sourceElement: HTMLElement) => void;
  selectedEmojis: string[];
}) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      data-app-nonselect="true"
      className={`grid w-full auto-cols-fr grid-flow-col grid-cols-7 items-center gap-0.5 overflow-x-auto overflow-y-visible rounded-2xl p-1 sm:gap-1 sm:p-1.5 ${MESSAGE_POPOVER_CHROME_CLASS}`}
    >
      {QUICK_REACTIONS.map(reaction => {
        const isSelected = selectedEmojis.includes(reaction.emoji);
        return (
        <motion.button
          key={reaction.emoji}
          type="button"
          onClick={event => onPick(reaction.emoji, event.currentTarget)}
          aria-label={`React with ${reaction.label}`}
          aria-pressed={isSelected}
          title={reaction.label}
          transition={{ duration: prefersReducedMotion ? 0.08 : 0.14, ease: 'easeOut' }}
          whileHover={prefersReducedMotion ? undefined : { y: -1.5, scale: 1.15 }}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
          className={`group/reaction flex h-11 min-w-10 items-center justify-center rounded-full bg-transparent text-[26px] leading-none transition-[background-color,box-shadow] duration-150 sm:h-10 sm:w-10 ${
            isSelected
              ? 'bg-emerald-50 ring-1 ring-inset ring-emerald-300/80 dark:bg-emerald-400/12 dark:ring-emerald-300/35'
              : 'hover:bg-emerald-50/70 focus-visible:bg-emerald-50/70 dark:hover:bg-emerald-400/10 dark:focus-visible:bg-emerald-400/10'
          } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70`}
          style={{ fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif' }}
        >
          {reaction.emoji}
        </motion.button>
      );})}
    </div>
  );
}

function EmojiReactionPopover({
  open,
  anchorRect,
  onClose,
  onPick,
  selectedEmojis,
}: {
  open: boolean;
  anchorRect: MessageActionAnchorRect | null;
  onClose: () => void;
  onPick: (emoji: string, sourceElement: HTMLElement) => void;
  selectedEmojis: string[];
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const [viewport, setViewport] = useState(readMessageActionViewport);
  const [style, setStyle] = useState<{ key: string; left: number; top: number; width: number; opacity: number; transformOrigin: string } | null>(null);
  const anchorKey = anchorRect
    ? [anchorRect.left, anchorRect.top, anchorRect.right, anchorRect.bottom, anchorRect.boundaryLeft, anchorRect.boundaryTop, anchorRect.boundaryRight, anchorRect.boundaryBottom, viewport.left, viewport.top, viewport.width, viewport.height].join(':')
    : '';
  const positionedStyle = style?.key === anchorKey ? style : null;

  useEffect(() => {
    if (!open) return;
    const handleResize = () => setViewport(readMessageActionViewport());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown);
    window.visualViewport?.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('scroll', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('scroll', handleResize);
    };
  }, [onClose, open]);

  useLayoutEffect(() => {
    if (!open || !anchorRect) {
      setStyle(null);
      return;
    }
    if (style?.key === anchorKey) return;
    const popover = popoverRef.current?.getBoundingClientRect();
    const viewportRight = viewport.left + viewport.width;
    const viewportBottom = viewport.top + viewport.height;
    const boundaryLeft = Math.max(viewport.left, anchorRect.boundaryLeft ?? viewport.left) + 8;
    const boundaryTop = Math.max(viewport.top, anchorRect.boundaryTop ?? viewport.top) + 8;
    const boundaryRight = Math.min(viewportRight, anchorRect.boundaryRight ?? viewportRight) - 8;
    const boundaryBottom = Math.min(viewportBottom, anchorRect.boundaryBottom ?? viewportBottom) - 8;
    const width = Math.min(312, boundaryRight - boundaryLeft);
    const height = popover?.height || 56;
    const roomAbove = anchorRect.top - boundaryTop;
    const roomBelow = boundaryBottom - anchorRect.bottom;
    const opensAbove = roomAbove >= height + 8 || roomBelow < height + 8;
    const preferredTop = opensAbove ? anchorRect.top - height - 8 : anchorRect.bottom + 8;
    const top = clampToViewport(preferredTop, boundaryTop, boundaryBottom - height);
    const centeredLeft = anchorRect.left + ((anchorRect.width - width) / 2);
    const left = clampToViewport(centeredLeft, boundaryLeft, boundaryRight - width);
    setStyle({ key: anchorKey, left, top, width, opacity: 1, transformOrigin: opensAbove ? 'bottom center' : 'top center' });
  }, [anchorKey, anchorRect, open, style?.key, viewport]);

  if (!open || !anchorRect) return null;

  if (!positionedStyle) {
    return createPortal(
      <div
        ref={popoverRef}
        aria-hidden="true"
        className="pointer-events-none fixed invisible"
        style={{ left: 8, top: anchorRect.bottom + 8, width: Math.min(312, viewport.width - 16) }}
      >
        <EmojiPicker onPick={onPick} selectedEmojis={selectedEmojis} />
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[2147483647]" role="presentation" data-app-nonselect="true">
      <div aria-hidden="true" onClick={onClose} className="pointer-events-auto fixed inset-0 bg-transparent" />
      <motion.div
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 2 }}
        animate={prefersReducedMotion
          ? { opacity: positionedStyle.opacity }
          : { opacity: positionedStyle.opacity, scale: 1, y: 0 }}
        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 1 }}
        transition={{ duration: prefersReducedMotion ? 0.08 : 0.14, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-auto fixed"
        style={positionedStyle}
        onClick={event => event.stopPropagation()}
      >
        <EmojiPicker onPick={onPick} selectedEmojis={selectedEmojis} />
      </motion.div>
    </div>,
    document.body,
  );
}

// ─── Conversation list item ──────────────────────────────────────────────────

const MESSAGE_DRAFT_CHANGED_EVENT = 'servesync-message-draft-changed';

function messageDraftKey(userId: string, conversationId: string) {
  return `servesync:message-draft:${userId}:${conversationId}`;
}

function readMessageDraft(userId: string, conversationId: string) {
  if (!userId || !conversationId || typeof window === 'undefined') return '';
  try { return window.localStorage.getItem(messageDraftKey(userId, conversationId)) ?? ''; } catch { return ''; }
}

function writeMessageDraft(userId: string, conversationId: string, value: string) {
  if (!userId || !conversationId || typeof window === 'undefined') return;
  const key = messageDraftKey(userId, conversationId);
  try {
    if (value.trim()) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch { /* Keep the active composer usable when storage is unavailable. */ }
  window.dispatchEvent(new CustomEvent(MESSAGE_DRAFT_CHANGED_EVENT, {
    detail: { conversationId },
  }));
}

type EventConversationArtworkData = {
  title: string | null;
  eventType: string | null;
  songs: Array<{
    title: string | null;
    artist: string | null;
    youtube_url: string | null;
  }>;
};

type EventConversationArtworkSongRow = {
  position: number | null;
  songs: EventConversationArtworkData['songs'][number] | null;
};

const eventConversationArtworkCache = new Map<string, EventConversationArtworkData>();

function EventConversationAvatar({ eventId, name, className = 'h-10 w-10 rounded-full' }: { eventId: string; name: string; className?: string }) {
  const [artwork, setArtwork] = useState<EventConversationArtworkData | null>(
    () => eventConversationArtworkCache.get(eventId) ?? null,
  );

  useEffect(() => {
    const cached = eventConversationArtworkCache.get(eventId);
    if (cached) {
      setArtwork(cached);
      return;
    }

    let cancelled = false;
    Promise.all([
      supabase
        .from('events')
        .select('title, event_type')
        .eq('id', eventId)
        .maybeSingle(),
      supabase
        .from('setlists')
        .select('setlist_songs(position, songs(title, artist, youtube_url))')
        .eq('event_id', eventId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]).then(([eventResult, setlistResult]) => {
      if (cancelled) return;
      const event = eventResult.data as { title?: string | null; event_type?: string | null } | null;
      const setlist = setlistResult.data as { setlist_songs?: EventConversationArtworkSongRow[] | null } | null;
      const nextArtwork: EventConversationArtworkData = {
        title: event?.title ?? name,
        eventType: event?.event_type ?? null,
        songs: [...(setlist?.setlist_songs ?? [])]
          .sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
          .map(item => item.songs)
          .filter((song): song is EventConversationArtworkData['songs'][number] => Boolean(song))
          .slice(0, 4),
      };
      eventConversationArtworkCache.set(eventId, nextArtwork);
      setArtwork(nextArtwork);
    });

    return () => { cancelled = true; };
  }, [eventId, name]);

  return (
    <EventArtwork
      eventType={artwork?.eventType}
      title={artwork?.title ?? name}
      songs={artwork?.songs ?? []}
      className={className}
    />
  );
}

function ConvItem({ conv, selected, myUserId, draft, onSelect, onPrepare, onOptions, swipe }: {
  conv: Conversation; selected: boolean; myUserId: string; draft: string; onPrepare?: () => void; onSelect: () => void; onOptions: () => void;
  swipe?: ConversationSwipeProps;
}) {
  const prepareTimer = useRef<ReturnType<typeof setTimeout>>();
  const cancelPrepare = () => clearTimeout(prepareTimer.current);
  useEffect(() => cancelPrepare, []);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggered = useRef(false);
  const clearPress = () => {
    cancelPrepare();
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  const startPress = () => {
    clearPress();
    longPressTriggered.current = false;
    pressTimer.current = setTimeout(() => {
      longPressTriggered.current = true;
      onOptions();
    }, 520);
  };
  const name = getConvName(conv, myUserId);
  const listName = getConversationListName(conv, myUserId);
  const eventDateLabel = conv.type === 'event' && conv.event_date
    ? format(parseISO(conv.event_date), 'MMM d')
    : null;
  const lastContent = conv.last_message ? previewContent(conv.last_message.content) : 'No messages yet';
  const isMyLast = conv.last_message?.sender_id === myUserId;
  const avatarName = getConversationAvatarName(conv, myUserId);

  const row = (
    <button
      type="button"
      onClick={() => {
        if (longPressTriggered.current) {
          longPressTriggered.current = false;
          return;
        }
        onSelect();
      }}
      onPointerDown={event => {
        if (!swipe) startPress();
        if (onPrepare && !selected && !swipe?.open && event.isPrimary && event.button === 0) {
          // Let scrolling and swiping cancel before starting a thread read.
          prepareTimer.current = setTimeout(onPrepare, 50);
        }
      }}
      onPointerMove={cancelPrepare}
      onPointerUp={clearPress}
      onPointerCancel={clearPress}
      onPointerLeave={clearPress}
      onContextMenu={(event) => {
        event.preventDefault();
        clearPress();
        if (!swipe) onOptions();
      }}
      aria-pressed={selected}
      style={{ WebkitTouchCallout: 'none' }}
      className={`conversation-row relative select-none touch-pan-y flex min-h-20 w-full items-center gap-3.5 px-2 py-3.5 text-left transition-colors duration-150 after:absolute after:bottom-0 after:left-[70px] after:right-2 after:h-px after:bg-slate-200 last:after:hidden dark:after:bg-white/10 md:after:left-[60px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400/70 md:min-h-16 md:gap-3 md:py-3 ${
        selected
          ? 'bg-emerald-50 dark:bg-emerald-500/[0.1]'
          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
      }`}
    >
      <div className="relative shrink-0">
        {conv.type === 'event' && conv.event_id ? (
          <EventConversationAvatar eventId={conv.event_id} name={name} className="h-12 w-12 rounded-md md:h-10 md:w-10" />
        ) : (
          <Avatar
            src={getConversationAvatarSrc(conv, myUserId)}
            firstName={avatarName.firstName}
            lastName={avatarName.lastName}
            size="md"
            className="h-12 w-12 md:h-10 md:w-10"
          />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="mb-0.5 flex items-center gap-2">
          <span className={`flex min-w-0 items-center gap-1.5 text-[14px] md:text-[13px] ${conv.unread_count > 0 ? 'font-bold text-gray-900 dark:text-white' : 'font-semibold text-gray-800 dark:text-white/80'}`}>
            <span className="truncate">{listName}</span>
            {eventDateLabel && (
              <span className="min-w-0 truncate font-medium text-inherit" aria-label={`Event date ${eventDateLabel}${conv.event_type ? `, ${conv.event_type}` : ''}`}>
                <span aria-hidden="true">|</span> {eventDateLabel}{conv.event_type ? ` · ${conv.event_type}` : ''}
              </span>
            )}
          </span>
        </div>
        <p className={`truncate text-[13px] md:text-[12px] ${draft.trim() ? 'font-semibold text-rose-500 dark:text-rose-400' : conv.unread_count > 0 ? 'text-gray-700 dark:text-white/70 font-medium' : 'text-gray-500 dark:text-white/[0.55]'}`}>
          {draft.trim() ? `Draft: ${draft.trim()}` : isMyLast ? `You: ${lastContent}` : lastContent}
        </p>
      </div>
      {(conv.unread_count > 0 || conv.last_message) && (
        <div className="flex shrink-0 flex-col items-end justify-center gap-1.5 self-stretch py-0.5">
          {conv.last_message && (
            <span className="whitespace-nowrap text-[11px] text-gray-500 dark:text-white/50">
              {formatConvTime(conv.last_message.created_at)}
            </span>
          )}
          {conv.unread_count > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-black leading-none text-white shadow-sm">
              {conv.unread_count > 9 ? '9+' : conv.unread_count}
            </span>
          )}
        </div>
      )}
    </button>
  );
  return swipe
    ? <ConversationSwipe {...swipe} name={listName} options={onOptions}>{row}</ConversationSwipe>
    : row;
}

// ─── New Message Modal ───────────────────────────────────────────────────────

type EventChoice = {
  id: string;
  title: string;
  event_date: string;
  start_time: string | null;
  event_type: string | null;
};

function NewMessageModal({ open, onClose, onSelect, onCreateGroup, onCreateEventChat, currentUserId, canCreateAdminTestChat }: {
  open: boolean;
  onClose: () => void;
  onSelect: (userId: string) => void;
  onCreateGroup: (userIds: string[], groupName: string) => void;
  onCreateEventChat: (eventId: string, adminOnlyTest: boolean) => Promise<boolean>;
  currentUserId: string;
  canCreateAdminTestChat: boolean;
}) {
  const [mode, setMode] = useState<'direct' | 'group' | 'event'>('direct');
  const [query, setQuery] = useState('');
  const [groupName, setGroupName] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [people, setPeople] = useState<Array<{ id: string; first_name: string | null; last_name: string | null; nickname: string | null; avatar_url: string | null }>>([]);
  const [events, setEvents] = useState<EventChoice[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<EventChoice | null>(null);
  const [adminOnlyEventChat, setAdminOnlyEventChat] = useState(false);
  const [creatingEventChat, setCreatingEventChat] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setMode('direct');
    setQuery('');
    setGroupName('');
    setSelectedIds(new Set());
    setSelectedEvent(null);
    setAdminOnlyEventChat(false);
    setCreatingEventChat(false);
    Promise.all([
      supabase.from('profiles').select('id, first_name, last_name, nickname, avatar_url').order('first_name'),
      supabase.from('events').select('id, title, event_date, start_time, event_type').gte('event_date', new Date().toISOString().slice(0, 10)).order('event_date', { ascending: true }).limit(60),
    ]).then(([peopleRes, eventsRes]) => {
      setPeople((peopleRes.data || []).filter(p => p.id !== currentUserId));
      setEvents(eventsRes.data || []);
    });
  }, [currentUserId, open]);

  useEffect(() => {
    if (!open) return;

    document.documentElement.classList.add('new-message-modal-active');
    document.body.classList.add('new-message-modal-active');
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const focusableSelector = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusFrame = window.requestAnimationFrame(() => {
      dialog?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;

      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.documentElement.classList.remove('new-message-modal-active');
      document.body.classList.remove('new-message-modal-active');
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus({ preventScroll: true });
    };
  }, [onClose, open]);

  const filtered = people.filter(p => {
    const name = `${p.nickname || ''} ${p.first_name || ''} ${p.last_name || ''}`.toLowerCase();
    return name.includes(query.toLowerCase());
  });
  const filteredEvents = events.filter(event => {
    const label = `${event.title} ${event.event_type || ''} ${event.event_date}`.toLowerCase();
    return label.includes(query.toLowerCase());
  });
  const selectedCount = selectedIds.size;

  const toggleSelected = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredSelected = filtered.length > 0 && filtered.every(p => selectedIds.has(p.id));
  const toggleSelectAll = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filtered.forEach(p => next.delete(p.id));
      } else {
        filtered.forEach(p => next.add(p.id));
      }
      return next;
    });
  };

  const submitGroup = () => {
    if (selectedIds.size === 0 || !groupName.trim()) return;
    onCreateGroup([...selectedIds], groupName.trim());
    onClose();
  };

  const submitEventChat = async () => {
    if (!selectedEvent || creatingEventChat) return;
    setCreatingEventChat(true);
    const created = await onCreateEventChat(selectedEvent.id, adminOnlyEventChat);
    setCreatingEventChat(false);
    if (created) onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <div
            className="glass-chat-backdrop fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
            onClick={onClose}
          />
          <GlassMotionPanel
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-message-title"
            className="fixed inset-x-4 inset-y-0 z-[60] m-auto flex h-fit max-h-[min(72dvh,36rem)] max-w-sm flex-col overflow-hidden rounded-3xl border border-gray-100 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#1c1c1e]"
          >
            <h2 id="new-message-title" className="sr-only">New message</h2>
            <div className="px-4 pt-4 pb-3 border-b border-gray-100 dark:border-white/[0.06]">
              <div className="flex items-center gap-2 mb-3">
                <div className="grid flex-1 grid-cols-3 gap-1 rounded-2xl bg-gray-100 p-1 dark:bg-white/[0.06]" role="group" aria-label="Message type">
                  {(['direct', 'group', 'event'] as const).map(option => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => {
                        setMode(option);
                        setSelectedEvent(null);
                        setAdminOnlyEventChat(false);
                      }}
                      aria-pressed={mode === option}
                      className={`h-10 rounded-xl text-[12px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
                        mode === option
                          ? 'bg-white dark:bg-white/[0.12] text-gray-900 dark:text-white shadow-sm'
                          : 'text-gray-500 dark:text-white/45'
                      }`}
                    >
                      {option === 'direct' ? 'Direct' : option === 'group' ? 'Group' : 'Event'}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={onClose} aria-label="Close new message" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 dark:hover:bg-white/[0.06] dark:hover:text-white/60">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {mode === 'group' && (
                <div className="mb-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-white/30 mb-1 px-1">Group Name</p>
                  <input
                    value={groupName}
                    onChange={e => setGroupName(e.target.value)}
                    aria-label="Group name"
                    placeholder="e.g. Worship Team May 13"
                    className="w-full h-10 px-3 rounded-xl bg-gray-100 dark:bg-white/[0.06] text-[13px] font-medium text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-white/25 outline-none"
                  />
                </div>
              )}
              <div className="flex items-center gap-3">
              <Search className="h-4 w-4 text-gray-400 dark:text-white/30 shrink-0" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                aria-label={mode === 'event' ? 'Search events' : mode === 'direct' ? 'Search people' : 'Search members'}
                placeholder={mode === 'event' ? 'Search events...' : mode === 'direct' ? 'Search people...' : 'Search members...'}
                className="flex-1 text-[14px] bg-transparent text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-white/25 outline-none"
              />
              </div>
            </div>
            {mode === 'group' && filtered.length > 0 && (
              <div className="flex items-center justify-between px-4 py-2 border-b border-gray-100 dark:border-white/[0.06]">
                <span className="text-[12px] text-gray-400 dark:text-white/30">
                  {selectedCount > 0 ? `${selectedCount} selected` : `${filtered.length} members`}
                </span>
                <button
                  onClick={toggleSelectAll}
                  className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                >
                  {allFilteredSelected ? 'Deselect All' : 'Select All'}
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {mode === 'event' ? (
                <>
                  {selectedEvent ? (
                    <div className="space-y-3 p-2">
                      <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3 dark:border-white/[0.07] dark:bg-white/[0.035]">
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
                            <CalendarDays className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-gray-900 dark:text-white">{selectedEvent.title}</span>
                            <span className="block truncate text-[11px] text-gray-400 dark:text-white/30">
                              {new Date(selectedEvent.event_date).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                              {selectedEvent.event_type ? ` · ${selectedEvent.event_type}` : ''}
                            </span>
                          </span>
                        </div>
                      </div>
                      {canCreateAdminTestChat && (
                        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-gray-100 p-3.5 dark:border-white/[0.07]">
                          <input
                            type="checkbox"
                            checked={adminOnlyEventChat}
                            onChange={event => setAdminOnlyEventChat(event.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-500 focus:ring-emerald-500"
                          />
                          <span className="min-w-0">
                            <span className="block text-[13px] font-semibold text-gray-900 dark:text-white">Admin-only test chat</span>
                            <span className="mt-0.5 block text-[12px] leading-relaxed text-gray-500 dark:text-white/45">
                              Use this event and its current setlist without adding scheduled members.
                            </span>
                          </span>
                        </label>
                      )}
                      <p className="px-1 text-[12px] leading-relaxed text-gray-500 dark:text-white/40">
                        {adminOnlyEventChat
                          ? 'Only your administrator account will be added. You can add another admin later from Chat Info.'
                          : 'All assigned team members will be added to the event chat.'}
                      </p>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={creatingEventChat}
                          onClick={() => {
                            setSelectedEvent(null);
                            setAdminOnlyEventChat(false);
                          }}
                          className="h-11 flex-1 rounded-xl border border-gray-200 text-[13px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-white/[0.08] dark:text-white/55 dark:hover:bg-white/[0.04]"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={creatingEventChat}
                          onClick={submitEventChat}
                          className="h-11 flex-1 rounded-xl bg-emerald-500 text-[13px] font-semibold text-white transition-colors hover:bg-emerald-600 disabled:opacity-50"
                        >
                          {creatingEventChat ? 'Creating…' : adminOnlyEventChat ? 'Create Test Chat' : 'Create Chat'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {filteredEvents.length === 0 && (
                        <p className="text-center text-[13px] text-gray-400 dark:text-white/30 py-6">No events found</p>
                      )}
                      {filteredEvents.map(event => (
                        <button
                          key={event.id}
                          onClick={() => setSelectedEvent(event)}
                          className="conversation-row relative flex min-h-12 w-full items-center gap-3 px-3 py-2.5 after:absolute after:bottom-0 after:left-14 after:right-3 after:h-px after:bg-black/[0.06] dark:after:bg-white/[0.08] last:after:hidden transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400/70 dark:hover:bg-white/[0.05]"
                        >
                          <span className="shrink-0 h-9 w-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                            <CalendarDays className="h-4 w-4" />
                          </span>
                          <span className="flex-1 min-w-0 text-left">
                            <span className="block text-[13px] font-semibold text-gray-900 dark:text-white truncate">{event.title}</span>
                            <span className="block text-[11px] text-gray-400 dark:text-white/30 truncate">
                              {new Date(event.event_date).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                              {event.event_type ? ` · ${event.event_type}` : ''}
                            </span>
                          </span>
                          <ChevronRight className="h-4 w-4 text-gray-300 dark:text-white/20" />
                        </button>
                      ))}
                    </>
                  )}
                </>
              ) : (
                <>
                  {filtered.length === 0 && (
                    <p className="text-center text-[13px] text-gray-400 dark:text-white/30 py-6">No people found</p>
                  )}
                  {filtered.map(p => {
                const name = getFullName(p);
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      if (mode === 'group') {
                        toggleSelected(p.id);
                        return;
                      }
                      onSelect(p.id);
                      onClose();
                    }}
                    className="conversation-row relative flex min-h-12 w-full items-center gap-3 px-3 py-2.5 after:absolute after:bottom-0 after:left-14 after:right-3 after:h-px after:bg-black/[0.06] dark:after:bg-white/[0.08] last:after:hidden transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400/70 dark:hover:bg-white/[0.05]"
                  >
                    <Avatar src={p.avatar_url ?? undefined} firstName={p.first_name || name.charAt(0)} lastName={p.last_name ?? undefined} size="sm" />
                    <span className="flex-1 text-left text-[13px] font-medium text-gray-900 dark:text-white">{name}</span>
                    {mode === 'group' && (
                      <span className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                        selectedIds.has(p.id)
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'border-gray-300 dark:border-white/20 text-transparent'
                      }`}>
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                );
              })}
                </>
              )}
            </div>
            {mode === 'group' && (
              <div className="p-3 border-t border-gray-100 dark:border-white/[0.06]">
                {!groupName.trim() && selectedCount > 0 && (
                  <p className="text-center text-[11px] text-amber-500 dark:text-amber-400 mb-2">Please enter a group name above</p>
                )}
                <button
                  onClick={submitGroup}
                  disabled={selectedCount === 0 || !groupName.trim()}
                  className="h-11 w-full rounded-xl bg-emerald-500 text-[13px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Create Group{selectedCount > 0 ? ` (${selectedCount})` : ''}
                </button>
              </div>
            )}
          </GlassMotionPanel>
        </>
      )}
    </AnimatePresence>
  );
}

// ─── Input Bar ───────────────────────────────────────────────────────────────

const QUICK_ACTION_OPTIONS = ['👍', '❤️', '🙏', '😂', '🔥', '👏'];
type EventChatCommand = 'setlist' | 'song' | 'observe';

type ComposerMentionProfile = {
  first_name: string;
  last_name: string;
  mentionHandle?: string;
};

function getMentionHandle(profile: ComposerMentionProfile) {
  return profile.mentionHandle ?? `${profile.first_name} ${profile.last_name}`.trim().replace(/\s+/g, '_');
}

function serializeComposerMentions(text: string, profiles: ComposerMentionProfile[]) {
  return [...profiles]
    .sort((a, b) => getMentionHandle(b).length - getMentionHandle(a).length)
    .reduce((serialized, profile) => {
      const handle = getMentionHandle(profile);
      const display = `@${handle.replace(/_/g, ' ')}`;
      const escapedDisplay = display.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return serialized.replace(new RegExp(`(^|\\s)${escapedDisplay}(?=\\s|$|[,.!?;:])`, 'gi'), `$1@${handle}`);
    }, text);
}

function removeTrailingMentionWord(value: string, cursor: number) {
  const before = value.slice(0, cursor);
  const mention = before.match(/@[^\s@]+(?: [^\s@]+)*$/)?.[0];
  if (!mention) return null;
  const parts = mention.slice(1).split(' ');
  const replacement = parts.length > 1 ? `@${parts.slice(0, -1).join(' ')}` : '';
  const start = cursor - mention.length;
  return { value: `${value.slice(0, start)}${replacement}${value.slice(cursor)}`, cursor: start + replacement.length };
}

function ComposerMentionHighlight({ text, profiles }: { text: string; profiles: ComposerMentionProfile[] }) {
  const mentionDisplays = profiles
    .map(profile => `@${getMentionHandle(profile).replace(/_/g, ' ')}`)
    .sort((a, b) => b.length - a.length);
  const escaped = mentionDisplays.map(display => display.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = escaped.length > 0 ? text.split(new RegExp(`(${escaped.join('|')})`, 'gi')) : [text];

  return (
    <div aria-hidden="true" className="chat-mention-highlight pointer-events-none absolute inset-0 overflow-hidden px-3.5 py-2 text-[15px] leading-relaxed whitespace-pre-wrap break-words text-gray-900 dark:text-white">
      {parts.map((part, index) => mentionDisplays.some(display => display.toLowerCase() === part.toLowerCase())
        ? <span key={`${part}-${index}`} className="rounded bg-emerald-500/10 font-semibold text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-300">{part}</span>
        : <span key={`${part}-${index}`}>{part}</span>)}
    </div>
  );
}

interface PendingDelivery { text: string; id: string; attachment: boolean }
function isPendingDelivery(value: unknown): value is PendingDelivery {
  if (!value || typeof value !== 'object') return false;
  const pending = value as PendingDelivery;
  return typeof pending.text === 'string' && typeof pending.id === 'string' && typeof pending.attachment === 'boolean';
}

function InputBar({ conversationId, onSend, replyTo, replyPreview, onCancelReply, onTyping, mentionProfiles, eventDetails }: {
  conversationId: string;
  onSend: (text: string, clientMessageId?: string) => Promise<boolean>;
  replyTo: string | null;
  replyPreview: string | null;
  onCancelReply: () => void;
  onTyping: (isTyping: boolean) => void;
  mentionProfiles: Array<ComposerMentionProfile & {
    id: string;
    avatar_url: string | null;
    gender: string | null;
    mentionLabel?: string;
    mentionDescription?: string;
    mentionType?: 'person' | 'everyone' | 'event';
  }>;
  eventDetails: EventDiscussionDetails | null;
}) {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const uploadingRef = useRef(false);
  const pendingKey = draftRecoveryKey(`chat-delivery:${conversationId}`, profile?.org_id, user?.id);
  const [text, setTextState] = useState(() => readMessageDraft(user?.id ?? '', conversationId));
  const latestTextRef = useRef(text);
  const setText = useCallback((value: string) => {
    latestTextRef.current = value;
    writeMessageDraft(user?.id ?? '', conversationId, value);
    setTextState(value);
  }, [user?.id, conversationId]);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const retryRef = useRef<PendingDelivery | null>(readRecovery(pendingKey, isPendingDelivery));
  const [failedAttachment, setFailedAttachment] = useState<string | null>(() => retryRef.current?.attachment ? retryRef.current.text : null);
  const sendPayload = async (payload: string, attachment = false) => {
    if (sendingRef.current) return false;
    sendingRef.current = true;
    setSending(true);
    const attempt = retryRef.current?.text === payload ? retryRef.current : { text: payload, id: crypto.randomUUID(), attachment };
    retryRef.current = attempt;
    writeRecovery(pendingKey, attempt);
    try {
      const ok = await onSend(payload, attempt.id);
      if (ok) {
        retryRef.current = null;
        if (readRecovery(pendingKey, isPendingDelivery)?.id === attempt.id) writeRecovery(pendingKey, null);
      }
      return ok;
    } catch { return false; }
    finally { sendingRef.current = false; setSending(false); }
  };
  const sendAttachment = async (payload: string) => {
    const ok = await sendPayload(payload, true);
    setFailedAttachment(ok ? null : payload);
    return ok;
  };
  const [uploading, setUploading] = useState(false);
  const useApplePicker = isIosDevice() && document.documentElement.dataset.ipadLayout !== 'true';
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [quickEmoji, setQuickEmoji] = useState(() => localStorage.getItem('msg-quick-action') || '👍');
  const [showQuickPicker, setShowQuickPicker] = useState(false);
  const [editableMentionQuery, setEditableMentionQuery] = useState('');
  const [showEditableMentionDropdown, setShowEditableMentionDropdown] = useState(false);
  const [editableMentionStart, setEditableMentionStart] = useState<number | null>(null);
  const [editableMentionActiveIndex, setEditableMentionActiveIndex] = useState(0);
  const [showSongPicker, setShowSongPicker] = useState(false);
  const [selectedSongs, setSelectedSongs] = useState<EventDiscussionDetails['songs']>([]);
  const [songPickerMaxHeight, setSongPickerMaxHeight] = useState(352);
  const [editableDropdownRect, setEditableDropdownRect] = useState<{ bottom: number; left: number; width: number; maxHeight: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const editableRef = useRef<HTMLDivElement>(null);
  const loadedDraftIdentityRef = useRef('');
  const editableMentionTouchHandledRef = useRef(false);
  const editableMentionReleaseCleanupRef = useRef<(() => void) | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [useEditableComposer, setUseEditableComposer] = useState(false);

  const resizeComposer = useCallback(() => {
    const el = textRef.current || editableRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, []);

  const editableMentionProfiles = useMemo(() => {
    return mentionProfiles.filter(profile => {
      if (!editableMentionQuery) return true;
      const terms = [
        profile.first_name,
        profile.last_name,
        profile.mentionHandle,
        profile.mentionLabel,
      ].filter(Boolean)
        .flatMap(value => value!.toLowerCase().split(/[\s_]+/));
      return terms.some(term => term.startsWith(editableMentionQuery.toLowerCase()));
    }).slice(0, 6);
  }, [editableMentionQuery, mentionProfiles]);

  const commandQuery = getChatCommandQuery(text);
  const inlineSongCommand = getInlineSongShortcut(text);
  const filteredEventSongs = useMemo(() => {
    if (!eventDetails) return [];
    if (!inlineSongCommand?.query) return eventDetails.songs;
    return eventDetails.songs.filter(song => `${song.title} ${song.artist || ''}`.toLowerCase().includes(inlineSongCommand.query));
  }, [eventDetails, inlineSongCommand?.query]);
  const isPastEvent = eventDetails
    ? new Date(`${eventDetails.event_date}T${eventDetails.end_time || '23:59:59'}`).getTime() <= Date.now()
    : false;
  const commandOptions = useMemo(() => {
    if (commandQuery === null || !eventDetails) return [];
    const options: Array<{
      command: EventChatCommand;
      title: string;
      description: string;
      disabled: boolean;
    }> = [
      {
        command: 'setlist',
        title: 'Share setlist',
        description: eventDetails.songs.length > 0 ? `${eventDetails.songs.length} songs from this event` : 'No songs have been added yet',
        disabled: eventDetails.songs.length === 0,
      },
      {
        command: 'song',
        title: 'Reference a song',
        description: eventDetails.songs.length > 0 ? 'Choose a song, or type / followed by its title' : 'No songs have been added yet',
        disabled: eventDetails.songs.length === 0,
      },
      {
        command: 'observe',
        title: 'Add an observation',
        description: isPastEvent ? 'Open the post-event observation form' : 'Available after the event',
        disabled: !isPastEvent,
      },
    ];
    return options.filter(option => option.command.startsWith(commandQuery));
  }, [commandQuery, eventDetails, isPastEvent]);

  const computeEditableDropdownPosition = useCallback(() => {
    const el = editableRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportWidth = viewport?.width ?? window.innerWidth;
    const viewportOffsetLeft = viewport?.offsetLeft ?? 0;
    const viewportOffsetTop = viewport?.offsetTop ?? 0;
    const composerTop = rect.top - viewportOffsetTop;
    const isPhone = viewportWidth < 640;
    const width = Math.min(Math.max(rect.width + (isPhone ? 104 : 56), isPhone ? 320 : 260), viewportWidth - 16);
    const left = Math.min(Math.max(rect.left - viewportOffsetLeft - (isPhone ? 52 : 28), 8), viewportWidth - width - 8);
    // The picker is portaled to the layout viewport, while the mobile chat
    // pane itself follows visualViewport. Anchor from the composer's physical
    // rect so the menu stays above it when the iOS keyboard shrinks the visual
    // viewport instead of being pushed below the keyboard.
    const bottom = Math.max(8, window.innerHeight - rect.top + 8);
    const maxHeight = Math.min(isPhone ? 360 : 300, Math.max(isPhone ? 180 : 144, composerTop - 16));
    setEditableDropdownRect({ bottom, left, width, maxHeight });
  }, []);

  useEffect(() => {
    loadedDraftIdentityRef.current = user?.id ? `${user.id}:${conversationId}` : '';
    setText(readMessageDraft(user?.id ?? '', conversationId));
    retryRef.current = readRecovery(pendingKey, isPendingDelivery);
    setFailedAttachment(retryRef.current?.attachment ? retryRef.current.text : null);
  }, [conversationId, user?.id, setText, pendingKey]);

  useEffect(() => {
    if (!user?.id || loadedDraftIdentityRef.current !== `${user.id}:${conversationId}`) return;
    writeMessageDraft(user.id, conversationId, text);
  }, [conversationId, text, user?.id]);

  const getEditableCaretOffset = useCallback(() => {
    const el = editableRef.current;
    const selection = window.getSelection();
    if (!el || !selection || selection.rangeCount === 0) return text.length;
    const range = selection.getRangeAt(0);
    if (!el.contains(range.startContainer)) return text.length;
    const preCaretRange = range.cloneRange();
    preCaretRange.selectNodeContents(el);
    preCaretRange.setEnd(range.startContainer, range.startOffset);
    return preCaretRange.toString().length;
  }, [text.length]);

  const setEditableCaretOffset = useCallback((offset: number) => {
    const el = editableRef.current;
    if (!el) return;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let node = walker.nextNode();

    while (node) {
      const textNode = node as Text;
      if (remaining <= textNode.length) {
        const range = document.createRange();
        const selection = window.getSelection();
        range.setStart(textNode, remaining);
        range.collapse(true);
        selection?.removeAllRanges();
        selection?.addRange(range);
        return;
      }
      remaining -= textNode.length;
      node = walker.nextNode();
    }

    const range = document.createRange();
    const selection = window.getSelection();
    range.selectNodeContents(el);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);

  const updateEditableMentionState = useCallback((value: string, cursor: number) => {
    const textBefore = value.slice(0, cursor);
    const atMatch = textBefore.match(/@(\w*)$/);

    if (atMatch) {
      setEditableMentionStart(cursor - atMatch[0].length);
      setEditableMentionQuery(atMatch[1]);
      setShowEditableMentionDropdown(true);
      setEditableMentionActiveIndex(0);
      requestAnimationFrame(computeEditableDropdownPosition);
      return;
    }

    setShowEditableMentionDropdown(false);
    setEditableMentionStart(null);
    setEditableMentionQuery('');
  }, [computeEditableDropdownPosition]);

  const syncEditableComposer = useCallback((value: string) => {
    setText(value);
    const el = editableRef.current;
    if (el) {
      el.textContent = value;
      el.focus({ preventScroll: true });
      setEditableCaretOffset(value.length);
    } else {
      const textarea = textRef.current;
      textarea?.focus({ preventScroll: true });
      if (textarea) textarea.setSelectionRange(value.length, value.length);
    }
    requestAnimationFrame(resizeComposer);
  }, [resizeComposer, setEditableCaretOffset, setText]);

  const selectCommand = useCallback((command: EventChatCommand) => {
    setShowEditableMentionDropdown(false);
    if (command === 'song') {
      syncEditableComposer('/song ');
      setShowSongPicker(true);
      return;
    }
    setSelectedSongs([]);
    setShowSongPicker(false);
    syncEditableComposer(`/${command} `);
  }, [syncEditableComposer]);

  const selectSong = useCallback((song: EventDiscussionDetails['songs'][number]) => {
    const command = getInlineSongShortcut(text);
    const token = `♪ ${song.title}`;
    const nextText = command
      ? `${text.slice(0, command.start)}${token} `
      : `${text}${text && !text.endsWith(' ') ? ' ' : ''}${token} `;
    setSelectedSongs(current => current.some(item => item.id === song.id) ? current : [...current, song]);
    setShowSongPicker(false);
    syncEditableComposer(nextText);
  }, [syncEditableComposer, text]);

  const handleSend = async () => {
    if (!text.trim() || sendingRef.current || uploading || failedAttachment) return;
    const draftAtSend = text;
    const identityAtSend = loadedDraftIdentityRef.current;
    const serializedText = serializeComposerMentions(text, mentionProfiles);
    let outgoing = serializedText;
    const normalized = text.trim();
    if (eventDetails) {
      if (normalized.toLowerCase() === '@event') {
        outgoing = createChatEventReference('event', eventDetails);
      } else if (normalized.toLowerCase() === '/setlist' && eventDetails.songs.length > 0) {
        outgoing = createChatEventReference('setlist', eventDetails);
      } else if (normalized.toLowerCase() === '/observe' && isPastEvent) {
        outgoing = createChatEventReference('observation', eventDetails);
      } else {
        const referencedSongs = selectedSongs.filter(song => text.includes(`♪ ${song.title}`));
        if (referencedSongs.length > 0) {
          outgoing = createChatEventReference('song', eventDetails, referencedSongs[0], serializedText, referencedSongs);
        }
      }
    }
    onTyping(false);
    setText('');
    if (editableRef.current) editableRef.current.textContent = '';
    setShowEditableMentionDropdown(false);
    setEditableMentionStart(null);
    setEditableMentionQuery('');
    setShowSongPicker(false);
    setSelectedSongs([]);
    requestAnimationFrame(resizeComposer);
    const ok = await sendPayload(outgoing);
    if (!ok) {
      if (latestTextRef.current === '' && loadedDraftIdentityRef.current === identityAtSend) {
        setText(draftAtSend);
        if (editableRef.current) editableRef.current.textContent = draftAtSend;
        requestAnimationFrame(resizeComposer);
      }
      return;
    }
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    event.preventDefault();
    if (!event.repeat) void handleSend();
  };

  const placeCaretAtEnd = useCallback((el: HTMLElement) => {
    const range = document.createRange();
    const selection = window.getSelection();
    range.selectNodeContents(el);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);

  const focusComposerWithoutPageScroll = (e: React.PointerEvent<HTMLTextAreaElement>) => {
    if (e.pointerType !== 'touch') return;
    e.preventDefault();
    const el = textRef.current;
    if (!el) return;
    window.dispatchEvent(new Event('messages-composer-focus'));
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  };

  const focusEditableComposerWithoutPageScroll = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    e.preventDefault();
    const el = editableRef.current;
    if (!el) return;
    window.dispatchEvent(new Event('messages-composer-focus'));
    el.focus({ preventScroll: true });
    placeCaretAtEnd(el);
  };

  const handleEditableInput = (e: React.FormEvent<HTMLDivElement>) => {
    const value = e.currentTarget.innerText.replace(/\n$/, '');
    setSelectedSongs(current => current.filter(song => value.includes(`♪ ${song.title}`)));
    setShowSongPicker(Boolean(getInlineSongShortcut(value)));
    setText(value);
    resizeComposer();
    updateEditableMentionState(value, getEditableCaretOffset());
    // iOS may update its selection after the input event. Re-read it on the
    // next frame so @ + typed characters filter the mention list immediately.
    requestAnimationFrame(() => {
      const liveValue = editableRef.current?.innerText.replace(/\n$/, '') ?? value;
      updateEditableMentionState(liveValue, getEditableCaretOffset());
    });
    onTyping(value.trim().length > 0);
  };

  const suppressEditableMentionRelease = useCallback(() => {
    editableMentionReleaseCleanupRef.current?.();

    let timeoutId: number | null = null;
    const releaseEvents = ['pointerup', 'mouseup', 'click'];
    const stopRelease = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      (event as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      if (event.type === 'click') {
        cleanup();
      }
    };
    const cleanup = () => {
      releaseEvents.forEach(type => {
        document.removeEventListener(type, stopRelease, { capture: true });
      });
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (editableMentionReleaseCleanupRef.current === cleanup) {
        editableMentionReleaseCleanupRef.current = null;
      }
    };

    releaseEvents.forEach(type => {
      document.addEventListener(type, stopRelease, { capture: true, passive: false });
    });
    timeoutId = window.setTimeout(cleanup, 650);
    editableMentionReleaseCleanupRef.current = cleanup;
  }, []);

  const insertEditableMention = useCallback((profile: (typeof mentionProfiles)[number], options: { deferClose?: boolean } = {}) => {
    if (editableMentionStart === null) return;
    const cursor = getEditableCaretOffset();
    const before = text.slice(0, editableMentionStart);
    const after = text.slice(cursor);
    const mention = `@${getMentionHandle(profile).replace(/_/g, ' ')}`;
    const nextText = `${before}${mention} ${after}`;
    const nextCursor = before.length + mention.length + 1;

    const el = editableRef.current;
    if (el) {
      el.textContent = nextText;
      el.focus({ preventScroll: true });
      setEditableCaretOffset(nextCursor);
      resizeComposer();
      window.dispatchEvent(new Event('messages-composer-focus'));
    }

    setText(nextText);
    setEditableMentionStart(null);
    setEditableMentionQuery('');

    const closeDropdown = () => {
      setShowEditableMentionDropdown(false);
      const currentEl = editableRef.current;
      if (!currentEl) return;
      currentEl.focus({ preventScroll: true });
      setEditableCaretOffset(nextCursor);
    };

    if (options.deferClose) {
      window.setTimeout(closeDropdown, 180);
    } else {
      closeDropdown();
    }

    requestAnimationFrame(() => {
      const el = editableRef.current;
      if (!el) return;
      el.textContent = nextText;
      el.focus({ preventScroll: true });
      setEditableCaretOffset(nextCursor);
      resizeComposer();
    });
  }, [editableMentionStart, getEditableCaretOffset, resizeComposer, setEditableCaretOffset, setText, text]);

  const stopEditableMentionEvent = useCallback((event: React.SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
    (event.nativeEvent as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
    editableRef.current?.focus({ preventScroll: true });
  }, []);

  const handleEditableMentionTouchStart = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
    stopEditableMentionEvent(event);
  }, [stopEditableMentionEvent]);

  const handleEditableMentionTouchEnd = useCallback((event: React.TouchEvent<HTMLDivElement>, profile: (typeof mentionProfiles)[number]) => {
    stopEditableMentionEvent(event);
    if (editableMentionTouchHandledRef.current) return;
    editableMentionTouchHandledRef.current = true;
    suppressEditableMentionRelease();
    insertEditableMention(profile, { deferClose: true });
    window.setTimeout(() => {
      editableMentionTouchHandledRef.current = false;
    }, 350);
  }, [insertEditableMention, stopEditableMentionEvent, suppressEditableMentionRelease]);

  const handleEditableMentionMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>, profile: (typeof mentionProfiles)[number]) => {
    stopEditableMentionEvent(event);
    if (editableMentionTouchHandledRef.current) return;
    suppressEditableMentionRelease();
    insertEditableMention(profile);
  }, [insertEditableMention, stopEditableMentionEvent, suppressEditableMentionRelease]);

  const handleEditableKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (showEditableMentionDropdown && editableMentionProfiles.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setEditableMentionActiveIndex(i => Math.min(i + 1, editableMentionProfiles.length - 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setEditableMentionActiveIndex(i => Math.max(i - 1, 0));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertEditableMention(editableMentionProfiles[editableMentionActiveIndex]);
        return;
      }
      if (e.key === 'Escape') {
        setShowEditableMentionDropdown(false);
      }
    }

    if (e.key === 'Backspace') {
      const next = removeTrailingMentionWord(text, getEditableCaretOffset());
      if (!next) return;
      e.preventDefault();
      const el = editableRef.current;
      if (el) el.textContent = next.value;
      setText(next.value);
      onTyping(next.value.trim().length > 0);
      requestAnimationFrame(() => setEditableCaretOffset(next.cursor));
    }
  };

  useEffect(() => {
    return () => onTyping(false);
  }, [onTyping]);

  useEffect(() => {
    return () => editableMentionReleaseCleanupRef.current?.();
  }, []);

  useEffect(() => {
    const isAppleTouch =
      /iP(hone|od|ad)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setUseEditableComposer(isAppleTouch && mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const el = editableRef.current;
    if (!el || document.activeElement === el) return;
    if (el.innerText !== text) {
      el.innerText = text;
    }
    requestAnimationFrame(resizeComposer);
  }, [resizeComposer, text, useEditableComposer]);

  useEffect(() => {
    if (!showEditableMentionDropdown || !useEditableComposer) return;
    computeEditableDropdownPosition();
    window.addEventListener('resize', computeEditableDropdownPosition);
    window.addEventListener('scroll', computeEditableDropdownPosition, true);
    window.visualViewport?.addEventListener('resize', computeEditableDropdownPosition);
    window.visualViewport?.addEventListener('scroll', computeEditableDropdownPosition);
    return () => {
      window.removeEventListener('resize', computeEditableDropdownPosition);
      window.removeEventListener('scroll', computeEditableDropdownPosition, true);
      window.visualViewport?.removeEventListener('resize', computeEditableDropdownPosition);
      window.visualViewport?.removeEventListener('scroll', computeEditableDropdownPosition);
    };
  }, [computeEditableDropdownPosition, showEditableMentionDropdown, useEditableComposer]);

  useEffect(() => {
    if (!showSongPicker) return;
    const update = () => {
      const composer = textRef.current || editableRef.current;
      const viewportTop = window.visualViewport?.offsetTop ?? 0;
      const composerTop = composer?.getBoundingClientRect().top ?? (window.visualViewport?.height ?? window.innerHeight);
      setSongPickerMaxHeight(Math.min(352, Math.max(144, composerTop - viewportTop - 12)));
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [showSongPicker]);

  const uploadAttachment = async (file: File | undefined, type: 'image' | 'file') => {
    if (!file || !user || uploadingRef.current || sendingRef.current || failedAttachment) return;
    if (file.size > 16 * 1024 * 1024) { toast('error', 'Attachments must be 16 MB or smaller.'); return; }
    uploadingRef.current = true;
    setShowAttachMenu(false);
    setUploading(true);
    const path = `${user.id}/files/${crypto.randomUUID()}-${file.name}`;
    try {
      const { error } = await supabase.storage.from('chat-attachments').upload(path, file);
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from('chat-attachments').getPublicUrl(path);
      await sendAttachment(JSON.stringify(type === 'image'
        ? { type, url: publicUrl }
        : { type, url: publicUrl, name: file.name, size: file.size }));
    } catch { toast('error', 'Attachment upload failed. Your message is kept; choose the file again to retry.'); }
    finally {
      uploadingRef.current = false;
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
      if (attachRef.current) attachRef.current.value = '';
    }
  };
  const handleImage = (e: React.ChangeEvent<HTMLInputElement>) => uploadAttachment(e.target.files?.[0], 'image');
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => uploadAttachment(e.target.files?.[0], 'file');

  const handleQuickPointerDown = () => {
    longPressTimer.current = setTimeout(() => setShowQuickPicker(true), 500);
  };
  const handleQuickPointerUp = () => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  };

  const isDesktop = useIsDesktop();
  const composerBar = (
    <div
      className={`${isDesktop ? 'relative' : 'mobile-chat-composer fixed inset-x-0 bottom-0'} w-full shrink-0 border-t border-gray-100 bg-white dark:border-white/[0.06] dark:bg-[#111013]`}
      style={isDesktop
        ? { paddingBottom: '8px' }
        : {
          bottom: 'calc(var(--messages-keyboard-inset, 0px) + 42px - env(safe-area-inset-bottom, 0px))',
          paddingBottom: '8px',
          zIndex: 2147483647,
          isolation: 'isolate',
          transform: 'translateZ(0)',
        }}
    >
      <AnimatePresence>
        {eventDetails && commandQuery !== null && !showSongPicker && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute inset-x-3 bottom-full z-50 mb-2 overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#1c1b1e]"
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-3.5 py-2 dark:border-white/[0.06]">
              <span className="text-[10px] font-black uppercase tracking-[0.16em] text-gray-400 dark:text-white/35">Event commands</span>
              <span className="text-[10px] text-gray-400 dark:text-white/30">Type to filter</span>
            </div>
            {commandOptions.length > 0 ? commandOptions.map(option => (
              <button
                key={option.command}
                type="button"
                disabled={option.disabled}
                onPointerDown={event => event.preventDefault()}
                onClick={() => selectCommand(option.command)}
                className="flex min-h-14 w-full items-center gap-3 border-b border-gray-100 px-3.5 py-2.5 text-left transition-colors last:border-b-0 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.05] dark:hover:bg-white/[0.04]"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  option.command === 'observe'
                    ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300'
                    : option.command === 'song'
                      ? 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300'
                      : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300'
                }`}>
                  {option.command === 'observe' ? <MessageCircle className="h-4 w-4" /> : <Music2 className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[12px] font-bold text-emerald-600 dark:text-emerald-300">/{option.command}</span>
                    <span className="truncate text-[13px] font-bold text-gray-900 dark:text-white">{option.title}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-gray-400 dark:text-white/35">{option.description}</span>
                </span>
              </button>
            )) : (
              <p className="px-4 py-4 text-center text-[12px] text-gray-400 dark:text-white/35">No matching event command</p>
            )}
          </motion.div>
        )}
        {eventDetails && showSongPicker && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute inset-x-3 bottom-full z-50 mb-2 touch-pan-y overflow-y-auto overscroll-contain rounded-2xl border border-gray-200/80 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#1c1b1e]"
            style={{ maxHeight: songPickerMaxHeight, WebkitOverflowScrolling: 'touch' }}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-white px-3.5 py-2.5 dark:border-white/[0.06] dark:bg-[#1c1b1e]">
              <span className="text-[12px] font-bold text-gray-900 dark:text-white">Choose a setlist song</span>
              <button
                type="button"
                onClick={() => setShowSongPicker(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
                aria-label="Close song picker"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {filteredEventSongs.length > 0 ? filteredEventSongs.map((song) => {
              const index = eventDetails.songs.findIndex(item => item.id === song.id);
              return (
              <button
                key={song.id}
                type="button"
                onMouseDown={event => event.preventDefault()}
                onClick={() => selectSong(song)}
                className="flex min-h-14 w-full items-center gap-3 border-b border-gray-100 px-3.5 py-2.5 text-left transition-colors last:border-b-0 hover:bg-gray-50 dark:border-white/[0.05] dark:hover:bg-white/[0.04]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-50 text-[11px] font-black text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-gray-900 dark:text-white">{song.title}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-gray-400 dark:text-white/35">
                    {[song.artist, song.performed_key || song.song_key ? `Key ${song.performed_key || song.song_key}` : null].filter(Boolean).join(' · ') || 'Setlist song'}
                  </span>
                </span>
              </button>
              );
            }) : (
              <p className="px-4 py-6 text-center text-[12px] text-gray-400 dark:text-white/35">No matching song in this setlist</p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {replyTo && replyPreview && (
          <motion.div
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-2 px-4 pt-2.5 pb-0">
              <CornerUpLeft className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              <div className="flex-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-[12px] text-gray-500 dark:text-white/40">
                {replyPreview}
              </div>
              <button onClick={onCancelReply} className="p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-white/60 transition-colors">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {failedAttachment && <div role="alert" className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">Message not sent.<button type="button" className="min-h-11 px-2 font-bold underline" disabled={sending} onClick={() => void sendAttachment(failedAttachment)}>Retry</button><button type="button" className="min-h-11 px-2 underline" onClick={() => { setFailedAttachment(null); retryRef.current = null; writeRecovery(pendingKey, null); }}>Discard</button></div>}
      <div className="relative z-[1] flex items-end gap-2 px-3 py-2.5">
        {/* + attach button */}
        {useApplePicker ? (
          <label className="relative grid size-11 shrink-0 place-items-center rounded-full text-gray-400 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-400/70 has-[:disabled]:opacity-50">
            <Plus aria-hidden="true" className="h-5 w-5" />
            <input
              type="file"
              aria-label="Add an attachment"
              onPointerDown={event => event.preventDefault()}
              onMouseDown={event => event.preventDefault()}
              className="absolute inset-0 h-full w-full opacity-0"
              disabled={uploading || sending || !!failedAttachment}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void uploadAttachment(file, file.type.startsWith('image/') ? 'image' : 'file');
              }}
            />
          </label>
        ) : (
          <div className="relative shrink-0">
            <button
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => setShowAttachMenu(v => !v)}
              disabled={uploading || sending || !!failedAttachment}
              aria-label={showAttachMenu ? 'Close attachment menu' : 'Add an attachment'}
              aria-expanded={showAttachMenu}
              className="flex h-10 w-10 items-center justify-center rounded-full text-gray-400 transition-all hover:bg-gray-100 hover:text-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 disabled:opacity-40 dark:text-white/30 dark:hover:bg-white/[0.06] dark:hover:text-emerald-400"
            >
              <Plus className="h-5 w-5" />
            </button>

            <AnimatePresence>
              {showAttachMenu && (
                <>
                  <motion.div
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    className="fixed inset-0 z-40"
                    onClick={() => setShowAttachMenu(false)}
                  />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.92, y: 6 }}
                    transition={{ duration: 0.13 }}
                    className="absolute bottom-full mb-2 left-0 z-50 bg-white dark:bg-[#1c1c1e] rounded-2xl border border-gray-100 dark:border-white/[0.08] shadow-xl overflow-hidden min-w-[170px]"
                  >
                    <label className="flex items-center gap-3 px-4 py-3 text-[13px] text-gray-700 dark:text-white/70 hover:bg-gray-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer">
                      <ImageIcon className="h-4 w-4 shrink-0" />
                      Photo / Video
                      <input ref={fileRef} type="file" accept="image/*,video/*" onChange={handleImage} className="hidden" disabled={uploading || sending || !!failedAttachment} />
                    </label>
                    <label className="flex items-center gap-3 px-4 py-3 text-[13px] text-gray-700 dark:text-white/70 hover:bg-gray-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer border-t border-gray-100 dark:border-white/[0.06]">
                      <Paperclip className="h-4 w-4 shrink-0" />
                      File
                      <input ref={attachRef} type="file" accept="*/*" onChange={handleFile} className="hidden" disabled={uploading || sending || !!failedAttachment} />
                    </label>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        )}
        <div className="flex-1 min-h-[36px] max-h-[140px] flex items-end rounded-2xl bg-gray-100 dark:bg-white/[0.06] border border-gray-200/80 dark:border-white/[0.06] overflow-hidden">
          {useEditableComposer ? (
            <div className="relative flex-1 self-stretch">
              {text && <ComposerMentionHighlight text={text} profiles={mentionProfiles} />}
              <div
                ref={editableRef}
                contentEditable
                role="textbox"
                aria-label="Message"
                data-placeholder="Message..."
                data-chat-composer="true"
                suppressContentEditableWarning
                onInput={handleEditableInput}
                onFocus={() => window.dispatchEvent(new Event('messages-composer-focus'))}
                onClick={() => {
                  if (showEditableMentionDropdown) computeEditableDropdownPosition();
                }}
                onKeyDown={handleEditableKeyDown}
                onPointerDown={focusEditableComposerWithoutPageScroll}
                className={`chat-editable-input relative z-[1] flex-1 px-3.5 py-2 text-[15px] bg-transparent outline-none leading-relaxed overflow-y-auto whitespace-pre-wrap break-words ${text ? '!text-transparent caret-emerald-500' : 'text-gray-900 dark:text-white is-empty'}`}
                style={{ maxHeight: '132px', minHeight: '40px' }}
              />
            </div>
          ) : (
            <MentionTextarea
              textareaRef={textRef}
              value={text}
              profiles={mentionProfiles}
              onChange={(value) => {
                setSelectedSongs(current => current.filter(song => value.includes(`♪ ${song.title}`)));
                setShowSongPicker(Boolean(getInlineSongShortcut(value)));
                setText(value);
                resizeComposer();
                onTyping(value.trim().length > 0);
              }}
              onFocus={() => window.dispatchEvent(new Event('messages-composer-focus'))}
              onPointerDown={focusComposerWithoutPageScroll}
              onKeyDown={handleComposerKeyDown}
              placeholder="Message…"
              rows={1}
              style={{ resize: 'none', maxHeight: '132px' }}
              className="flex-1 px-3.5 py-2 text-[15px] sm:text-[14px] bg-transparent text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-white/25 outline-none leading-relaxed overflow-y-auto"
              overlayClassName="px-3.5 py-2 text-[15px] leading-relaxed sm:text-[14px]"
            />
          )}
        </div>

        {/* Send / Quick action toggle */}
        <div className="relative shrink-0">
          <AnimatePresence mode="popLayout" initial={false}>
            {text.trim() ? (
              <motion.button
                key="send"
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.4, opacity: 0 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                onMouseDown={e => e.preventDefault()}
                onClick={handleSend}
                disabled={uploading || sending || !!failedAttachment}
                aria-label="Send message"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md shadow-emerald-500/25 transition-colors hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 active:scale-95 disabled:opacity-40"
              >
                <Send className="h-4 w-4" style={{ marginLeft: '1px' }} />
              </motion.button>
            ) : (
              <motion.button
                key="quick"
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.4, opacity: 0 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => { if (!showQuickPicker) void sendAttachment(quickEmoji); }}
                onPointerDown={handleQuickPointerDown}
                onPointerUp={handleQuickPointerUp}
                onPointerLeave={handleQuickPointerUp}
                onContextMenu={e => e.preventDefault()}
                disabled={uploading || sending || !!failedAttachment}
                aria-label={`Send ${quickEmoji}; press and hold for more reactions`}
                className="flex h-10 w-10 select-none items-center justify-center rounded-full bg-gray-100 text-[22px] leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 active:scale-90 disabled:opacity-40 dark:bg-white/[0.06]"
              >
                {quickEmoji}
              </motion.button>
            )}
          </AnimatePresence>

          {/* Long-press picker */}
          <AnimatePresence>
            {showQuickPicker && (
              <>
                <motion.div
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="fixed inset-0 z-40"
                  onClick={() => setShowQuickPicker(false)}
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.88, y: 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.88, y: 6 }}
                  transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute bottom-full right-0 mb-2 z-50 p-1.5 rounded-2xl bg-white dark:bg-[#1c1c1e] border border-gray-100 dark:border-white/[0.08] shadow-xl"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-gray-400 dark:text-white/25 px-1.5 pb-1.5">Quick action</p>
                  <div className="flex gap-0.5">
                    {QUICK_ACTION_OPTIONS.map(e => (
                      <button
                        key={e}
                        onClick={() => { setQuickEmoji(e); localStorage.setItem('msg-quick-action', e); setShowQuickPicker(false); }}
                        className={`w-10 h-10 flex items-center justify-center text-[20px] rounded-xl transition-colors ${
                          e === quickEmoji
                            ? 'bg-emerald-50 dark:bg-emerald-500/10 ring-1 ring-emerald-200 dark:ring-emerald-500/30'
                            : 'hover:bg-gray-100 dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>
      {useEditableComposer && showEditableMentionDropdown && editableMentionProfiles.length > 0 && editableDropdownRect &&
        createPortal(
          <div
            className="fixed z-[2147483647] touch-pan-y overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-2xl ring-1 ring-black/[0.08] dark:bg-[#1c1b1e] dark:ring-white/[0.1]"
            style={{
              bottom: editableDropdownRect.bottom,
              left: editableDropdownRect.left,
              width: editableDropdownRect.width,
              maxHeight: editableDropdownRect.maxHeight,
              touchAction: 'none',
              WebkitUserSelect: 'none',
              userSelect: 'none',
            }}
          >
            {editableMentionProfiles.map((profile, index) => (
              <div
                key={profile.id}
                role="option"
                aria-selected={index === editableMentionActiveIndex}
                onTouchStartCapture={handleEditableMentionTouchStart}
                onTouchEndCapture={event => handleEditableMentionTouchEnd(event, profile)}
                onMouseDownCapture={event => handleEditableMentionMouseDown(event, profile)}
                onClickCapture={event => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors ${
                  index === editableMentionActiveIndex
                    ? 'bg-brand-50 dark:bg-brand-900/20'
                    : 'hover:bg-gray-50 dark:hover:bg-white/[0.04]'
                }`}
              >
                {profile.mentionType === 'everyone' ? (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[15px] font-black text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/10">
                    @
                  </span>
                ) : profile.mentionType === 'event' ? (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-50 text-violet-600 ring-1 ring-violet-100 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/10">
                    <CalendarDays className="h-4 w-4" />
                  </span>
                ) : (
                  <Avatar src={profile.avatar_url} firstName={profile.first_name} lastName={profile.last_name} size="sm" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                    {profile.mentionLabel ?? `${profile.first_name} ${profile.last_name}`}
                  </p>
                  <p className="truncate text-[11px] text-gray-400 dark:text-gray-500">
                    @{profile.mentionHandle ?? `${profile.first_name}_${profile.last_name}`}
                  </p>
                  {profile.mentionDescription && (
                    <p className="truncate text-[11px] text-gray-400 dark:text-gray-500">{profile.mentionDescription}</p>
                  )}
                </div>
              </div>
            ))}
          </div>,
          document.body
        )
      }
    </div>
  );

  if (!isDesktop && typeof document !== 'undefined') {
    return createPortal(composerBar, document.body);
  }

  return composerBar;
}

// ─── Conversation Info Panel ─────────────────────────────────────────────────

function ConvInfoPanel({
  conv, messages, myUserId, onClose, onBack, onScrollToMessage, onConvUpdate,
  onRequestDelete, onDeleteAsCreator, onRenameGroup, onAddMembers, onUpdateGroupPhoto,
  isBlocked, onBlockChange, onReportUser,
}: {
  conv: Conversation;
  messages: ReturnType<typeof import('../hooks/useMessages').useMessages>['messages'];
  myUserId: string;
  onClose: () => void;
  onBack: () => void;
  onScrollToMessage: (id: string) => void;
  onConvUpdate: () => void;
  onRequestDelete: (conversationId: string) => Promise<boolean>;
  onDeleteAsCreator: (conversationId: string) => Promise<boolean>;
  onRenameGroup: (conversationId: string, name: string) => Promise<boolean>;
  onAddMembers: (conversationId: string, memberIds: string[]) => Promise<boolean>;
  onUpdateGroupPhoto: (conversationId: string, photoUrl: string | null) => Promise<boolean>;
  isBlocked: boolean;
  onBlockChange: (blocked: boolean) => void;
  onReportUser: (userId: string, label: string) => void;
}) {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(conv.name || '');
  const [savingName, setSavingName] = useState(false);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [availablePeople, setAvailablePeople] = useState<Array<{ id: string; first_name: string | null; last_name: string | null; nickname: string | null; avatar_url: string | null }>>([]);
  const [loadingAvailablePeople, setLoadingAvailablePeople] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set());
  const [addingMembers, setAddingMembers] = useState(false);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [changingBlock, setChangingBlock] = useState(false);
  const [infoView, setInfoView] = useState<'main' | 'media' | 'files' | 'links'>('main');
  const [searchOpen, setSearchOpen] = useState(false);
  const [leaveGroupConfirm, setLeaveGroupConfirm] = useState(false);
  const [leavingGroup, setLeavingGroup] = useState(false);
  const groupPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const otherMember = conv.type === 'personal' ? conv.members.find(m => m.user_id !== myUserId) : null;
  const p = otherMember?.profile;
  const displayName = p ? getFullName(p) : (conv.name || 'Group Chat');

  const toggleBlock = async () => {
    if (!otherMember || !user || !profile?.org_id || changingBlock) return;
    setChangingBlock(true);
    const query = supabase.from('user_blocks');
    const { error } = isBlocked
      ? await query.delete().eq('org_id', profile.org_id).eq('blocker_id', user.id).eq('blocked_id', otherMember.user_id)
      : await query.insert({ org_id: profile.org_id, blocker_id: user.id, blocked_id: otherMember.user_id });
    setChangingBlock(false);
    if (error) return toast('error', 'Could not change the direct-message block. Please try again.');
    onBlockChange(!isBlocked);
    toast('success', isBlocked ? 'Direct messages unblocked' : 'Direct messages blocked');
  };
  const convAvatarName = getConversationAvatarName(conv, myUserId);
  const sortedMembers = [...conv.members].sort((a, b) => getFullName(a.profile).localeCompare(getFullName(b.profile)));

  const mediaItems = messages.filter(m => parseContent(m.content).type === 'image');
  const fileItems = messages.filter(m => parseContent(m.content).type === 'file');
  const recentMediaItems = mediaItems.slice(-4).reverse();
  const latestFileItem = fileItems[fileItems.length - 1] ?? null;

  const linkRegex = /https?:\/\/[^\s<>"]+/g;
  const linkItems: { url: string; msgId: string }[] = [];
  messages.forEach(m => {
    const c = parseContent(m.content);
    if (c.type === 'text') {
      const found = c.text.match(linkRegex);
      if (found) found.forEach(url => linkItems.push({ url, msgId: m.id }));
    }
  });
  const latestLinkItem = linkItems[linkItems.length - 1] ?? null;

  const searchResults = search.trim()
    ? messages.filter(m => {
        const c = parseContent(m.content);
        return c.type === 'text' && c.text.toLowerCase().includes(search.toLowerCase());
      })
    : [];

  useEffect(() => {
    if (!searchOpen) return;
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen]);

  const handleDeleteChat = async () => {
    if (!user) return;
    setLeaving(true);
    const ok = conv.type === 'personal'
      ? await onRequestDelete(conv.id)
      : await onDeleteAsCreator(conv.id);
    setLeaving(false);
    if (!ok) return;
    if (conv.type === 'personal') {
      setLeaveConfirm(false);
      onClose();
    } else {
      onBack();
      onConvUpdate();
    }
  };

  const isCreator = conv.created_by === myUserId;
  const canDelete = conv.type === 'personal' || isCreator;
  const existingMemberIds = useMemo(() => new Set(conv.members.map(member => member.user_id)), [conv.members]);
  const filteredAvailablePeople = availablePeople.filter(person => {
    const haystack = `${person.nickname || ''} ${person.first_name || ''} ${person.last_name || ''}`.toLowerCase();
    return haystack.includes(memberSearch.toLowerCase());
  });

  const saveGroupName = async () => {
    const nextName = renameValue.trim();
    if (!nextName) return;
    setSavingName(true);
    const ok = await onRenameGroup(conv.id, nextName);
    setSavingName(false);
    if (ok) {
      setRenaming(false);
      onConvUpdate();
    }
  };

  const handleRemoveMember = async (userId: string) => {
    const { error } = await supabase
      .from('conversation_members')
      .delete()
      .eq('conversation_id', conv.id)
      .eq('user_id', userId);
    if (error) {
      toast('error', 'Failed to remove member');
      return;
    }
    onConvUpdate();
    toast('success', 'Member removed');
  };

  const handleLeaveGroup = async () => {
    if (!user) return;
    setLeavingGroup(true);
    const { error } = await supabase
      .from('conversation_members')
      .delete()
      .eq('conversation_id', conv.id)
      .eq('user_id', user.id);
    setLeavingGroup(false);
    if (error) {
      toast('error', 'Failed to leave group');
      return;
    }
    onBack();
    onConvUpdate();
  };

  useEffect(() => {
    if ((conv.type !== 'group' && conv.type !== 'event') || !addMembersOpen) return;
    let cancelled = false;
    setLoadingAvailablePeople(true);

    const fetchPeople = async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, first_name, last_name, nickname, avatar_url')
          .order('first_name');
        if (cancelled) return;
        if (error) {
          setAvailablePeople([]);
          setLoadingAvailablePeople(false);
          toast('error', 'Failed to load people');
          return;
        }
        setAvailablePeople((data || []).filter(person => !existingMemberIds.has(person.id)));
        setLoadingAvailablePeople(false);
      } catch {
        if (!cancelled) { setAvailablePeople([]); setLoadingAvailablePeople(false); }
      }
    };

    fetchPeople();
    return () => { cancelled = true; };
  }, [addMembersOpen, conv.type, conv.event_id, existingMemberIds, toast]);

  const toggleSelectedMember = (memberId: string) => {
    setSelectedMemberIds(prev => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const handleAddMembers = async () => {
    if (selectedMemberIds.size === 0) return;
    setAddingMembers(true);
    const nextIds = [...selectedMemberIds];
    const ok = await onAddMembers(conv.id, nextIds);
    setAddingMembers(false);
    if (!ok) {
      toast('error', 'Failed to add members');
      return;
    }
    setSelectedMemberIds(new Set());
    setMemberSearch('');
    setAddMembersOpen(false);
    onConvUpdate();
    toast('success', `${nextIds.length} member${nextIds.length > 1 ? 's' : ''} added`);
  };

  const handleGroupPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user || conv.type !== 'group') return;
    if (!file.type.startsWith('image/')) {
      toast('error', 'Please select an image');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('error', 'Image must be under 5MB');
      return;
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const safeExt = ext.replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `${user.id}/group-photos/${conv.id}-${Date.now()}.${safeExt}`;
    setUploadingPhoto(true);
    const { error: uploadError } = await supabase.storage.from('chat-attachments').upload(path, file);
    if (uploadError) {
      setUploadingPhoto(false);
      toast('error', uploadError.message || 'Failed to upload group photo');
      return;
    }

    const { data: { publicUrl } } = supabase.storage.from('chat-attachments').getPublicUrl(path);
    const ok = await onUpdateGroupPhoto(conv.id, `${publicUrl}?t=${Date.now()}`);
    setUploadingPhoto(false);
    if (!ok) {
      toast('error', 'Failed to save group photo');
      return;
    }
    onConvUpdate();
    toast('success', 'Group photo updated');
  };

  const handleRemoveGroupPhoto = async () => {
    if (conv.type !== 'group' || !conv.photo_url) return;
    setRemovingPhoto(true);
    const ok = await onUpdateGroupPhoto(conv.id, null);
    setRemovingPhoto(false);
    if (!ok) {
      toast('error', 'Failed to remove group photo');
      return;
    }
    onConvUpdate();
    toast('success', 'Group photo removed');
  };

  return (
    <div className="flex h-full flex-col bg-[#f7f8fa] dark:bg-[#0d0d0f]">
      {/* Header */}
      <div className="relative z-20 flex shrink-0 items-center gap-2 border-b border-gray-200/80 bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+10px)] dark:border-white/[0.06] dark:bg-[#111013] sm:pt-[calc(env(safe-area-inset-top)+12px)] lg:bg-white/96 lg:pt-4 lg:backdrop-blur-xl dark:lg:bg-[#111013]/96">
        <button
          onClick={() => {
            if (infoView !== 'main') {
              setInfoView('main');
              return;
            }
            onClose();
          }}
          className="h-8 w-8 flex items-center justify-center rounded-full text-gray-500 dark:text-white/40 hover:bg-gray-100 dark:hover:bg-white/[0.07] transition-colors"
        >
          <ArrowLeft style={{ width: '18px', height: '18px' }} />
        </button>
        <h2 className="text-[15px] font-extrabold text-gray-950 dark:text-white">
          {infoView === 'main' ? 'Chat Info' : infoView === 'media' ? 'Media' : infoView === 'files' ? 'Files' : 'Links'}
        </h2>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        {infoView === 'media' && (
          <div className="mx-4 mt-4 mb-6 rounded-2xl bg-white dark:bg-[#111013] border border-gray-100 dark:border-white/[0.06] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-white/[0.06]">
              <span className="text-[13px] font-semibold text-gray-900 dark:text-white">All Media</span>
              <span className="text-[12px] text-gray-400 dark:text-white/30">{mediaItems.length}</span>
            </div>
            {mediaItems.length === 0 ? (
              <p className="text-center text-[12px] text-gray-400 dark:text-white/25 py-5">No photos yet</p>
            ) : (
              <div className="grid grid-cols-3 gap-0.5 p-0.5">
                {mediaItems.map(m => {
                  const c = parseContent(m.content) as { type: 'image'; url: string };
                  return (
                    <button
                      key={m.id}
                      onClick={() => { onScrollToMessage(m.id); onClose(); }}
                      className="aspect-square overflow-hidden"
                    >
                      <img src={c.url} alt="media" className="h-full w-full object-cover hover:opacity-90 transition-opacity" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {infoView === 'files' && (
          <div className="mx-4 mt-4 mb-6 rounded-2xl bg-white dark:bg-[#111013] border border-gray-100 dark:border-white/[0.06] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-white/[0.06]">
              <span className="text-[13px] font-semibold text-gray-900 dark:text-white">All Files</span>
              <span className="text-[12px] text-gray-400 dark:text-white/30">{fileItems.length}</span>
            </div>
            {fileItems.length === 0 ? (
              <p className="text-center text-[12px] text-gray-400 dark:text-white/25 py-5">No files yet</p>
            ) : (
              <div className="divide-y divide-gray-50 dark:divide-white/[0.04]">
                {fileItems.map(m => {
                  const c = parseContent(m.content) as { type: 'file'; url: string; name: string; size: number };
                  return (
                    <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                      <FileText className="h-8 w-8 shrink-0 text-gray-400 dark:text-white/30" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-gray-800 dark:text-white/80 truncate">{c.name}</p>
                        <p className="text-[11px] text-gray-400 dark:text-white/30">{c.size > 0 ? `${(c.size / 1024).toFixed(0)} KB` : 'File'}</p>
                      </div>
                      <a
                        href={c.url}
                        download={c.name}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={event => {
                          if (!usesNativeAndroidFiles()) return;
                          event.preventDefault();
                          void runAttachmentAction('save', c, toast);
                        }}
                        className="shrink-0 p-1.5 rounded-full text-gray-400 hover:text-emerald-500 hover:bg-gray-100 dark:hover:bg-white/[0.06] transition-colors"
                      >
                        <Download className="h-4 w-4" />
                      </a>
                      {usesNativeAndroidFiles() && (
                        <button type="button" title="Share" aria-label={`Share ${c.name}`} onClick={() => void runAttachmentAction('share', c, toast)} className="shrink-0 p-1.5 rounded-full text-gray-400 hover:text-emerald-500 hover:bg-gray-100 dark:hover:bg-white/[0.06] transition-colors">
                          <Share2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {infoView === 'links' && (
          <div className="mx-4 mt-4 mb-6 rounded-2xl bg-white dark:bg-[#111013] border border-gray-100 dark:border-white/[0.06] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-white/[0.06]">
              <span className="text-[13px] font-semibold text-gray-900 dark:text-white">All Links</span>
              <span className="text-[12px] text-gray-400 dark:text-white/30">{linkItems.length}</span>
            </div>
            {linkItems.length === 0 ? (
              <p className="text-center text-[12px] text-gray-400 dark:text-white/25 py-5">No links yet</p>
            ) : (
              <div className="divide-y divide-gray-50 dark:divide-white/[0.04]">
                {linkItems.map(({ url, msgId }, i) => (
                  <div key={`${msgId}-${i}`} className="flex items-center gap-3 px-4 py-3">
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 text-[12px] text-emerald-600 dark:text-emerald-400 truncate hover:underline"
                    >
                      {url}
                    </a>
                    <button
                      onClick={() => { onScrollToMessage(msgId); onClose(); }}
                      className="shrink-0 text-[11px] font-semibold text-gray-400 dark:text-white/30 hover:text-gray-600 dark:hover:text-white/50 transition-colors whitespace-nowrap"
                    >
                      View
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {infoView === 'main' && (
          <div className="mx-auto w-full max-w-[700px] space-y-3 px-4 py-5 sm:py-6">
        {/* Profile card */}
        <section className="flex flex-col items-center px-4 pb-2 pt-1 text-center">
          {getConversationAvatarSrc(conv, myUserId) ? (
            <img src={getConversationAvatarSrc(conv, myUserId)} alt={displayName} className="mb-3 h-20 w-20 rounded-full object-cover ring-4 ring-white shadow-sm dark:ring-white/[0.08]" />
          ) : (
            <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-3xl font-bold text-emerald-700 ring-4 ring-white shadow-sm dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-white/[0.08]">
              {(convAvatarName.firstName[0] || displayName[0] || '?').toUpperCase()}
            </div>
          )}
          <p className="text-[18px] font-extrabold tracking-[-0.01em] text-gray-950 dark:text-white">{displayName}</p>
          {(conv.type === 'group' || conv.type === 'event') && (
            <p className="mt-0.5 text-[12px] font-medium text-gray-400 dark:text-white/35">
              {conv.members.length} {conv.members.length === 1 ? 'member' : 'members'}
            </p>
          )}
          {conv.type === 'group' && (
            <>
              <input
                ref={groupPhotoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleGroupPhotoUpload}
              />
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={() => groupPhotoInputRef.current?.click()}
                  disabled={uploadingPhoto || removingPhoto}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 text-[12px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-45 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/15"
                >
                  <Camera className="h-3.5 w-3.5" />
                  {uploadingPhoto ? 'Uploading…' : conv.photo_url ? 'Change Photo' : 'Add Photo'}
                </button>
                {conv.photo_url && (
                  <button
                    onClick={handleRemoveGroupPhoto}
                    disabled={uploadingPhoto || removingPhoto}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-red-50 px-3.5 text-[12px] font-bold text-red-600 transition-colors hover:bg-red-100 disabled:opacity-45 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {removingPhoto ? 'Removing…' : 'Remove Photo'}
                  </button>
                )}
              </div>
            </>
          )}
          <div className="mt-4 flex items-start justify-center gap-7">
            <button
              type="button"
              onClick={onClose}
              className="group flex min-w-14 flex-col items-center gap-1.5 text-[11px] font-semibold text-gray-600 dark:text-white/55"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-emerald-600 shadow-sm transition-colors group-hover:border-emerald-200 group-hover:bg-emerald-50 dark:border-white/[0.1] dark:bg-[#171719] dark:text-emerald-400 dark:group-hover:bg-emerald-500/10">
                <MessageCircle className="h-[19px] w-[19px]" />
              </span>
              Message
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="group flex min-w-14 flex-col items-center gap-1.5 text-[11px] font-semibold text-gray-600 dark:text-white/55"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-emerald-600 shadow-sm transition-colors group-hover:border-emerald-200 group-hover:bg-emerald-50 dark:border-white/[0.1] dark:bg-[#171719] dark:text-emerald-400 dark:group-hover:bg-emerald-500/10">
                <Search className="h-[19px] w-[19px]" />
              </span>
              Search
            </button>
          </div>
        </section>

        {conv.type === 'group' && (
          <section className="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-white/[0.07] dark:bg-[#151517]">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-gray-500 dark:text-white/35">Group name</p>
                {!renaming && (
                  <p className="mt-0.5 text-[14px] font-bold text-gray-900 dark:text-white truncate">{conv.name || 'Group Chat'}</p>
                )}
              </div>
              {!renaming && (
                <button
                  onClick={() => { setRenameValue(conv.name || ''); setRenaming(true); }}
                  className="shrink-0 h-8 px-3 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-[12px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/15 transition-colors"
                >
                  Rename
                </button>
              )}
            </div>
            {renaming && (
              <div className="mt-3 flex items-center gap-2">
                <input
                  value={renameValue}
                  onChange={e => setRenameValue(e.target.value)}
                  maxLength={80}
                  autoFocus
                  className="min-w-0 flex-1 h-10 rounded-xl bg-gray-100 dark:bg-white/[0.06] px-3 text-[13px] font-semibold text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-white/25 outline-none"
                  placeholder="Group name"
                />
                <button
                  onClick={() => setRenaming(false)}
                  className="h-10 w-10 rounded-xl border border-gray-200 dark:border-white/[0.08] text-gray-400 dark:text-white/35 flex items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
                <button
                  onClick={saveGroupName}
                  disabled={savingName || !renameValue.trim()}
                  className="h-10 w-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center disabled:opacity-45"
                >
                  <Check className="h-4 w-4" />
                </button>
              </div>
            )}
          </section>
        )}

        {(conv.type === 'group' || conv.type === 'event') && (
          <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-white/[0.07] dark:bg-[#151517]">
            <button aria-haspopup="dialog"
              onClick={() => setShowMembersModal(true)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 dark:hover:bg-white/[0.03]"
            >
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-gray-900 dark:text-white">Members</p>
                <p className="text-[11px] text-gray-400 dark:text-white/30">{conv.members.length} in this group</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-gray-300 dark:text-white/20" />
            </button>
          </section>
        )}

        {/* Search card */}
        {searchOpen && (
        <section className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-emerald-400/20 dark:bg-[#151517]">
          <div className="flex items-center gap-2 px-4 py-3">
            <Search className="h-3.5 w-3.5 text-gray-400 dark:text-white/30 shrink-0" />
            <input
              ref={searchInputRef}
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search in chat…"
              className="flex-1 text-[13px] bg-transparent text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-white/25 outline-none"
            />
            {search && (
              <button onClick={() => setSearch('')} className="text-gray-400 hover:text-gray-600 dark:hover:text-white/50 transition-colors">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              aria-label="Close conversation search"
              onClick={() => { setSearch(''); setSearchOpen(false); }}
              className="ml-1 flex h-7 w-7 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/[0.07] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {!search ? (
            <p className="text-center text-[12px] text-gray-400 dark:text-white/25 py-4">Type to search messages</p>
          ) : searchResults.length === 0 ? (
            <p className="text-center text-[12px] text-gray-400 dark:text-white/25 py-4">No results found</p>
          ) : (
            <div className="divide-y divide-gray-50 dark:divide-white/[0.04]">
              {searchResults.map(m => {
                const c = parseContent(m.content) as { type: 'text'; text: string };
                const idx = c.text.toLowerCase().indexOf(search.toLowerCase());
                const preview = c.text.length > 80 ? c.text.slice(Math.max(0, idx - 15), idx + 60) + '…' : c.text;
                return (
                  <button
                    key={m.id}
                    onClick={() => { onScrollToMessage(m.id); onClose(); }}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <div className="flex items-center justify-between mb-0.5">
                      <p className="text-[12px] font-semibold text-gray-700 dark:text-white/70">{getSenderName(m.sender)}</p>
                      <p className="text-[10px] text-gray-300 dark:text-white/20">{formatMsgTime(m.created_at)}</p>
                    </div>
                    <p className="text-[12px] text-gray-500 dark:text-white/40 leading-snug">{preview}</p>
                  </button>
                );
              })}
            </div>
          )}
        </section>
        )}

        {/* Media card */}
        <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-white/[0.07] dark:bg-[#151517]">
          <button type="button" onClick={() => setInfoView('media')} className="flex w-full items-center justify-between text-left">
            <span className="flex items-center gap-2 text-[13px] font-bold text-gray-900 dark:text-white">
              <ImageIcon className="h-4 w-4 text-gray-500 dark:text-white/45" /> Media
            </span>
            <span className="flex items-center gap-1 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
              View All ({mediaItems.length}) <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </button>
          {mediaItems.length === 0 ? (
            <div className="flex flex-col items-center py-5 text-center">
              <ImageIcon className="h-7 w-7 text-gray-300 dark:text-white/20" />
              <p className="mt-2 text-[12px] font-semibold text-gray-500 dark:text-white/45">No media yet</p>
              <p className="mt-0.5 text-[11px] text-gray-400 dark:text-white/30">Shared photos will appear here.</p>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {recentMediaItems.map(item => {
                const media = parseContent(item.content) as { type: 'image'; url: string };
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => { onScrollToMessage(item.id); onClose(); }}
                    className="relative h-20 w-20 overflow-hidden rounded-xl bg-gray-100 ring-1 ring-black/[0.04] transition-opacity hover:opacity-90 dark:bg-white/[0.04] dark:ring-white/[0.06] sm:h-24 sm:w-24"
                  >
                    <span className="absolute inset-0 flex items-center justify-center text-gray-300 dark:text-white/20" aria-hidden="true">
                      <ImageIcon className="h-6 w-6" />
                    </span>
                    <img
                      src={media.url}
                      alt="Shared media"
                      onError={event => { event.currentTarget.style.display = 'none'; }}
                      className="relative z-[1] h-full w-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Files card */}
        <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-white/[0.07] dark:bg-[#151517]">
          <button type="button" onClick={() => setInfoView('files')} className="flex w-full items-center justify-between text-left">
            <span className="flex items-center gap-2 text-[13px] font-bold text-gray-900 dark:text-white">
              <FileText className="h-4 w-4 text-gray-500 dark:text-white/45" /> Files
            </span>
            <span className="flex items-center gap-1 text-[12px] font-medium text-gray-400 dark:text-white/35">
              {fileItems.length} <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </button>
          {fileItems.length === 0 ? (
            <div className="flex flex-col items-center py-5 text-center">
              <FileText className="h-7 w-7 text-gray-300 dark:text-white/20" />
              <p className="mt-2 text-[12px] font-semibold text-gray-500 dark:text-white/45">No files yet</p>
              <p className="mt-0.5 text-[11px] text-gray-400 dark:text-white/30">Shared files will appear here.</p>
            </div>
          ) : (
            <div className="mt-3 rounded-xl bg-gray-50 p-3 dark:bg-white/[0.035]">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-gray-500 shadow-sm dark:bg-white/[0.06] dark:text-white/45">
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-gray-900 dark:text-white">
                    {latestFileItem ? (parseContent(latestFileItem.content) as { type: 'file'; name: string }).name : 'Latest file'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-gray-400 dark:text-white/30">
                    {latestFileItem ? formatMsgTime(latestFileItem.created_at) : ''}
                  </p>
                </div>
                <button
                  onClick={() => setInfoView('files')}
                  className="shrink-0 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400"
                >
                  View
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Links card */}
        <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-white/[0.07] dark:bg-[#151517]">
          <button type="button" onClick={() => setInfoView('links')} className="flex w-full items-center justify-between text-left">
            <span className="flex items-center gap-2 text-[13px] font-bold text-gray-900 dark:text-white">
              <ExternalLink className="h-4 w-4 text-gray-500 dark:text-white/45" /> Links
            </span>
            <span className="flex items-center gap-1 text-[12px] font-medium text-gray-400 dark:text-white/35">
              {linkItems.length} <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </button>
          {linkItems.length === 0 ? (
            <div className="flex flex-col items-center py-5 text-center">
              <ExternalLink className="h-7 w-7 text-gray-300 dark:text-white/20" />
              <p className="mt-2 text-[12px] font-semibold text-gray-500 dark:text-white/45">No links yet</p>
              <p className="mt-0.5 text-[11px] text-gray-400 dark:text-white/30">Shared links will appear here.</p>
            </div>
          ) : (
            <div className="mt-3 rounded-xl bg-gray-50 p-3 dark:bg-white/[0.035]">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-gray-500 shadow-sm dark:bg-white/[0.06] dark:text-white/45">
                  <ExternalLink className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <a
                    href={latestLinkItem?.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-[12px] text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    {latestLinkItem?.url}
                  </a>
                  <p className="mt-0.5 text-[11px] text-gray-400 dark:text-white/30">Latest link</p>
                </div>
                <button
                  onClick={() => setInfoView('links')}
                  className="shrink-0 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400"
                >
                  View
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Leave / Delete card */}
        <div className="space-y-2 pb-6 pt-2">

          {conv.type === 'personal' && otherMember && (
            <>
              <button type="button" onClick={() => onReportUser(otherMember.user_id, displayName)} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-white text-[13px] font-semibold text-amber-700 transition-colors hover:bg-amber-50 dark:border-amber-500/20 dark:bg-[#151517] dark:text-amber-300 dark:hover:bg-amber-500/[0.08]">
                <Flag className="h-4 w-4" /> Report Person
              </button>
              <button type="button" onClick={() => void toggleBlock()} disabled={changingBlock} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white text-[13px] font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:bg-[#151517] dark:text-white/80 dark:hover:bg-white/[0.04]">
                <UserX className="h-4 w-4" /> {changingBlock ? 'Working…' : isBlocked ? 'Unblock Direct Messages' : 'Block Direct Messages'}
              </button>
              <p className="px-3 text-center text-[10px] leading-relaxed text-gray-400 dark:text-white/35">Blocking stops one-to-one messages. Group chats and church updates remain available.</p>
            </>
          )}

          {/* Leave Group — group/event chats, all members */}
          {(conv.type === 'group' || conv.type === 'event') && !leaveGroupConfirm && !leaveConfirm && (
            <button
              onClick={() => setLeaveGroupConfirm(true)}
              disabled={leavingGroup}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-white text-[13px] font-semibold text-amber-600 transition-colors hover:bg-amber-50 disabled:opacity-45 dark:border-amber-500/20 dark:bg-[#151517] dark:text-amber-400 dark:hover:bg-amber-950/20"
            >
              <LogOut className="h-4 w-4" />
              Leave Group
            </button>
          )}

          {/* Leave Group confirmation */}
          {leaveGroupConfirm && (
            <div className="rounded-2xl bg-white dark:bg-[#111013] border border-gray-100 dark:border-white/[0.06] p-4 space-y-3">
              <p className="text-center text-[13px] text-gray-500 dark:text-white/40">
                Leave this group chat? You can be added back by a member.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setLeaveGroupConfirm(false)}
                  className="flex-1 h-10 rounded-xl border border-gray-200 dark:border-white/[0.08] text-[13px] font-semibold text-gray-600 dark:text-white/50 hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleLeaveGroup}
                  disabled={leavingGroup}
                  className="flex-1 h-10 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[13px] font-semibold disabled:opacity-40 transition-colors"
                >
                  {leavingGroup ? 'Leaving…' : 'Yes, Leave'}
                </button>
              </div>
            </div>
          )}

          {/* Delete Chat — personal chats or group creators */}
          {canDelete && !leaveConfirm && !leaveGroupConfirm && (
            <button
              onClick={() => setLeaveConfirm(true)}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white text-[13px] font-semibold text-red-500 transition-colors hover:bg-red-50 dark:border-red-500/20 dark:bg-[#151517] dark:hover:bg-red-950/20"
            >
              <Trash2 className="h-4 w-4" />
              Delete Chat
            </button>
          )}

          {/* Delete confirmation */}
          {leaveConfirm && (
            <div className="rounded-2xl bg-white dark:bg-[#111013] border border-gray-100 dark:border-white/[0.06] p-4 space-y-3">
              <p className="text-center text-[13px] text-gray-500 dark:text-white/40">
                {conv.type === 'personal'
                  ? 'Send a delete request? The chat will be removed for both sides after the other person confirms.'
                  : 'Delete this chat for everyone? This cannot be undone.'}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setLeaveConfirm(false)}
                  className="flex-1 h-10 rounded-xl border border-gray-200 dark:border-white/[0.08] text-[13px] font-semibold text-gray-600 dark:text-white/50 hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteChat}
                  disabled={leaving}
                  className="flex-1 h-10 rounded-xl bg-red-500 hover:bg-red-600 text-white text-[13px] font-semibold disabled:opacity-40 transition-colors"
                >
                  {leaving ? 'Working…' : conv.type === 'personal' ? 'Send Request' : 'Yes, Delete'}
                </button>
              </div>
            </div>
          )}
        </div>
          </div>
        )}
      </div>

      {(conv.type === 'group' || conv.type === 'event') && (
        <Modal
          open={showMembersModal}
          onClose={() => { setShowMembersModal(false); setAddMembersOpen(false); setSelectedMemberIds(new Set()); setMemberSearch(''); }}
          title="Members"
          size="md"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[14px] font-semibold text-gray-900 dark:text-white">{conv.name || 'Group Chat'}</p>
                <p className="text-[12px] text-gray-400 dark:text-white/30">{conv.members.length} members</p>
              </div>
              <button
                onClick={() => setAddMembersOpen(prev => !prev)}
                className="shrink-0 h-9 px-3 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-[12px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/15 transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <UserPlus className="h-3.5 w-3.5" />
                  Add Member
                </span>
              </button>
            </div>

            {addMembersOpen && (
              <div className="rounded-2xl border border-gray-100 dark:border-white/[0.06] p-3">
                <div className="flex items-center gap-2 rounded-xl bg-gray-100 dark:bg-white/[0.06] px-3">
                  <Search className="h-3.5 w-3.5 text-gray-400 dark:text-white/30 shrink-0" />
                  <input
                    value={memberSearch}
                    onChange={e => setMemberSearch(e.target.value)}
                    placeholder="Search people to add..."
                    className="flex-1 h-10 bg-transparent text-[13px] text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-white/25 outline-none"
                  />
                </div>
                <div className="mt-3 max-h-56 overflow-y-auto rounded-xl border border-gray-100 dark:border-white/[0.06]">
                  {loadingAvailablePeople ? (
                    <p className="py-4 text-center text-[12px] text-gray-400 dark:text-white/25">Loading people…</p>
                  ) : filteredAvailablePeople.length === 0 ? (
                    <p className="py-4 text-center text-[12px] text-gray-400 dark:text-white/25">No more people available</p>
                  ) : (
                    filteredAvailablePeople.map(person => (
                      <button
                        key={person.id}
                        onClick={() => toggleSelectedMember(person.id)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors"
                      >
                        <Avatar src={person.avatar_url ?? undefined} firstName={person.first_name || '?'} lastName={person.last_name ?? undefined} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-gray-900 dark:text-white">{getFullName(person)}</p>
                          {person.nickname && (
                            <p className="truncate text-[11px] text-gray-400 dark:text-white/30">{person.nickname}</p>
                          )}
                        </div>
                        <span className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                          selectedMemberIds.has(person.id)
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'border-gray-300 dark:border-white/20 text-transparent'
                        }`}>
                          <Check className="h-3 w-3" />
                        </span>
                      </button>
                    ))
                  )}
                </div>
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => { setAddMembersOpen(false); setSelectedMemberIds(new Set()); setMemberSearch(''); }}
                    className="flex-1 h-10 rounded-xl border border-gray-200 dark:border-white/[0.08] text-[13px] font-semibold text-gray-600 dark:text-white/50 hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleAddMembers}
                    disabled={addingMembers || selectedMemberIds.size === 0}
                    className="flex-1 h-10 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-[13px] font-semibold disabled:opacity-40 transition-colors"
                  >
                    {addingMembers ? 'Adding…' : `Add ${selectedMemberIds.size > 0 ? `(${selectedMemberIds.size})` : ''}`}
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-gray-100 dark:border-white/[0.06]">
              <div className="divide-y divide-gray-50 dark:divide-white/[0.04]">
                {sortedMembers.map(member => {
                  const name = getFullName(member.profile);
                  const isYou = member.user_id === myUserId;
                  const isOwner = member.user_id === conv.created_by;
                  return (
                    <div key={member.user_id} className="flex items-center gap-3 px-4 py-3">
                      <Avatar src={member.profile?.avatar_url ?? undefined} firstName={member.profile?.first_name || '?'} lastName={member.profile?.last_name ?? undefined} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-gray-900 dark:text-white">{name}</p>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-gray-400 dark:text-white/30">
                          {isYou && <span>You</span>}
                          {isOwner && <span>Creator</span>}
                          {!isYou && !isOwner && member.profile?.nickname && <span>{member.profile.nickname}</span>}
                        </div>
                      </div>
                      {!isYou && (
                        <button
                          onClick={() => handleRemoveMember(member.user_id)}
                          className="shrink-0 p-1.5 rounded-lg text-gray-300 dark:text-white/20 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                          title="Remove member"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ReactionDetailsSheet({
  message,
  members,
  myUserId,
  onClose,
  onToggleReaction,
}: {
  message: Message;
  members: Conversation['members'];
  myUserId: string;
  onClose: () => void;
  onToggleReaction: (messageId: string, emoji: string) => void | Promise<unknown>;
}) {
  const reactions = message.reactions;

  const reactionCounts = reactions.reduce((acc, reaction) => {
    acc[reaction.emoji] = (acc[reaction.emoji] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  const reactionsByUser = Object.values(reactions.reduce((acc, reaction) => {
    const current = acc[reaction.user_id] || { userId: reaction.user_id, emojis: [] as string[] };
    if (!current.emojis.includes(reaction.emoji)) current.emojis.push(reaction.emoji);
    acc[reaction.user_id] = current;
    return acc;
  }, {} as Record<string, { userId: string; emojis: string[] }>));

  const getMember = (userId: string) => members.find(member => member.user_id === userId);

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-black/30 px-4 py-[max(1rem,env(safe-area-inset-top))] dark:bg-black/60"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <GlassMotionPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="message-reactions-title"
        onClick={event => event.stopPropagation()}
        className="flex max-h-[min(72dvh,34rem)] w-full max-w-sm flex-col overflow-hidden rounded-[24px] border border-black/[0.06] bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#1c1b1f]"
      >
          <div className="flex shrink-0 items-center justify-between border-b border-black/[0.06] px-5 py-3.5 dark:border-white/[0.07]">
            <div>
              <h3 id="message-reactions-title" className="text-[15px] font-extrabold text-gray-950 dark:text-white">Reactions</h3>
              <p className="mt-0.5 text-[12px] text-gray-400 dark:text-white/35">
                {reactions.length} {reactions.length === 1 ? 'reaction' : 'reactions'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {Object.entries(reactionCounts).map(([emoji, count]) => (
                <span key={emoji} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[12px] font-bold text-gray-700 dark:bg-white/[0.07] dark:text-white/80">
                  <span>{emoji}</span>
                  <span>{count}</span>
                </span>
              ))}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close reactions"
                className="ml-0.5 flex h-9 w-9 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 dark:text-white/40 dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto py-1.5">
            {reactionsByUser.map((reactionGroup) => {
              const member = getMember(reactionGroup.userId);
              const isMine = reactionGroup.userId === myUserId;
              const displayName = isMine ? 'You' : getFullName(member?.profile, 'Unknown member');
              const avatarProfile = member?.profile;

              return (
                <div
                  key={reactionGroup.userId}
                  data-app-nonselect="true"
                  className="flex w-full items-center gap-2.5 px-5 py-2 text-left"
                >
                  <Avatar
                    src={avatarProfile?.avatar_url ?? undefined}
                    firstName={avatarProfile?.first_name || (isMine ? 'Y' : '?')}
                    lastName={avatarProfile?.last_name ?? undefined}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-bold text-gray-900 dark:text-white">{displayName}</p>
                    {isMine && (
                      <p className="mt-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-300">Tap a reaction to remove it</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {reactionGroup.emojis.map(emoji => isMine ? (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => void onToggleReaction(message.id, emoji)}
                        aria-label={`Remove ${emoji} reaction`}
                        className="flex h-9 min-w-9 items-center justify-center rounded-full bg-emerald-50 px-2.5 text-[19px] ring-1 ring-emerald-200 transition-transform hover:scale-105 active:scale-90 dark:bg-emerald-500/[0.12] dark:ring-emerald-400/25"
                      >
                        {emoji}
                      </button>
                    ) : (
                      <span key={emoji} className="flex h-9 min-w-9 items-center justify-center rounded-full bg-gray-100 px-2.5 text-[19px] dark:bg-white/[0.07]" aria-label={`${emoji} reaction`}>
                        {emoji}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
      </GlassMotionPanel>
    </motion.div>
    ,
    document.body,
  );
}

function SeenDetailsSheet({
  message,
  seers,
  members,
  myUserId,
  onClose,
}: {
  message: Message;
  seers: Array<{ userId: string; readAt: string }>;
  members: Conversation['members'];
  myUserId: string;
  onClose: () => void;
}) {
  const getMember = (userId: string) => members.find(member => member.user_id === userId);
  const sortedSeers = [...seers].sort((a, b) => new Date(b.readAt).getTime() - new Date(a.readAt).getTime());

  const formatSeenDateTime = (iso: string) => {
    const date = new Date(iso);
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${formatMsgTime(iso)}`;
  };

  return (
    <motion.div
      className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-black/45 px-4 py-[max(1rem,env(safe-area-inset-top))] dark:bg-black/70"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <GlassMotionPanel role="dialog" aria-modal="true" aria-label="Seen by"
        onClick={event => event.stopPropagation()}
        className="max-h-[min(70dvh,32rem)] w-full max-w-sm overflow-hidden rounded-[28px] border border-black/[0.06] bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#1c1b1f]"
      >
        <div className="flex items-center justify-between border-b border-black/[0.06] px-5 py-3.5 dark:border-white/[0.07]">
          <div>
            <h3 className="text-[15px] font-extrabold text-gray-950 dark:text-white">Seen by</h3>
            <p className="mt-0.5 text-[12px] text-gray-400 dark:text-white/35">
              {sortedSeers.length} {sortedSeers.length === 1 ? 'person' : 'people'}
            </p>
          </div>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-bold text-gray-500 dark:bg-white/[0.07] dark:text-white/50">
            {formatMsgTime(message.created_at)}
          </span>
        </div>

        <div className="max-h-[52dvh] overflow-y-auto py-1.5">
          {sortedSeers.map(seer => {
            const member = getMember(seer.userId);
            const isMe = seer.userId === myUserId;
            const displayName = isMe ? 'You' : getFullName(member?.profile, 'Unknown member');

            return (
              <div key={seer.userId} className="flex w-full items-center gap-2.5 px-5 py-2.5">
                <Avatar
                  src={member?.profile?.avatar_url ?? undefined}
                  firstName={member?.profile?.first_name || (isMe ? 'Y' : '?')}
                  lastName={member?.profile?.last_name ?? undefined}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-bold text-gray-900 dark:text-white">{displayName}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-gray-400 dark:text-white/35">
                    Seen {formatSeenDateTime(seer.readAt)}
                  </p>
                </div>
                <Check className="h-4 w-4 text-emerald-500" />
              </div>
            );
          })}
        </div>
      </GlassMotionPanel>
    </motion.div>
  );
}

// ─── Chat Window ─────────────────────────────────────────────────────────────

type EventDiscussionDetails = {
  id: string;
  title: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  event_type: string | null;
  songs: Array<{ id: string; title: string; artist: string | null; performed_key: string | null; song_key: string | null; youtube_url: string | null }>;
};

type EventSetlistSongRow = {
  id: string;
  position: number | null;
  performed_key: string | null;
  youtube_url: string | null;
  songs: {
    id: string;
    title: string;
    artist: string | null;
    song_key: string | null;
    youtube_url: string | null;
  } | null;
};

type EventSetlistRow = {
  id: string;
  setlist_songs: EventSetlistSongRow[] | null;
};

function mapEventSongs(setlist: unknown, fallbackTitle: string): EventDiscussionDetails['songs'] {
  const setlistRow = setlist as EventSetlistRow | null;
  return [...(setlistRow?.setlist_songs ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map(item => ({
      id: item.songs?.id ?? item.id,
      title: item.songs?.title ?? fallbackTitle,
      artist: item.songs?.artist ?? null,
      performed_key: item.performed_key ?? null,
      song_key: item.songs?.song_key ?? null,
      youtube_url: item.youtube_url || item.songs?.youtube_url || null,
    }));
}

function EventDiscussionCard({ eventId, onOpen, onDetailsLoaded }: {
  eventId: string;
  onOpen: () => void;
  onDetailsLoaded: (details: EventDiscussionDetails) => void;
}) {
  const [details, setDetails] = useState<EventDiscussionDetails | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data: event } = await supabase
        .from('events')
        .select('id, title, event_date, start_time, end_time, event_type')
        .eq('id', eventId)
        .maybeSingle();
      const { data: setlist } = await supabase
        .from('setlists')
        .select('id, setlist_songs(id, position, performed_key, youtube_url, songs(id, title, artist, song_key, youtube_url))')
        .eq('event_id', eventId)
        .maybeSingle();
      if (cancelled || !event) return;
      const songs = mapEventSongs(setlist, 'Untitled song');
      const nextDetails = { ...(event as EventDiscussionDetails), songs };
      setDetails(nextDetails);
      onDetailsLoaded(nextDetails);
    };
    load();
    return () => { cancelled = true; };
  }, [eventId, onDetailsLoaded]);

  if (!details) return null;

  return (
    <div className="hidden shrink-0 border-b border-emerald-100 bg-emerald-50/70 px-4 py-3 dark:border-emerald-500/10 dark:bg-emerald-500/[0.06] lg:block">
      <button
        onClick={onOpen}
        className="w-full text-left rounded-2xl bg-white dark:bg-[#161619] border border-emerald-100 dark:border-emerald-500/15 px-3.5 py-3 shadow-sm shadow-emerald-900/5"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 h-9 w-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
            <CalendarDays className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-bold text-gray-900 dark:text-white truncate">{details.title}</span>
            <span className="block text-[11px] text-gray-500 dark:text-white/40 mt-0.5">
              {new Date(details.event_date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
              {details.event_type ? ` · ${details.event_type}` : ''}
            </span>
            <span className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Music2 className="h-3.5 w-3.5" />
              {details.songs.length > 0 ? `${details.songs.length} songs` : 'No songs added yet'}
            </span>
            {details.songs.length > 0 && (
              <span className="mt-1.5 block text-[11px] text-gray-500 dark:text-white/45 truncate">
                {details.songs.slice(0, 4).map(song => song.title).join(' · ')}
                {details.songs.length > 4 ? ` · +${details.songs.length - 4} more` : ''}
              </span>
            )}
          </span>
          <ChevronRight className="h-4 w-4 text-gray-300 dark:text-white/20 mt-2 shrink-0" />
        </div>
      </button>
    </div>
  );
}

type EventPanelData = {
  id: string;
  title: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  event_type: string | null;
  description: string | null;
  songs: Array<{ id: string; title: string; artist: string | null; performed_key: string | null; song_key: string | null; youtube_url: string | null }>;
};

function EventDetailPanel({ eventId, onClose, onViewFullEvent, mode = 'event', focusedSongId }: {
  eventId: string;
  onClose: () => void;
  onViewFullEvent: () => void;
  mode?: 'event' | 'setlist';
  focusedSongId?: string | null;
}) {
  const [data, setData] = useState<EventPanelData | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [{ data: event }, { data: setlist }] = await Promise.all([
        supabase.from('events').select('id, title, event_date, start_time, end_time, event_type, description').eq('id', eventId).maybeSingle(),
        supabase.from('setlists').select('id, setlist_songs(id, position, performed_key, youtube_url, songs(id, title, artist, song_key, youtube_url))').eq('event_id', eventId).maybeSingle(),
      ]);
      if (cancelled || !event) return;
      const songs = mapEventSongs(setlist, 'Untitled');
      setData({ ...(event as Omit<EventPanelData, 'songs'>), songs });
    };
    load();
    return () => { cancelled = true; };
  }, [eventId]);

  const isPast = data ? new Date(data.event_date) < new Date(new Date().toDateString()) : false;
  const chipBg = isPast
    ? 'bg-gray-100 dark:bg-white/[0.05]'
    : 'bg-emerald-500';
  const chipTextPrimary = isPast ? 'text-gray-500 dark:text-white/35' : 'text-white';
  const chipTextSub = isPast ? 'text-gray-400 dark:text-white/20' : 'text-white/70';

  useEffect(() => {
    if (!data || !focusedSongId) return;
    requestAnimationFrame(() => document.getElementById(`chat-setlist-song-${focusedSongId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }, [data, focusedSongId]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-gray-50 dark:bg-[#0d0d0f]">
      {/* Header — padded below the status bar on iOS/Android */}
      <div
        className="relative z-20 flex items-center justify-between gap-3 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+10px)] sm:pt-[calc(env(safe-area-inset-top)+12px)] bg-white dark:bg-[#111013] border-b border-gray-200/60 dark:border-white/[0.06] shrink-0 lg:bg-white/96 lg:backdrop-blur-xl dark:lg:bg-[#111013]/96 lg:pt-4"
      >
        <button
          onClick={onClose}
          className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-[14px] font-semibold active:opacity-70"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <span className="text-[14px] font-bold text-gray-900 dark:text-white">{mode === 'setlist' ? 'Event Setlist' : 'Event Info'}</span>
        {mode === 'event' ? <button
          onClick={onViewFullEvent}
          className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-[13px] font-semibold active:opacity-70"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Full Event
        </button> : <span className="w-[70px]" aria-hidden="true" />}
      </div>

      {!data ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="h-6 w-6 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
        </div>
      ) : (
        <div
          className="flex-1 min-h-0 touch-pan-y overflow-y-auto overscroll-contain"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div className="max-w-2xl lg:max-w-5xl xl:max-w-7xl 2xl:max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-6 space-y-4">

            {/* Hero card */}
            {mode === 'event' && (
            <div className="rounded-3xl overflow-hidden bg-white dark:bg-white/[0.025] border border-gray-200/80 dark:border-white/[0.06]"
              style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 28px -16px rgba(15,23,42,0.12)' }}
            >
              <div className="px-5 pt-6 pb-5">
                <div className="flex items-start gap-4">
                  {/* Date chip */}
                  <div className={`flex flex-col items-center justify-center h-[68px] w-14 rounded-2xl shrink-0 ${chipBg}`}>
                    <span className={`text-[10px] font-black uppercase tracking-widest leading-none ${chipTextSub}`}>
                      {format(parseISO(data.event_date), 'MMM')}
                    </span>
                    <span className={`text-[28px] font-black leading-none mt-1 ${chipTextPrimary}`} style={{ letterSpacing: '-0.05em' }}>
                      {format(parseISO(data.event_date), 'd')}
                    </span>
                    <span className={`text-[9px] font-bold leading-none mt-0.5 ${chipTextSub}`}>
                      {format(parseISO(data.event_date), 'EEE')}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-mono font-medium uppercase tracking-[0.22em] mb-1 text-gray-400 dark:text-white/30">
                      {isPast ? 'Past event' : 'Upcoming'}
                    </p>
                    <h2 className="text-[1.4rem] font-black text-gray-900 dark:text-white leading-[1.1]" style={{ letterSpacing: '-0.03em' }}>
                      {data.title}
                    </h2>
                    {data.event_type && (
                      <div className="mt-2">
                        <span className="badge-blue text-[10px]">{data.event_type}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Meta row */}
                <div className="mt-5 pt-5 border-t border-black/[0.05] dark:border-white/[0.05] grid grid-cols-2 gap-3">
                  {[
                    {
                      icon: Calendar,
                      label: 'Date',
                      value: format(parseISO(data.event_date), 'EEEE'),
                      detail: format(parseISO(data.event_date), 'MMM d, yyyy'),
                    },
                    {
                      icon: Clock,
                      label: 'Time',
                      value: formatTime12Hour(data.start_time || '') || 'TBA',
                      detail: data.end_time ? `Ends ${formatTime12Hour(data.end_time)}` : '',
                    },
                  ].map(item => {
                    const Icon = item.icon;
                    return (
                      <div key={item.label} className="flex items-center gap-3 rounded-2xl bg-white/65 dark:bg-white/[0.035] border border-black/[0.06] dark:border-white/[0.07] px-3.5 py-3.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-100 dark:bg-white/[0.06] text-gray-500 dark:text-white/45">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400 dark:text-white/30">{item.label}</span>
                          <span className="block text-[14px] font-black text-gray-900 dark:text-white truncate leading-tight mt-0.5">{item.value}</span>
                          {item.detail && <span className="block text-[11px] text-gray-500 dark:text-white/45 truncate mt-0.5">{item.detail}</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {data.description && (
                  <p className="mt-4 text-[13px] text-gray-500 dark:text-white/40 leading-relaxed">{data.description}</p>
                )}
              </div>
            </div>
            )}

            {/* Setlist */}
            <div className="rounded-2xl bg-white dark:bg-white/[0.04] border border-gray-200/80 dark:border-white/[0.06] overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-white/[0.05]">
                <div className="flex items-center gap-2">
                  <Music2 className="h-4 w-4 text-emerald-500" />
                  <span className="text-[14px] font-bold text-gray-900 dark:text-white">Setlist</span>
                </div>
                <span className="text-[12px] text-gray-400 dark:text-white/30">{data.songs.length} songs</span>
              </div>

              {data.songs.length === 0 ? (
                <div className="py-8 text-center">
                  <Music2 className="h-8 w-8 text-gray-200 dark:text-white/10 mx-auto mb-2" />
                  <p className="text-[13px] text-gray-400 dark:text-white/25">No setlist yet</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50 dark:divide-white/[0.04]">
                  {data.songs.map((song, i) => {
                    const key = song.performed_key || song.song_key;
                    return (
                      <div
                        id={`chat-setlist-song-${song.id}`}
                        key={song.id}
                        className={`flex items-center gap-3 px-5 py-3 transition-colors ${focusedSongId === song.id ? 'bg-violet-50 ring-1 ring-inset ring-violet-300 dark:bg-violet-500/10 dark:ring-violet-400/25' : ''}`}
                      >
                        <span className="text-[12px] font-bold text-gray-300 dark:text-white/20 w-5 text-right shrink-0">{i + 1}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] font-semibold text-gray-900 dark:text-white truncate">{song.title}</p>
                          {song.artist && <p className="text-[12px] text-gray-400 dark:text-white/30 truncate">{song.artist}</p>}
                        </div>
                        {key && (
                          <span className="shrink-0 px-2 py-0.5 rounded-full bg-gray-100 dark:bg-white/[0.06] text-[11px] font-bold text-gray-500 dark:text-white/40">{key}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </div>
        </div>
      )}
    </div>
  );
}

function DeleteRequestCard({
  content, requesterName, isMine, onConfirm, confirming,
}: {
  content: Extract<MsgContent, { type: 'delete_request' }>;
  requesterName: string;
  isMine: boolean;
  onConfirm: () => void;
  confirming: boolean;
}) {
  return (
    <div className="my-3 flex justify-center">
      <div className="w-full max-w-sm rounded-2xl border border-red-100 dark:border-red-500/20 bg-red-50 dark:bg-red-500/[0.08] px-4 py-3 text-center">
        <p className="text-[13px] font-bold text-red-700 dark:text-red-300">Delete chat request</p>
        <p className="mt-1 text-[12px] leading-relaxed text-red-700/75 dark:text-red-200/70">
          {isMine
            ? 'You asked to delete this chat. It will be removed for both sides after the other person confirms.'
            : `${requesterName || content.requesterName} wants to delete this chat for both sides.`}
        </p>
        {!isMine && (
          <button
            onClick={onConfirm}
            disabled={confirming}
            className="mt-3 h-9 px-4 rounded-full bg-red-500 hover:bg-red-600 text-white text-[12px] font-bold disabled:opacity-45 transition-colors"
          >
            {confirming ? 'Deleting…' : 'Confirm Delete'}
          </button>
        )}
      </div>
    </div>
  );
}

function ChatWindow({
  conv, opener, myUserId, onBack, onConvUpdate, onRequestDelete, onConfirmDelete, onDeleteAsCreator, onRenameGroup, onAddMembers, onUpdateGroupPhoto,
}: {
  conv: Conversation;
  opener?: ReturnType<typeof createChatOpener>;
  myUserId: string;
  onBack: () => void;
  onConvUpdate: () => void;
  onRequestDelete: (conversationId: string) => Promise<boolean>;
  onConfirmDelete: (conversationId: string) => Promise<boolean>;
  onDeleteAsCreator: (conversationId: string) => Promise<boolean>;
  onRenameGroup: (conversationId: string, name: string) => Promise<boolean>;
  onAddMembers: (conversationId: string, memberIds: string[]) => Promise<boolean>;
  onUpdateGroupPhoto: (conversationId: string, photoUrl: string | null) => Promise<boolean>;
}) {
  const [replyTo, setReplyTo] = useState<{ id: string; preview: string } | null>(null);
  const [activeMsg, setActiveMsg] = useState<string | null>(null);
  const [messageActionAnchorRect, setMessageActionAnchorRect] = useState<MessageActionAnchorRect | null>(null);
  const [emojiMsgId, setEmojiMsgId] = useState<string | null>(null);
  const [emojiAnchorRect, setEmojiAnchorRect] = useState<MessageActionAnchorRect | null>(null);
  const [tappedMsgId, setTappedMsgId] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [showEventDetail, setShowEventDetail] = useState(false);
  const [eventPanelMode, setEventPanelMode] = useState<'event' | 'setlist'>('event');
  const [focusedSetlistSongId, setFocusedSetlistSongId] = useState<string | null>(null);
  const [eventCommandDetails, setEventCommandDetails] = useState<EventDiscussionDetails | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [blockedUserId, setBlockedUserId] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<{ url: string; name: string } | null>(null);
  useEffect(() => {
    if (!previewImageUrl && !previewFile) return;
    return nativeBackHandlers.register(() => {
      if (previewFile) setPreviewFile(null);
      else setPreviewImageUrl(null);
      return true;
    }, 80);
  }, [previewFile, previewImageUrl]);
  const [reactionDetailsMessageId, setReactionDetailsMessageId] = useState<string | null>(null);
  const [seenDetailsMessageId, setSeenDetailsMessageId] = useState<string | null>(null);
  const [pendingReactionReveal, setPendingReactionReveal] = useState<{ messageId: string; emoji: string } | null>(null);
  const [reactionLanding, setReactionLanding] = useState<{ messageId: string; emoji: string; token: number } | null>(null);
  const [reactionFlight, setReactionFlight] = useState<MessageReactionFlight | null>(null);
  const reactionMutationsRef = useRef(new Set<string>());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const chatHeaderRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const messageBubbleRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const msgLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const msgLongPressOrigin = useRef<{ x: number; y: number } | null>(null);
  const draggedMessageId = useRef<string | null>(null);
  const atBottomRef = useRef(true);
  const forceStickToLatestRef = useRef(false);
  const suppressLatestScrollRef = useRef(false);
  const releaseLatestScrollTimerRef = useRef<number | null>(null);
  const messageActionCloseTimerRef = useRef<number | null>(null);
  const typingThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  const { profile } = useAuth();
  const { toast } = useToast();
  const directMemberId = conv.type === 'personal'
    ? conv.members.find(member => member.user_id !== myUserId)?.user_id ?? null
    : null;
  const directMessagesBlocked = directMemberId !== null && blockedUserId === directMemberId;
  useEffect(() => {
    if (!directMemberId || !profile?.org_id) {
      setBlockedUserId(null);
      return;
    }
    let current = true;
    void supabase.from('user_blocks').select('blocked_id')
      .eq('org_id', profile.org_id).eq('blocker_id', myUserId).eq('blocked_id', directMemberId)
      .maybeSingle().then(({ data, error }) => {
        if (!current) return;
        if (error) console.error('Could not check direct-message block:', error);
        setBlockedUserId(data?.blocked_id ?? null);
      });
    return () => { current = false; };
  }, [directMemberId, myUserId, profile?.org_id]);
  const {
    messages, loading, loadError, typingUsers, memberReadTimes,
    sendMessage, sendTyping, pinMessage, deleteMessage, toggleReaction,
    retry,
  } = useMessages(conv.id, opener);
  // Keep search and pins on the full history, but only mount recent bubbles
  // until the reader scrolls up. The conversation ID keys this component.
  const [historyLimit, setHistoryLimit] = useState(() => usesSessionLists() ? INITIAL_CHAT_SIZE : Infinity);
  const prependAnchor = useRef<{ id: string; top: number } | null>(null);
  const firstVisible = Math.max(0, messages.length - historyLimit);
  // The first row gains or loses a date divider as history is prepended.
  const anchorId = messages[firstVisible + 1]?.id;
  const visibleMessages = useMemo(() => messages.slice(firstVisible), [messages, firstVisible]);
  const mediaMessages = showInfo ? messages : visibleMessages;
  const media = useMemo(() => mediaMessages.flatMap(message => chatMediaReferences(message.content)), [mediaMessages]);
  useChatMediaUrls([
    ...(conv.photo_url ? [conv.photo_url] : []),
    ...media,
  ], myUserId);
  const typingLabel = formatTypingUsers(typingUsers);

  const headerName = getConversationListName(conv, myUserId);
  const headerEventMeta = conv.type === 'event' && conv.event_date
    ? `${format(parseISO(conv.event_date), 'MMM d')}${conv.event_type ? ` · ${conv.event_type}` : ''}`
    : null;
  const mentionProfiles = useMemo(
    () => [
      {
        id: '__everyone',
        first_name: 'everyone',
        last_name: '',
        avatar_url: null,
        gender: null,
        mentionHandle: 'everyone',
        mentionLabel: 'Everyone in this chat',
        mentionDescription: `Mention all ${Math.max(conv.members.length - 1, 0)} other ${conv.members.length - 1 === 1 ? 'member' : 'members'} in this chat`,
        mentionType: 'everyone' as const,
      },
      ...(conv.type === 'event' && conv.event_id && eventCommandDetails ? [{
        id: '__event',
        first_name: 'event',
        last_name: '',
        avatar_url: null,
        gender: null,
        mentionHandle: 'event',
        mentionLabel: 'Current event',
        mentionDescription: eventCommandDetails.title,
        mentionType: 'event' as const,
      }] : []),
      ...conv.members
      .filter(member => member.user_id !== myUserId && member.profile?.first_name && member.profile?.last_name)
      .map(member => ({
        id: member.user_id,
        first_name: member.profile?.first_name || '',
        last_name: member.profile?.last_name || '',
        avatar_url: member.profile?.avatar_url || null,
        gender: null,
      })),
    ],
    [conv.event_id, conv.members, conv.type, eventCommandDetails, myUserId]
  );

  const avatarName = getConversationAvatarName(conv, myUserId);

  const clearMessageLongPress = useCallback(() => {
    if (msgLongPressTimer.current) {
      clearTimeout(msgLongPressTimer.current);
      msgLongPressTimer.current = null;
    }
    msgLongPressOrigin.current = null;
  }, []);

  useEffect(() => clearMessageLongPress, [clearMessageLongPress]);

  const openMessageActions = useCallback((messageId: string, anchor?: HTMLElement | null, withFeedback = false) => {
    if (messageActionCloseTimerRef.current) {
      window.clearTimeout(messageActionCloseTimerRef.current);
      messageActionCloseTimerRef.current = null;
    }
    const actionAnchor = anchor || messageBubbleRefs.current[messageId];
    const anchorRect = actionAnchor?.getBoundingClientRect();
    const boundaryRect = scrollRef.current?.getBoundingClientRect();
    if (!anchorRect || !boundaryRect) return;
    const preservedScrollTop = scrollRef.current?.scrollTop;
    if (releaseLatestScrollTimerRef.current) {
      window.clearTimeout(releaseLatestScrollTimerRef.current);
      releaseLatestScrollTimerRef.current = null;
    }
    suppressLatestScrollRef.current = true;
    forceStickToLatestRef.current = false;
    window.getSelection()?.removeAllRanges();
    setMessageActionAnchorRect({
      left: anchorRect.left,
      top: anchorRect.top,
      right: anchorRect.right,
      bottom: anchorRect.bottom,
      width: anchorRect.width,
      height: anchorRect.height,
      boundaryLeft: boundaryRect.left,
      boundaryTop: boundaryRect.top,
      boundaryRight: boundaryRect.right,
      boundaryBottom: boundaryRect.bottom,
    });
    setActiveMsg(messageId);
    setEmojiMsgId(null);
    setEmojiAnchorRect(null);
    setTappedMsgId(null);
    if (withFeedback) playInteractionSound('longPress');
    if (preservedScrollTop !== undefined) {
      window.requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = preservedScrollTop;
        window.requestAnimationFrame(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = preservedScrollTop;
        });
      });
    }
  }, []);

  const closeMessageActions = useCallback(() => {
    setActiveMsg(null);
    if (messageActionCloseTimerRef.current) window.clearTimeout(messageActionCloseTimerRef.current);
    messageActionCloseTimerRef.current = window.setTimeout(() => {
      setMessageActionAnchorRect(null);
      messageActionCloseTimerRef.current = null;
    }, 140);
    if (releaseLatestScrollTimerRef.current) window.clearTimeout(releaseLatestScrollTimerRef.current);
    releaseLatestScrollTimerRef.current = window.setTimeout(() => {
      suppressLatestScrollRef.current = false;
      releaseLatestScrollTimerRef.current = null;
    }, 300);
  }, []);

  useEffect(() => () => {
    if (releaseLatestScrollTimerRef.current) window.clearTimeout(releaseLatestScrollTimerRef.current);
    if (messageActionCloseTimerRef.current) window.clearTimeout(messageActionCloseTimerRef.current);
  }, []);

  const closeEmojiPicker = useCallback(() => {
    setEmojiMsgId(null);
    setEmojiAnchorRect(null);
  }, []);

  const openEmojiPicker = useCallback((
    messageId: string,
    anchor?: HTMLElement | MessageActionAnchorRect | null,
  ) => {
    const messageBubble = messageBubbleRefs.current[messageId];
    const bubbleRect = messageBubble?.getBoundingClientRect();
    const anchorRect = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor || bubbleRect;
    const boundaryRect = scrollRef.current?.getBoundingClientRect();
    if (!anchorRect || !boundaryRect) return;
    setEmojiAnchorRect({
      left: anchorRect.left,
      top: anchorRect.top,
      right: anchorRect.right,
      bottom: anchorRect.bottom,
      width: anchorRect.width,
      height: anchorRect.height,
      boundaryLeft: boundaryRect.left,
      boundaryTop: boundaryRect.top,
      boundaryRight: boundaryRect.right,
      boundaryBottom: boundaryRect.bottom,
    });
    setEmojiMsgId(messageId);
    setTappedMsgId(null);
    playInteractionSound('reactionOpen');
  }, []);

  const handleMessageReaction = useCallback(async (messageId: string, emoji: string, sourceElement?: HTMLElement) => {
    if (reactionMutationsRef.current.has(messageId)) return;
    const message = messages.find(item => item.id === messageId);
    if (!message) return;

    reactionMutationsRef.current.add(messageId);
    const existing = message.reactions.some(reaction => reaction.user_id === myUserId && reaction.emoji === emoji);
    const sourceRect = sourceElement?.getBoundingClientRect();
    const flightOrigin = sourceRect
      ? { x: sourceRect.left + sourceRect.width / 2, y: sourceRect.top + sourceRect.height / 2 }
      : null;
    const shouldAnimateFlight = !existing && !prefersReducedMotion && Boolean(flightOrigin);

    if (shouldAnimateFlight) {
      setPendingReactionReveal({ messageId, emoji });
    }
    closeEmojiPicker();

    if (shouldAnimateFlight && flightOrigin) {
      const startReactionFlight = (attempt = 0) => {
        const bubble = messageBubbleRefs.current[messageId];
        const target = bubble
          ? Array.from(bubble.querySelectorAll<HTMLElement>('[data-reaction-emoji]'))
              .find(element => element.dataset.reactionEmoji === emoji)
          : null;
        if (!target) {
          if (attempt < 3) {
            window.requestAnimationFrame(() => startReactionFlight(attempt + 1));
            return;
          }
          setPendingReactionReveal(current => current?.messageId === messageId ? null : current);
          return;
        }
        const targetRect = target.getBoundingClientRect();
        setReactionFlight({
          messageId,
          emoji,
          token: Date.now(),
          from: flightOrigin,
          to: {
            x: targetRect.left + targetRect.width / 2,
            y: targetRect.top + targetRect.height / 2,
          },
        });
      };
      window.requestAnimationFrame(() => startReactionFlight());
    }

    try {
      const updated = await toggleReaction(messageId, emoji);
      if (!updated) {
        setReactionFlight(current => current?.messageId === messageId ? null : current);
        setPendingReactionReveal(current => current?.messageId === messageId ? null : current);
        setReactionLanding(current => current?.messageId === messageId ? null : current);
      } else if (existing) {
        playInteractionSound('reactionRemove');
      } else if (!shouldAnimateFlight) {
        playInteractionSound('reactionLand');
      }
    } finally {
      reactionMutationsRef.current.delete(messageId);
    }
  }, [closeEmojiPicker, messages, myUserId, prefersReducedMotion, toggleReaction]);

  const handleReactionFlightComplete = useCallback((completedFlight: MessageReactionFlight) => {
    const landing = {
      messageId: completedFlight.messageId,
      emoji: completedFlight.emoji,
      token: completedFlight.token,
    };
    setPendingReactionReveal(current => current?.messageId === completedFlight.messageId ? null : current);
    setReactionLanding(landing);
    setReactionFlight(current => current?.token === completedFlight.token ? null : current);
    playInteractionSound('reactionLand');
    window.setTimeout(() => {
      setReactionLanding(current => current?.token === landing.token ? null : current);
    }, 420);
  }, []);

  const startReplyToMessage = useCallback((msg: Message) => {
    setReplyTo({ id: msg.id, preview: `${getSenderName(msg.sender)}: ${replyPreviewContent(msg.content)}` });
    closeMessageActions();
    closeEmojiPicker();
    setTappedMsgId(null);
  }, [closeEmojiPicker, closeMessageActions]);

  const handleReplyDragStart = useCallback((messageId: string) => {
    draggedMessageId.current = messageId;
    clearMessageLongPress();
    closeMessageActions();
    closeEmojiPicker();
  }, [clearMessageLongPress, closeEmojiPicker, closeMessageActions]);

  const handleReplyDragEnd = useCallback((msg: Message, isMe: boolean, info: PanInfo) => {
    const shouldReply = isMe
      ? info.offset.x <= -REPLY_DRAG_THRESHOLD
      : info.offset.x >= REPLY_DRAG_THRESHOLD;

    if (shouldReply) {
      startReplyToMessage(msg);
    }

    window.setTimeout(() => {
      if (draggedMessageId.current === msg.id) {
        draggedMessageId.current = null;
      }
    }, 0);
  }, [startReplyToMessage]);

  useEffect(() => {
    let stopped = false;

    const setActive = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      await supabase.rpc('set_active_conversation', { p_conversation_id: conv.id });
    };

    const clearActive = () => {
      supabase.rpc('clear_active_conversation', { p_conversation_id: conv.id });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') setActive();
      else clearActive();
    };

    // useMessages already marks the conversation active on entry.
    if (!usesSessionLists()) setActive();
    const interval = window.setInterval(setActive, 25000);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', clearActive);

    return () => {
      stopped = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', clearActive);
      clearActive();
    };
  }, [conv.id]);

  useLayoutEffect(() => {
    const anchor = prependAnchor.current;
    if (!anchor) return;
    const restore = () => {
      const row = messageRefs.current[anchor.id];
      if (row && scrollRef.current) scrollRef.current.scrollTop += row.getBoundingClientRect().top - anchor.top;
    };
    restore();
    // WebKit can replay the pre-layout scroll offset on the next frame.
    const frame = requestAnimationFrame(() => {
      restore();
      prependAnchor.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [historyLimit]);

  // Track scroll position to decide whether to auto-scroll
  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 60;
    if (!atBottomRef.current) forceStickToLatestRef.current = false;
    if (!atBottomRef.current && firstVisible > 0 && el.scrollTop < 320 && !prependAnchor.current) {
      const row = messageRefs.current[anchorId];
      if (!row) return;
      prependAnchor.current = { id: anchorId, top: row.getBoundingClientRect().top };
      setHistoryLimit(limit => limit + INITIAL_CHAT_SIZE);
    }
  }, [firstVisible, anchorId]);

  useEffect(() => {
    if (atBottomRef.current) {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    const keepLatestVisible = (force = false) => {
      const composerFocused =
        document.activeElement instanceof HTMLTextAreaElement ||
        (document.activeElement instanceof HTMLElement && document.activeElement.dataset.chatComposer === 'true');
      if (!force && !composerFocused && !atBottomRef.current && !forceStickToLatestRef.current) return;
      const scrollToLatest = () => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      };
      scrollToLatest();
      requestAnimationFrame(() => requestAnimationFrame(scrollToLatest));
    };
    const handleComposerFocus = () => {
      if (suppressLatestScrollRef.current) return;
      forceStickToLatestRef.current = true;
      keepLatestVisible(true);
    };
    const handleKeyboardInsetChange = () => {
      if (suppressLatestScrollRef.current) return;
      const composerFocused =
        document.activeElement instanceof HTMLTextAreaElement ||
        (document.activeElement instanceof HTMLElement && document.activeElement.dataset.chatComposer === 'true');
      const keyboardOpen = document.documentElement.classList.contains('messages-keyboard-open');
      if (!composerFocused || !keyboardOpen) return;
      keepLatestVisible(true);
    };

    window.addEventListener('messages-composer-focus', handleComposerFocus);
    window.addEventListener('messages-keyboard-inset-change', handleKeyboardInsetChange);
    return () => {
      window.removeEventListener('messages-composer-focus', handleComposerFocus);
      window.removeEventListener('messages-keyboard-inset-change', handleKeyboardInsetChange);
    };
  }, []);

  // Close action menu on outside click
  useEffect(() => {
    if (!activeMsg && !emojiMsgId && !tappedMsgId) return;
    const handler = () => { closeMessageActions(); closeEmojiPicker(); setTappedMsgId(null); };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, [activeMsg, closeEmojiPicker, closeMessageActions, emojiMsgId, tappedMsgId]);

  const stopTyping = useCallback(() => {
    if (typingStopRef.current) {
      clearTimeout(typingStopRef.current);
      typingStopRef.current = null;
    }
    if (typingThrottleRef.current) {
      clearTimeout(typingThrottleRef.current);
      typingThrottleRef.current = null;
    }
    if (!isTypingRef.current) return;
    const name = getFullName(profile, 'Someone');
    sendTyping(name, false);
    isTypingRef.current = false;
  }, [sendTyping, profile]);

  const handleTyping = useCallback((isTyping: boolean) => {
    if (!isTyping) {
      stopTyping();
      return;
    }

    if (typingStopRef.current) clearTimeout(typingStopRef.current);
    typingStopRef.current = setTimeout(stopTyping, 2500);

    if (typingThrottleRef.current) return;
    const name = getFullName(profile, 'Someone');
    sendTyping(name, true);
    isTypingRef.current = true;
    typingThrottleRef.current = setTimeout(() => { typingThrottleRef.current = null; }, 1400);
  }, [sendTyping, profile, stopTyping]);

  useEffect(() => {
    return () => stopTyping();
  }, [stopTyping]);

  useEffect(() => {
    if (!reactionDetailsMessageId) return;
    const message = messages.find(item => item.id === reactionDetailsMessageId);
    if (!message || message.reactions.length === 0) {
      setReactionDetailsMessageId(null);
    }
  }, [messages, reactionDetailsMessageId]);

  const handleSend = useCallback(async (text: string, clientMessageId?: string) => {
    if (directMessagesBlocked) {
      toast('error', 'Unblock direct messages before sending.');
      return false;
    }
    stopTyping();
    try {
      const error = await sendMessage(text, replyTo?.id, clientMessageId);
      if (error) { toast('error', 'Message not sent. Your draft is kept; please try again.'); return false; }
      setReplyTo(current => current?.id === replyTo?.id ? null : current);
      return true;
    } catch { toast('error', 'Message not sent. Your draft is kept; please try again.'); return false; }
  }, [directMessagesBlocked, sendMessage, replyTo, stopTyping, toast]);

  const handleConfirmDelete = useCallback(async () => {
    setConfirmingDelete(true);
    const ok = await onConfirmDelete(conv.id);
    setConfirmingDelete(false);
    if (ok) onBack();
  }, [conv.id, onBack, onConfirmDelete]);

  const scrollToMessage = useCallback((id: string) => {
    if (!messageRefs.current[id]) setHistoryLimit(Infinity);
    if (releaseLatestScrollTimerRef.current) {
      window.clearTimeout(releaseLatestScrollTimerRef.current);
      releaseLatestScrollTimerRef.current = null;
    }
    suppressLatestScrollRef.current = true;
    forceStickToLatestRef.current = false;
    setShowInfo(false);
    setTimeout(() => {
      const el = messageRefs.current[id];
      const scroller = scrollRef.current;
      if (el && scroller) {
        scroller.scrollTo({
          top: Math.max(0, el.offsetTop - scroller.clientHeight / 2 + el.clientHeight / 2),
          behavior: 'smooth',
        });
        const bubble = messageBubbleRefs.current[id];
        bubble?.animate([
          { boxShadow: '0 0 0 0 rgba(16,185,129,0)' },
          { boxShadow: '0 0 0 3px rgba(16,185,129,0.7)' },
          { boxShadow: '0 0 0 0 rgba(16,185,129,0)' },
        ], { duration: 1500, easing: 'ease-out' });
      }
      releaseLatestScrollTimerRef.current = window.setTimeout(() => {
        suppressLatestScrollRef.current = false;
        releaseLatestScrollTimerRef.current = null;
      }, 900);
    }, 250);
  }, []);

  // Compute seen-by map: for each member (including self), what's the last message id they've seen
  const seenMap = useMemo(() => {
    const result: Record<string, string> = {};
    for (const member of memberReadTimes) {
      if (!member.last_read_at) continue;
      const readTime = new Date(member.last_read_at).getTime();
      for (let i = messages.length - 1; i >= 0; i--) {
        if (new Date(messages[i].created_at).getTime() <= readTime) {
          result[member.user_id] = messages[i].id;
          break;
        }
      }
    }
    return result;
  }, [memberReadTimes, messages]);

  // Which message has seen avatars to display below it
  const seenByMessage = useMemo(() => {
    const msgToSeers: Record<string, { userId: string; readAt: string }[]> = {};
    const readTimesByMember = new Map(memberReadTimes.map(member => [member.user_id, member.last_read_at]));
    for (const [memberId, msgId] of Object.entries(seenMap)) {
      const readAt = readTimesByMember.get(memberId);
      if (!readAt) continue;
      if (!msgToSeers[msgId]) msgToSeers[msgId] = [];
      msgToSeers[msgId].push({ userId: memberId, readAt });
    }
    for (const message of messages) {
      for (const reaction of message.reactions) {
        if (reaction.user_id === message.sender_id) continue;
        if (seenMap[reaction.user_id]) continue;
        if (!msgToSeers[message.id]) msgToSeers[message.id] = [];
        if (msgToSeers[message.id].some(seer => seer.userId === reaction.user_id)) continue;
        msgToSeers[message.id].push({
          userId: reaction.user_id,
          readAt: message.created_at,
        });
      }
    }
    return msgToSeers;
  }, [memberReadTimes, messages, seenMap]);

  const pinnedMessages = messages.filter(m => m.is_pinned);
  const [showPinned, setShowPinned] = useState(false);
  const latestPinnedMessage = pinnedMessages[pinnedMessages.length - 1] ?? null;
  const reactionDetailsMessage = reactionDetailsMessageId
    ? messages.find(message => message.id === reactionDetailsMessageId) ?? null
    : null;
  const seenDetailsMessage = seenDetailsMessageId
    ? messages.find(message => message.id === seenDetailsMessageId) ?? null
    : null;
  const seenDetailsSeers = seenDetailsMessage
    ? (seenByMessage[seenDetailsMessage.id] || []).filter(seer => seer.userId !== seenDetailsMessage.sender_id)
    : [];
  const detailsSheetOpen = Boolean(reactionDetailsMessage || (seenDetailsMessage && seenDetailsSeers.length > 0));

  useEffect(() => {
    if (detailsSheetOpen) stopTyping();
  }, [detailsSheetOpen, stopTyping]);

  useEffect(() => {
    if (!seenDetailsMessageId) return;
    if (!seenDetailsMessage || seenDetailsSeers.length === 0) {
      setSeenDetailsMessageId(null);
    }
  }, [seenDetailsMessage, seenDetailsMessageId, seenDetailsSeers.length]);

  // Keep nearby consecutive messages from one sender visually stacked. Date
  // boundaries and meaningful pauses both start a fresh conversation group.
  const grouped = useMemo(() => {
    return visibleMessages.map((msg, i) => {
      const prev = visibleMessages[i - 1];
      const next = visibleMessages[i + 1];
      const showDateDivider = !prev ||
        new Date(msg.created_at).toDateString() !== new Date(prev.created_at).toDateString();
      const isSystemBoundary = parseContent(msg.content).type === 'delete_request';
      const previousIsSystemBoundary = prev && parseContent(prev.content).type === 'delete_request';
      const nextIsSystemBoundary = next && parseContent(next.content).type === 'delete_request';
      const isGrouped = !showDateDivider
        && !isSystemBoundary
        && !previousIsSystemBoundary
        && messagesBelongToSameGroup(prev, msg);
      const joinsNext = !isSystemBoundary
        && !nextIsSystemBoundary
        && messagesBelongToSameGroup(msg, next);
      return { msg, isGrouped, joinsNext, showDateDivider };
    });
  }, [visibleMessages]);

  const latestOwnDeliveryMessageId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.sender_id === myUserId && message.delivery_state) return message.id;
    }
    return null;
  }, [messages, myUserId]);

  const isGroupChat = conv.type === 'group' || conv.type === 'event';
  const activeMessage = activeMsg ? messages.find(message => message.id === activeMsg) ?? null : null;
  const activeMessageContent = activeMessage ? parseContent(activeMessage.content) : null;

  return (
    <div className="relative flex flex-col h-full min-h-0 overflow-hidden bg-white dark:bg-[#111013]">
      <div ref={chatHeaderRef} className="relative z-20 shrink-0 bg-white dark:bg-[#111013] lg:bg-white/96 lg:backdrop-blur-xl dark:lg:bg-[#111013]/96">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+10px)] sm:pt-[calc(env(safe-area-inset-top)+12px)] border-b border-gray-100 dark:border-white/[0.06] lg:pt-4">
          <button
            onClick={onBack}
            className="lg:hidden shrink-0 h-8 w-8 flex items-center justify-center rounded-full text-gray-500 dark:text-white/40 hover:bg-gray-100 dark:hover:bg-white/[0.07] transition-colors"
            aria-label="Back to conversations"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          {conv.type === 'event' && conv.event_id ? (
            <EventConversationAvatar eventId={conv.event_id} name={headerName} className="h-8 w-8 rounded-full" />
          ) : (
            <Avatar
              src={getConversationAvatarSrc(conv, myUserId)}
              firstName={avatarName.firstName}
              lastName={avatarName.lastName}
              size="sm"
            />
          )}
          <button
            onClick={() => setShowInfo(true)}
            className="flex-1 min-w-0 text-left group"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <p className="truncate text-[14px] font-bold leading-tight text-gray-900 transition-colors group-hover:text-emerald-600 dark:text-white dark:group-hover:text-emerald-400">{headerName}</p>
              {headerEventMeta && (
                <span className="min-w-0 truncate text-[14px] font-medium leading-tight text-inherit">
                  <span aria-hidden="true">|</span> {headerEventMeta}
                </span>
              )}
              <ChevronRight className="h-3.5 w-3.5 text-gray-300 dark:text-white/20 group-hover:text-emerald-500 transition-colors shrink-0" />
            </div>
            {typingUsers.length > 0 ? (
              <p className="text-[11px] text-emerald-500 dark:text-emerald-400 leading-tight">
                {typingLabel}...
              </p>
            ) : conv.type !== 'event' ? (
              <p className="text-[11px] text-gray-400 dark:text-white/30 leading-tight">
                {conv.members.length} {conv.members.length === 1 ? 'member' : 'members'}
              </p>
            ) : null}
          </button>
          {conv.type === 'event' && conv.event_id && (
            <button
              type="button"
              onClick={() => {
                setEventPanelMode('event');
                setFocusedSetlistSongId(null);
                setShowEventDetail(true);
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 transition-colors hover:bg-emerald-500/15 active:scale-95 dark:bg-emerald-500/[0.12] dark:text-emerald-300 lg:hidden"
              aria-label="Open event information"
              title="Event information"
            >
              <CalendarDays className="h-4.5 w-4.5" style={{ width: '18px', height: '18px' }} />
            </button>
          )}
        </div>

        {latestPinnedMessage && (
          <button
            onClick={() => setShowPinned(v => !v)}
            className="flex items-center gap-3 px-4 py-2.5 border-b border-amber-100 dark:border-amber-500/[0.1] bg-amber-50/80 dark:bg-amber-500/[0.08] text-left hover:bg-amber-100/80 dark:hover:bg-amber-500/[0.12] transition-colors"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/[0.18] dark:text-amber-300">
              <Pin className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">Pinned Message</span>
              <span className="mt-0.5 block truncate text-[12px] text-amber-900/80 dark:text-amber-100/80">
                {(() => {
                  return `${getSenderName(latestPinnedMessage.sender)}: ${previewContent(latestPinnedMessage.content)}`;
                })()}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-1 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/[0.18] dark:text-amber-300">
              {pinnedMessages.length}
            </span>
          </button>
        )}

        {conv.type === 'event' && conv.event_id && (
          <EventDiscussionCard
            eventId={conv.event_id}
            onOpen={() => {
              setEventPanelMode('event');
              setFocusedSetlistSongId(null);
              setShowEventDetail(true);
            }}
            onDetailsLoaded={setEventCommandDetails}
          />
        )}

        {/* Pinned messages panel */}
        <AnimatePresence>
          {showPinned && pinnedMessages.length > 0 && (
            <motion.div
              initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }}
              className="overflow-hidden border-b border-amber-100 dark:border-amber-500/[0.1] bg-amber-50 dark:bg-amber-500/[0.05]"
            >
              <div className="px-4 py-3 space-y-2 max-h-40 overflow-y-auto">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-amber-600 dark:text-amber-400 mb-1">Pinned Messages</p>
                {pinnedMessages.map(m => {
                  return (
                    <p key={m.id} className="text-[12px] text-amber-800 dark:text-amber-300/80 leading-snug">
                      <span className="font-semibold">{getSenderName(m.sender)}: </span>
                      {previewContent(m.content)}
                    </p>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="messages-scroll-area flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-4 sm:px-4"
      >
        {loading && (
          <div className="flex justify-center pt-8">
            <span className="h-5 w-5 border-2 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" />
          </div>
        )}

        {!loading && loadError && (
          <div className="flex min-h-48 flex-col items-center justify-center px-6 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-red-500/10 text-red-500 dark:text-red-400">
              <MessageCircle className="h-5 w-5" />
            </div>
            <p className="text-[13px] font-semibold text-gray-900 dark:text-white">Couldn&apos;t load this conversation</p>
            <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-gray-500 dark:text-white/40">{loadError}</p>
            <button
              type="button"
              onClick={retry}
              className="mt-4 inline-flex h-9 items-center gap-2 rounded-full border border-gray-200 bg-white px-4 text-[12px] font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80 dark:hover:bg-white/[0.1]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        )}

        {!loadError && grouped.map(({ msg, isGrouped, joinsNext, showDateDivider }, i) => {
          const isMe = msg.sender_id === myUserId;
          const content = parseContent(msg.content);
          const seers = seenByMessage[msg.id] || [];
          // Exclude the message sender from the seers list (they trivially "see" their own message)
          const displaySeers = seers.filter(s => s.userId !== msg.sender_id);
          const latestSeenAt = displaySeers.length > 0 ? displaySeers.map(s => s.readAt).sort()[displaySeers.length - 1] : '';
          const hasBeenSeen = isMe && memberReadTimes.some(member => (
            member.user_id !== msg.sender_id
            && Boolean(member.last_read_at)
            && new Date(member.last_read_at as string).getTime() >= new Date(msg.created_at).getTime()
          ));
          const showAvatar = !isMe && !joinsNext;
          const needsReactionClearance = !showDateDivider && (visibleMessages[i - 1]?.reactions.length ?? 0) > 0;
          const isActionsOpen = activeMsg === msg.id;
          const isEmojiOpen = emojiMsgId === msg.id;
          const isAwaitingReactionLanding = pendingReactionReveal?.messageId === msg.id;
          const visibleReactions = isAwaitingReactionLanding
            ? msg.reactions.filter(reaction => !(
                reaction.user_id === myUserId && reaction.emoji === pendingReactionReveal.emoji
              ))
            : msg.reactions;
          const visibleReactionCounts = visibleReactions.reduce((acc, reaction) => {
            acc[reaction.emoji] = (acc[reaction.emoji] || 0) + 1;
            return acc;
          }, {} as Record<string, number>);
          const needsLandingPlaceholder = Boolean(
            isAwaitingReactionLanding
            && !Object.prototype.hasOwnProperty.call(visibleReactionCounts, pendingReactionReveal?.emoji || '')
          );
          const hasVisibleReactionBadge = visibleReactions.length > 0 || needsLandingPlaceholder;
          const isSingleReactionBadge = visibleReactions.length + Number(needsLandingPlaceholder) === 1
            && Object.keys(visibleReactionCounts).length + Number(needsLandingPlaceholder) === 1;
          const hasReplyPreview = Boolean(msg.reply_preview);
          const replyOriginalAvailable = Boolean(msg.reply_to && messages.some(message => message.id === msg.reply_to));
          const isBareMessage = content.type === 'image' || (content.type === 'event_reference' && !content.messageText);
          const bubbleShapeClass = getMessageBubbleShapeClass({
            isMine: isMe,
            joinsPrevious: isGrouped,
            joinsNext,
          });
          const bubbleSurfaceClass = isBareMessage
            ? 'px-0 py-0 bg-transparent border-0 shadow-none rounded-none'
            : isMe
              ? `px-3.5 py-2 rounded-2xl bg-emerald-500 text-white ${bubbleShapeClass}`
              : `px-3.5 py-2 rounded-2xl bg-gray-100 dark:bg-white/[0.07] text-gray-900 dark:text-white border border-gray-200/80 dark:border-white/[0.06] ${bubbleShapeClass}`;
          const unifiedReplySurfaceClass = isMe
            ? `px-3 py-2.5 rounded-2xl bg-emerald-500 text-white ${bubbleShapeClass}`
            : `px-3 py-2.5 rounded-2xl border border-gray-200/80 bg-gray-100 text-gray-900 dark:border-white/[0.06] dark:bg-[#222224] dark:text-white ${bubbleShapeClass}`;
          const deleteRequesterName = content.type === 'delete_request'
            ? getFullName(
                conv.members.find(member => member.user_id === content.requestedBy)?.profile,
                content.requesterName || 'Someone',
              )
            : 'Someone';

          return (
            <div key={msg.id} ref={el => { messageRefs.current[msg.id] = el; }} className="flow-root rounded-xl">
              {showDateDivider && (
                <div className="flex items-center gap-3 my-4">
                  <div className="flex-1 h-px bg-gray-100 dark:bg-white/[0.06]" />
                  <span className="text-[11px] text-gray-400 dark:text-white/30 font-medium">{formatDateDivider(msg.created_at)}</span>
                  <div className="flex-1 h-px bg-gray-100 dark:bg-white/[0.06]" />
                </div>
              )}

              {content.type === 'delete_request' ? (
                <DeleteRequestCard
                  content={content}
                  requesterName={deleteRequesterName}
                  isMine={isMe}
                  confirming={confirmingDelete}
                  onConfirm={handleConfirmDelete}
                />
              ) : (
              <>
              <div className={`flex items-end gap-2 ${isMe ? 'flex-row-reverse' : 'flex-row'} ${needsReactionClearance ? 'mt-0' : isGrouped && !showDateDivider ? '-mt-[14px]' : 'mt-0'}`}>
                {/* Avatar spacer */}
                {!isMe && (
                  <div className="shrink-0 w-7">
                    {showAvatar && (
                    <Avatar
                      src={msg.sender.avatar_url ?? undefined}
                      firstName={msg.sender.first_name || '?'}
                      lastName={msg.sender.last_name ?? undefined}
                      size="xs"
                    />
                    )}
                  </div>
                )}

                {/* Bubble + actions */}
                <div className={`relative group flex min-w-0 flex-col ${isMe ? 'items-end max-w-[82%]' : 'items-start max-w-[72%]'}`}>
                  {/* Sender name (group chats) */}
                  {!isMe && !isGrouped && isGroupChat && (
                    <span className="mb-1 ml-1 text-[11px] font-semibold text-gray-600 dark:text-white/[0.62]">{getSenderName(msg.sender)}</span>
                  )}


                  <div className={`flex max-w-full flex-col ${isMe ? 'items-end self-end' : 'items-start self-start'}`}>
                  <div className={`flex max-w-full items-end gap-1.5 ${isMe ? 'self-end' : 'self-start'}`}>
                    {/* Hover actions (my side) */}
                    {isMe && (
                      <div className="pointer-events-none hidden translate-y-0.5 items-center gap-0.5 opacity-0 transition-[opacity,transform] duration-150 ease-out group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 sm:flex mb-1">
                        <button
                          aria-label={`React to: ${previewContent(msg.content)}`}
                          onClick={e => {
                            e.stopPropagation();
                            if (isEmojiOpen) closeEmojiPicker();
                            else openEmojiPicker(msg.id, e.currentTarget);
                            closeMessageActions();
                          }}
                          className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 dark:text-white/25 hover:bg-gray-100 dark:hover:bg-white/[0.07] hover:text-gray-600 dark:hover:text-white/60 transition-colors"
                        >
                          <span className="text-[13px]">😊</span>
                        </button>
                        <button
                          aria-label={`More options for: ${previewContent(msg.content)}`}
                          onClick={e => {
                            e.stopPropagation();
                            if (isActionsOpen) closeMessageActions();
                            else openMessageActions(msg.id, e.currentTarget);
                          }}
                          className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 dark:text-white/25 hover:bg-gray-100 dark:hover:bg-white/[0.07] hover:text-gray-600 dark:hover:text-white/60 transition-colors"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Message bubble */}
                    <motion.div
                      ref={el => { messageBubbleRefs.current[msg.id] = el; }}
                      initial={msg.delivery_state === 'sending' && !prefersReducedMotion
                        ? { opacity: 0, scale: 0.92, y: 8 }
                        : false}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={msg.delivery_state === 'sending' && !prefersReducedMotion
                        ? { type: 'spring', stiffness: 520, damping: 34, mass: 0.68 }
                        : { duration: 0.12 }}
                      drag="x"
                      dragDirectionLock
                      dragSnapToOrigin
                      dragMomentum={false}
                      dragElastic={0.16}
                      dragConstraints={isMe ? { left: -76, right: 0 } : { left: 0, right: 76 }}
                      whileDrag={{ scale: 0.985 }}
                      onDragStart={() => handleReplyDragStart(msg.id)}
                      onDragEnd={(_, info) => handleReplyDragEnd(msg, isMe, info)}
                      onClick={e => {
                        e.stopPropagation();
                        if (draggedMessageId.current === msg.id) {
                          draggedMessageId.current = null;
                          return;
                        }
                        setTappedMsgId(prev => prev === msg.id ? null : msg.id);
                      }}
                      onPointerDown={e => {
                        if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
                        void primeInteractionSounds();
                        clearMessageLongPress();
                        window.getSelection()?.removeAllRanges();
                        msgLongPressOrigin.current = { x: e.clientX, y: e.clientY };
                        const anchor = e.currentTarget;
                        msgLongPressTimer.current = setTimeout(() => {
                          msgLongPressTimer.current = null;
                          msgLongPressOrigin.current = null;
                          openMessageActions(msg.id, anchor, true);
                        }, 500);
                      }}
                      onPointerMove={e => {
                        const origin = msgLongPressOrigin.current;
                        if (!origin || Math.hypot(e.clientX - origin.x, e.clientY - origin.y) <= 10) return;
                        clearMessageLongPress();
                      }}
                      onPointerUp={clearMessageLongPress}
                      onPointerLeave={clearMessageLongPress}
                      onPointerCancel={clearMessageLongPress}
                      onContextMenu={e => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      data-app-nonselect="true"
                      className={`relative mb-0.5 cursor-default select-none leading-relaxed ${
                        hasReplyPreview
                          ? `inline-flex min-w-[9.5rem] max-w-full flex-col ${unifiedReplySurfaceClass}`
                          : bubbleSurfaceClass
                      } ${msg.is_pinned ? 'ring-1 ring-amber-400/50' : ''}`}
                    >
                      {msg.reply_preview && (
                        <ReplyQuotedPreview
                          content={msg.reply_preview.content}
                          senderName={msg.reply_preview.sender_name}
                          isMine={isMe}
                          canJump={replyOriginalAvailable}
                          onJump={() => {
                            if (msg.reply_to) scrollToMessage(msg.reply_to);
                          }}
                        />
                      )}
                      <div className={hasReplyPreview ? 'relative mt-2 min-w-0' : ''}>
                      {content.type === 'image' ? (
                        content.url ? <img
                          src={content.url}
                          alt="Sent image"
                          className="max-w-[220px] max-h-[280px] rounded-xl object-cover cursor-pointer"
                          onClick={e => { e.stopPropagation(); setPreviewImageUrl(content.url); }}
                        /> : <span className="text-xs opacity-60">Photo unavailable</span>
                      ) : content.type === 'file' ? (
                        <div
                          className="flex items-center gap-2.5 min-w-[160px] max-w-[220px]"
                          onClick={e => e.stopPropagation()}
                        >
                          <FileText className="h-8 w-8 shrink-0 opacity-80" />
                          <div className="flex-1 min-w-0">
                            <p className="text-[13px] font-medium truncate leading-tight">{content.name}</p>
                            <p className="text-[11px] opacity-60 mt-0.5">{content.size > 0 ? `${(content.size / 1024).toFixed(0)} KB` : 'File'}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              disabled={!content.url}
                              onClick={() => {
                                if (usesNativeAndroidFiles()) void runAttachmentAction('open', content, toast);
                                else setPreviewFile({ url: content.url, name: content.name });
                              }}
                              className="opacity-60 hover:opacity-100 transition-opacity p-0.5"
                              title="Open"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </button>
                            <a
                              href={content.url || undefined}
                              download={content.name}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={event => {
                                if (!content.url) { event.preventDefault(); return; }
                                if (!usesNativeAndroidFiles()) return;
                                event.preventDefault();
                                void runAttachmentAction('save', content, toast);
                              }}
                              className="opacity-60 hover:opacity-100 transition-opacity p-0.5"
                              title="Download"
                            >
                              <Download className="h-4 w-4" />
                            </a>
                            {usesNativeAndroidFiles() && (
                              <button type="button" disabled={!content.url} onClick={() => void runAttachmentAction('share', content, toast)} className="opacity-60 hover:opacity-100 transition-opacity p-0.5" title="Share" aria-label={`Share ${content.name}`}>
                                <Share2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ) : content.type === 'event_reference' ? (
                        <ChatEventReferenceCard
                          reference={content}
                          eventSongs={eventCommandDetails?.songs || []}
                          isMe={isMe}
                          onOpenSetlist={(songId) => {
                            setEventPanelMode('setlist');
                            setFocusedSetlistSongId(songId || null);
                            setShowEventDetail(true);
                          }}
                        />
                      ) : (
                        <p className="text-[14px] whitespace-pre-wrap break-words" style={{ overflowWrap: 'anywhere' }}>
                          {renderMessageText(content.text, isMe)}
                        </p>
                      )}
                      {msg.is_pinned && (
                        <Pin className="absolute -top-2 -right-2 h-3.5 w-3.5 text-amber-500 bg-white dark:bg-[#111013] rounded-full p-0.5" style={{ padding: '2px' }} />
                      )}
                      </div>

                      {/* Reactions overlap the bubble's lower inner edge without touching the next message. */}
                      {hasVisibleReactionBadge && (
                        <div
                          data-message-reaction-bar="true"
                          className={`absolute -bottom-2 -mb-2 z-10 flex h-[26px] items-center justify-center gap-px rounded-full border border-gray-100 bg-white py-0 shadow-md dark:border-white/[0.1] dark:bg-[#1c1c1e] ${isMe ? 'left-1' : '-right-1'} ${
                            isSingleReactionBadge ? 'w-[26px] px-0' : 'min-w-[51px] px-1.5'
                          }`}
                          onClick={e => e.stopPropagation()}
                        >
                          {Object.entries(visibleReactionCounts).map(([emoji, count]) => {
                            const iMineReacted = visibleReactions.some(r => r.emoji === emoji && r.user_id === myUserId);
                            const isLanding = reactionLanding?.messageId === msg.id && reactionLanding.emoji === emoji;
                            return (
                              <motion.button aria-haspopup="dialog"
                                key={emoji}
                                onPointerDown={event => event.stopPropagation()}
                                onClick={event => {
                                  event.stopPropagation();
                                  setTappedMsgId(null);
                                  setReactionDetailsMessageId(msg.id);
                                }}
                                data-reaction-emoji={emoji}
                                initial={isLanding ? { scale: 0.72, opacity: 0.35 } : false}
                                animate={isLanding
                                  ? { scale: [0.72, 1.16, 0.96, 1], opacity: [0.35, 1, 1, 1] }
                                  : { scale: 1, opacity: iMineReacted ? 1 : 0.7 }}
                                transition={isLanding
                                  ? { duration: 0.36, times: [0, 0.48, 0.72, 1], ease: [0.16, 1, 0.3, 1] }
                                  : { duration: 0.16 }}
                                className={`flex min-h-6 items-center gap-0.5 rounded-full px-1 text-[13px] transition-transform active:scale-90 ${!iMineReacted ? 'opacity-70' : ''}`}
                                aria-label={`Show ${count} ${emoji} ${count === 1 ? 'reaction' : 'reactions'}`}
                              >
                                {emoji}
                                {count > 1 && (
                                  <span className="ml-0.5 text-[10px] font-semibold text-gray-500 dark:text-white/50">{count}</span>
                                )}
                              </motion.button>
                            );
                          })}
                          {needsLandingPlaceholder && pendingReactionReveal && (
                            <span
                              aria-hidden="true"
                              data-reaction-emoji={pendingReactionReveal.emoji}
                              className="invisible flex min-h-6 items-center gap-0.5 rounded-full px-1 text-[13px]"
                            >
                              {pendingReactionReveal.emoji}
                            </span>
                          )}
                        </div>
                      )}
                    </motion.div>

                    {/* Hover actions (other side) */}
                    {!isMe && (
                      <div className="pointer-events-none hidden translate-y-0.5 items-center gap-0.5 opacity-0 transition-[opacity,transform] duration-150 ease-out group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 sm:flex mb-1">
                        <button
                          aria-label={`React to: ${previewContent(msg.content)}`}
                          onClick={e => {
                            e.stopPropagation();
                            if (isEmojiOpen) closeEmojiPicker();
                            else openEmojiPicker(msg.id, e.currentTarget);
                            closeMessageActions();
                          }}
                          className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 dark:text-white/25 hover:bg-gray-100 dark:hover:bg-white/[0.07] hover:text-gray-600 dark:hover:text-white/60 transition-colors"
                        >
                          <span className="text-[13px]">😊</span>
                        </button>
                        <button
                          aria-label={`More options for: ${previewContent(msg.content)}`}
                          onClick={e => {
                            e.stopPropagation();
                            if (isActionsOpen) closeMessageActions();
                            else openMessageActions(msg.id, e.currentTarget);
                          }}
                          className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 dark:text-white/25 hover:bg-gray-100 dark:hover:bg-white/[0.07] hover:text-gray-600 dark:hover:text-white/60 transition-colors"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  </div>

                  {/* Time — only visible when message is tapped */}
                  <AnimatePresence>
                    {tappedMsgId === msg.id && (
                      <motion.span
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.15 }}
                        className="text-[10px] text-gray-400 dark:text-white/25 mt-0.5 mx-1 block overflow-hidden"
                      >
                        {formatMsgTime(msg.created_at)}
                      </motion.span>
                    )}
                  </AnimatePresence>

                  <AnimatePresence initial={false}>
                    {isMe && msg.id === latestOwnDeliveryMessageId && msg.delivery_state && (msg.delivery_state === 'sending' || !hasBeenSeen) && (
                      <motion.span
                        key={msg.delivery_state}
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -2 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -2 }}
                        transition={{ duration: 0.14, ease: 'easeOut' }}
                        className="mx-1 mt-0.5 block text-[10px] font-medium text-gray-400 dark:text-white/35"
                        aria-live="polite"
                      >
                        {msg.delivery_state === 'sending' ? 'Sending…' : 'Sent'}
                      </motion.span>
                    )}
                  </AnimatePresence>

                </div>
              </div>

              {/* Seen receipts — shown under my messages for all, and under others' messages in group chats */}
              {displaySeers.length > 0 && !joinsNext && (isMe || isGroupChat) && (
                <button aria-haspopup="dialog"
                  type="button"
                  onClick={event => {
                    event.stopPropagation();
                    setSeenDetailsMessageId(msg.id);
                  }}
                  className={`chat-read-receipt flex items-center gap-1.5 mt-2 rounded-full transition-[margin,opacity] active:opacity-70 ${isMe ? 'ml-auto mr-1.5 justify-end' : 'ml-8 justify-start'}`}
                  aria-label={`Show seen details for ${displaySeers.length} ${displaySeers.length === 1 ? 'person' : 'people'}`}
                >
                  {displaySeers.map(seer => {
                    const member = conv.members.find(m => m.user_id === seer.userId);
                    const label = seer.userId === myUserId
                      ? `You at ${formatMsgTime(seer.readAt)}`
                      : `Seen by ${getFullName(member?.profile, 'someone')} at ${formatMsgTime(seer.readAt)}`;
                    return (
                      <div key={seer.userId} className="-ml-0.5 first:ml-0" title={label}>
                        <Avatar
                          src={member?.profile?.avatar_url ?? undefined}
                          firstName={member?.profile?.first_name || '?'}
                          lastName={member?.profile?.last_name ?? undefined}
                          size="xxs"
                          className="ring-1 ring-white dark:ring-[#111013]"
                        />
                      </div>
                    );
                  })}
                  {isMe && !isGroupChat && latestSeenAt && (
                    <span className="text-[10px] font-medium text-gray-400 dark:text-white/25 self-center">{`Seen ${formatMsgTime(latestSeenAt)}`}</span>
                  )}
                </button>
              )}
              </>
              )}
            </div>
          );
        })}

        {/* Typing indicator */}
        <AnimatePresence>
          {typingUsers.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
              className="flex items-end gap-2 mt-3"
              aria-live="polite"
            >
              <div className="w-7 shrink-0" />
              <div>
                <p className="mb-1 ml-1 text-[11px] font-medium text-emerald-500 dark:text-emerald-400">
                  {typingLabel}...
                </p>
                <div className="flex w-fit items-center gap-1.5 px-3.5 py-2.5 rounded-2xl rounded-bl-md bg-gray-100 dark:bg-white/[0.07] border border-gray-200/80 dark:border-white/[0.06]">
                  {[0, 1, 2].map(i => (
                    <motion.span
                      key={i}
                      animate={{ y: [0, -4, 0] }}
                      transition={{ repeat: Infinity, duration: 0.8, delay: i * 0.15 }}
                      className="h-2 w-2 rounded-full bg-emerald-500/70 dark:bg-emerald-300/70"
                    />
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div ref={messagesEndRef} />
      </div>

      <MessageActionOverlay
        open={Boolean(activeMessage && messageActionAnchorRect)}
        anchorRect={messageActionAnchorRect}
        canCopy={activeMessageContent?.type === 'text'}
        isMine={activeMessage?.sender_id === myUserId}
        isPinned={Boolean(activeMessage?.is_pinned)}
        onClose={closeMessageActions}
        onReply={() => {
          if (activeMessage) startReplyToMessage(activeMessage);
        }}
        onCopy={() => {
          if (activeMessageContent?.type === 'text') void navigator.clipboard.writeText(activeMessageContent.text);
          closeMessageActions();
        }}
        onReact={() => {
          if (activeMessage) openEmojiPicker(activeMessage.id, messageActionAnchorRect);
          closeMessageActions();
        }}
        onTogglePin={() => {
          if (activeMessage) void pinMessage(activeMessage.id, !activeMessage.is_pinned);
          closeMessageActions();
        }}
        onDelete={() => {
          if (activeMessage) void deleteMessage(activeMessage.id);
          closeMessageActions();
        }}
        onReport={() => {
          if (activeMessage) setReportTarget({ kind: 'message', id: activeMessage.id, label: 'message' });
          closeMessageActions();
        }}
      />

      <ContentReportDialog target={reportTarget} onClose={() => setReportTarget(null)} />

      <EmojiReactionPopover
        open={Boolean(emojiMsgId && emojiAnchorRect)}
        anchorRect={emojiAnchorRect}
        onClose={closeEmojiPicker}
        selectedEmojis={emojiMsgId
          ? messages
              .find(message => message.id === emojiMsgId)
              ?.reactions.filter(reaction => reaction.user_id === myUserId)
              .map(reaction => reaction.emoji) || []
          : []}
        onPick={(emoji, sourceElement) => {
          if (emojiMsgId) void handleMessageReaction(emojiMsgId, emoji, sourceElement);
        }}
      />

      {createPortal(
        <AnimatePresence>
          {reactionFlight && (
            <ReactionFlightAnimation
              key={reactionFlight.token}
              flight={reactionFlight}
              fixed
              onComplete={() => handleReactionFlightComplete(reactionFlight)}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}

      {directMessagesBlocked && !showInfo && (
        <div className="border-t border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs font-semibold text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
          Direct messages are blocked. Open chat details to unblock this person.
        </div>
      )}
      {!directMessagesBlocked && !showInfo && !showEventDetail && !detailsSheetOpen && (
        <>
          <InputBar
            key={conv.id}
            conversationId={conv.id}
            onSend={handleSend}
            replyTo={replyTo?.id ?? null}
            replyPreview={replyTo?.preview ?? null}
            onCancelReply={() => setReplyTo(null)}
            onTyping={handleTyping}
            mentionProfiles={mentionProfiles}
            eventDetails={eventCommandDetails}
          />
        </>
      )}

      {/* Image lightbox */}
      <AnimatePresence>
        {previewImageUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90"
            onClick={() => setPreviewImageUrl(null)}
          >
            <motion.img
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              src={previewImageUrl}
              alt="Preview"
              className="max-w-full max-h-full object-contain select-none"
            />
            <button
              className="absolute top-safe right-4 text-white bg-black/60 rounded-full p-3 transition-colors active:bg-black/80"
              style={{ top: 'max(env(safe-area-inset-top, 0px), 16px)' }}
              onClick={() => setPreviewImageUrl(null)}
            >
              <X className="h-6 w-6" />
            </button>
            {usesNativeAndroidFiles() && (
              <div className="absolute bottom-6 right-4 flex gap-2" onClick={event => event.stopPropagation()}>
                <button type="button" onClick={() => void runAttachmentAction('save', { url: previewImageUrl, name: attachmentName(previewImageUrl) }, toast)} className="rounded-full bg-black/65 p-3 text-white" aria-label="Save image"><Download className="h-5 w-5" /></button>
                <button type="button" onClick={() => void runAttachmentAction('share', { url: previewImageUrl, name: attachmentName(previewImageUrl) }, toast)} className="rounded-full bg-black/65 p-3 text-white" aria-label="Share image"><Share2 className="h-5 w-5" /></button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* File preview modal */}
      <AnimatePresence>
        {previewFile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex flex-col bg-black/90"
          >
            <div className="flex items-center justify-between px-4 py-3 bg-black/60 shrink-0">
              <span className="text-white text-[14px] font-medium truncate max-w-[70%]">{previewFile.name}</span>
              <div className="flex items-center gap-3">
                <a
                  href={previewFile.url}
                  download={previewFile.name}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={event => {
                    if (!usesNativeAndroidFiles()) return;
                    event.preventDefault();
                    void runAttachmentAction('save', previewFile, toast);
                  }}
                  className="text-white/70 hover:text-white transition-colors"
                  title="Download"
                >
                  <Download className="h-5 w-5" />
                </a>
                <button
                  className="text-white/70 hover:text-white transition-colors"
                  onClick={() => setPreviewFile(null)}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0">
              <iframe
                src={(() => {
                  const ext = previewFile.name.split('.').pop()?.toLowerCase() || '';
                  if (['doc','docx','xls','xlsx','ppt','pptx','txt','csv'].includes(ext))
                    return `https://docs.google.com/viewer?url=${encodeURIComponent(previewFile.url)}&embedded=true`;
                  return previewFile.url;
                })()}
                className="w-full h-full border-0"
                title={previewFile.name}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {reactionDetailsMessage && (
          <ReactionDetailsSheet
            message={reactionDetailsMessage}
            members={conv.members}
            myUserId={myUserId}
            onClose={() => setReactionDetailsMessageId(null)}
            onToggleReaction={toggleReaction}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {seenDetailsMessage && seenDetailsSeers.length > 0 && (
          <SeenDetailsSheet
            message={seenDetailsMessage}
            seers={seenDetailsSeers}
            members={conv.members}
            myUserId={myUserId}
            onClose={() => setSeenDetailsMessageId(null)}
          />
        )}
      </AnimatePresence>

      {/* Event detail slide-over — sits above info panel */}
      <div className="absolute inset-0 z-30 overflow-hidden pointer-events-none">
        <AnimatePresence>
          {showEventDetail && conv.event_id && (
            <motion.div
              initial={{ x: '100%', opacity: 0.96, borderTopLeftRadius: 30, borderBottomLeftRadius: 30, boxShadow: mobilePanelShadow }}
              animate={{ x: 0, opacity: 1, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, boxShadow: mobilePanelShadow }}
              exit={{ x: '100%', opacity: 0.96, borderTopLeftRadius: 30, borderBottomLeftRadius: 30, boxShadow: mobilePanelShadow }}
              transition={mobilePanelTransition}
              className="absolute inset-0 flex h-full min-h-0 flex-col pointer-events-auto overflow-hidden bg-white will-change-transform dark:bg-[#111013] lg:rounded-none lg:shadow-none"
            >
              <EventDetailPanel
                eventId={conv.event_id}
                mode={eventPanelMode}
                focusedSongId={focusedSetlistSongId}
                onClose={() => setShowEventDetail(false)}
                onViewFullEvent={() => { setShowEventDetail(false); navigate(`/events/${conv.event_id}`); }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Info panel slide-over — absolute inset, clips its own overflow */}
      <div className="absolute inset-0 z-20 overflow-hidden pointer-events-none">
        <AnimatePresence>
          {showInfo && (
            <motion.div
              initial={{ x: '100%', opacity: 0.96, borderTopLeftRadius: 30, borderBottomLeftRadius: 30, boxShadow: mobilePanelShadow }}
              animate={{ x: 0, opacity: 1, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, boxShadow: mobilePanelShadow }}
              exit={{ x: '100%', opacity: 0.96, borderTopLeftRadius: 30, borderBottomLeftRadius: 30, boxShadow: mobilePanelShadow }}
              transition={mobilePanelTransition}
              className="absolute inset-0 pointer-events-auto overflow-hidden bg-white will-change-transform dark:bg-[#111013] lg:rounded-none lg:shadow-none"
            >
              <ConvInfoPanel
                conv={conv}
                messages={messages}
                myUserId={myUserId}
                onClose={() => setShowInfo(false)}
                onBack={() => { setShowInfo(false); onBack(); }}
                onScrollToMessage={scrollToMessage}
                onConvUpdate={onConvUpdate}
                onRequestDelete={onRequestDelete}
                onDeleteAsCreator={onDeleteAsCreator}
                onRenameGroup={onRenameGroup}
                onAddMembers={onAddMembers}
                onUpdateGroupPhoto={onUpdateGroupPhoto}
                isBlocked={directMessagesBlocked}
                onBlockChange={blocked => setBlockedUserId(blocked ? directMemberId : null)}
                onReportUser={(userId, label) => setReportTarget({ kind: 'user', id: userId, label })}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

// ─── Empty State ─────────────────────────────────────────────────────────────

function EmptyState({ onNew, className = '' }: { onNew: React.MouseEventHandler<HTMLButtonElement>; className?: string }) {
  return (
    <div className={`flex flex-col items-center justify-center h-full text-center px-8 ${className}`}>
      <div className="h-16 w-16 rounded-3xl bg-emerald-50 dark:bg-emerald-500/[0.1] flex items-center justify-center mb-4">
        <MessageCircle className="h-8 w-8 text-emerald-500 dark:text-emerald-400" />
      </div>
      <h2 className="text-[17px] font-bold text-gray-900 dark:text-white mb-2">Your Messages</h2>
      <p className="text-[13px] text-gray-400 dark:text-white/35 leading-relaxed mb-5">
        Send private messages to your team members. Conversations are only visible to members.
      </p>
      <button aria-haspopup="dialog"
        onClick={onNew}
        className="glass-action glass-accent flex items-center gap-2 px-5 py-2.5 text-[13px] font-semibold"
      >
        <Plus className="h-4 w-4" /> New Message
      </button>
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────

function useIsDesktop() {
  const getIsDesktop = () => window.matchMedia('(min-width: 1024px)').matches;
  const [isDesktop, setIsDesktop] = useState(getIsDesktop);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return isDesktop;
}

function useMessagesKeyboardInset(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.documentElement.classList.add('messages-chat-active');
    document.body.classList.add('messages-chat-active');
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const isIPhone = isIosDevice() && document.documentElement.dataset.ipadLayout !== 'true';
    let trackingComposer = false;
    let restingViewportHeight = Math.max(window.innerHeight, window.visualViewport?.height || 0);

    const setInset = () => {
      const composerFocused =
        document.activeElement instanceof HTMLTextAreaElement ||
        (document.activeElement instanceof HTMLElement && document.activeElement.dataset.chatComposer === 'true');
      const viewport = window.visualViewport;
      if (isIPhone) restingViewportHeight = window.innerHeight;
      const rawKeyboardInset = viewport
        ? Math.max(0, restingViewportHeight - viewport.height - viewport.offsetTop)
        : 0;
      const isPhoneViewport = document.documentElement.hasAttribute('data-phone-layout') || window.matchMedia('(max-width: 600px)').matches;
      if (!composerFocused || rawKeyboardInset < 80) {
        restingViewportHeight = Math.max(restingViewportHeight, window.innerHeight, viewport?.height || 0);
      }
      // iPhone Safari can pan by the entire keyboard height, leaving zero bottom
      // inset. Keep following the visible top even then, and through dismissal
      // when the field blurs before the viewport returns to full height.
      const keyboardOpen = isIPhone && viewport
        ? (composerFocused || trackingComposer) &&
          (window.innerHeight - viewport.height > 1 || viewport.offsetTop > 0)
        : composerFocused && rawKeyboardInset > (isPhoneViewport ? 24 : 120);
      trackingComposer = keyboardOpen;
      const keyboardInset = keyboardOpen ? rawKeyboardInset : 0;
      document.documentElement.classList.toggle('messages-keyboard-open', keyboardOpen);
      if (keyboardOpen && viewport) {
        document.documentElement.style.setProperty('--messages-viewport-height', `${Math.round(viewport.height)}px`);
        document.documentElement.style.setProperty(
          '--messages-viewport-offset-top',
          `${isPhoneViewport ? Math.round(viewport.offsetTop) : 0}px`,
        );
      } else {
        document.documentElement.style.removeProperty('--messages-viewport-height');
        document.documentElement.style.removeProperty('--messages-viewport-offset-top');
      }
      document.documentElement.style.setProperty('--messages-keyboard-inset', `${Math.round(keyboardInset)}px`);
      if (!isPhoneViewport) window.scrollTo(0, 0);
      window.dispatchEvent(new Event('messages-keyboard-inset-change'));
    };

    setInset();
    window.visualViewport?.addEventListener('resize', setInset);
    window.visualViewport?.addEventListener('scroll', setInset);
    window.addEventListener('resize', setInset);
    window.addEventListener('focusin', setInset);
    window.addEventListener('focusout', setInset);
    window.addEventListener('pageshow', setInset);
    document.addEventListener('visibilitychange', setInset);

    return () => {
      window.visualViewport?.removeEventListener('resize', setInset);
      window.visualViewport?.removeEventListener('scroll', setInset);
      window.removeEventListener('resize', setInset);
      window.removeEventListener('focusin', setInset);
      window.removeEventListener('focusout', setInset);
      window.removeEventListener('pageshow', setInset);
      document.removeEventListener('visibilitychange', setInset);
      document.documentElement.style.removeProperty('--messages-keyboard-inset');
      document.documentElement.style.removeProperty('--messages-viewport-height');
      document.documentElement.style.removeProperty('--messages-viewport-offset-top');
      document.documentElement.classList.remove('messages-keyboard-open');
      document.documentElement.classList.remove('messages-chat-active');
      document.body.classList.remove('messages-chat-active');
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [active]);
}

function useDisableChatEdgeBackSwipe(active: boolean) {
  useEffect(() => {
    if (!active) return;

    const edgeThreshold = 36;
    let gestureStart: { x: number; y: number } | null = null;
    let blockingEdgeSwipe = false;

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        gestureStart = null;
        blockingEdgeSwipe = false;
        return;
      }

      const touch = event.touches[0];
      gestureStart = touch.clientX <= edgeThreshold
        ? { x: touch.clientX, y: touch.clientY }
        : null;
      blockingEdgeSwipe = false;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!gestureStart || event.touches.length !== 1) return;

      const touch = event.touches[0];
      const deltaX = touch.clientX - gestureStart.x;
      const deltaY = touch.clientY - gestureStart.y;
      const isBackSwipe = deltaX > 8 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2;

      if (!isBackSwipe && !blockingEdgeSwipe) return;
      blockingEdgeSwipe = true;
      event.preventDefault();
    };

    const clearGesture = () => {
      gestureStart = null;
      blockingEdgeSwipe = false;
    };

    window.addEventListener('touchstart', handleTouchStart, { capture: true, passive: true });
    window.addEventListener('touchmove', handleTouchMove, { capture: true, passive: false });
    window.addEventListener('touchend', clearGesture, { capture: true });
    window.addEventListener('touchcancel', clearGesture, { capture: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart, { capture: true });
      window.removeEventListener('touchmove', handleTouchMove, { capture: true });
      window.removeEventListener('touchend', clearGesture, { capture: true });
      window.removeEventListener('touchcancel', clearGesture, { capture: true });
    };
  }, [active]);
}

export function Messages() {
  const { conversationId: paramConvId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();
  const { user, profile, isLeader, isOrgAdmin, isAdmin, isPlatformOwner } = useAuth();
  const { toast } = useToast();

  const isDesktop = useIsDesktop();
  const [selectedConvId, setSelectedConvId] = useState<string | null>(paramConvId ?? null);
  const [search, setSearch] = useState('');
  const [newMsgOpen, setNewMsgOpen] = useState(false);
  const openNewMessage = (event: React.MouseEvent<HTMLButtonElement>) => {
    // Touch browsers may leave the conversation search focused after a tap.
    event.currentTarget.focus({ preventScroll: true });
    setNewMsgOpen(true);
  };
  const closeNewMessage = useCallback(() => setNewMsgOpen(false), []);
  const [draftRevision, setDraftRevision] = useState(0);
  const [conversationActions, setConversationActions] = useState<Conversation | null>(null);
  const [conversationActionBusy, setConversationActionBusy] = useState(false);

  const {
    conversations,
    loading: convsLoading,
    refresh,
    createDirectConversation,
    createGroupConversation,
    createEventConversation,
    requestDeleteConversation,
    confirmDeleteConversation,
    deleteConversationAsCreator,
    renameGroupConversation,
    addGroupConversationMembers,
    updateGroupConversationPhoto,
    discardEmptyConversation,
    archiveConversationForMe,
    archiveConversationForEveryone,
    leaveConversation,
  } = useConversations();
  useMessagesKeyboardInset(Boolean(selectedConvId));
  useDisableChatEdgeBackSwipe(!isDesktop && Boolean(selectedConvId));

  const myUserId = user?.id ?? '';
  useChatMediaUrls(conversations.flatMap(conv => conv.photo_url ? [conv.photo_url] : []), myUserId);

  const visibleConversations = conversations.filter(c => c.last_message);

  const filteredConvs = visibleConversations
    .filter(c => {
      if (!search.trim()) return true;
      const name = getConvName(c, myUserId).toLowerCase();
      return name.includes(search.toLowerCase());
    })
    .sort((a, b) => Number(b.unread_count > 0) - Number(a.unread_count > 0));
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const enableSwipe = usePhoneLayout();
  const ChatArchiveIcon = enableSwipe ? Archive : Pin;
  useEffect(() => {
    if (!swipedId) return;
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-conversation-swipe="open"]')) setSwipedId(null);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () => document.removeEventListener('pointerdown', closeOutside, true);
  }, [swipedId]);
  useEffect(() => { setSwipedId(null); }, [selectedConvId, search, enableSwipe]);

  const opener = useMemo(() => usesSessionLists() && user?.id && profile?.org_id
    ? createChatOpener() : undefined, [user?.id, profile?.org_id]);
  useEffect(() => () => opener?.clear(), [opener]);
  useEffect(() => {
    if (paramConvId && convsLoading) opener?.start(paramConvId);
  }, [paramConvId, convsLoading, opener]);

  const selectedConv = conversations.find(c => c.id === selectedConvId) ?? null;

  useLayoutEffect(() => {
    if (paramConvId) {
      setSelectedConvId(paramConvId);
      return;
    }
    setSelectedConvId(null);
  }, [paramConvId]);

  useEffect(() => {
    if (!selectedConvId || convsLoading) return;
    if (conversations.some(c => c.id === selectedConvId)) return;
    setSelectedConvId(null);
    navigate('/messages', { replace: true });
  }, [conversations, convsLoading, navigate, selectedConvId]);

  const selectConversation = (id: string) => {
    if (id !== selectedConvId) opener?.start(id);
    setSelectedConvId(id);
    navigate(`/messages/${id}`);
  };

  const handleBack = async () => {
    const selected = conversations.find(c => c.id === selectedConvId);
    if (selected && !selected.last_message) {
      await discardEmptyConversation(selected.id);
    }
    setSelectedConvId(null);
    navigate('/messages', { replace: true });
  };

  const handleNewMessage = async (otherUserId: string) => {
    const id = await createDirectConversation(otherUserId);
    if (id) selectConversation(id);
  };

  const handleNewGroup = async (userIds: string[], groupName: string) => {
    const id = await createGroupConversation(userIds, groupName);
    if (id) selectConversation(id);
  };

  const handleNewEventChat = async (eventId: string, adminOnlyTest: boolean) => {
    const id = await createEventConversation(eventId, adminOnlyTest);
    if (!id) {
      toast('error', adminOnlyTest ? 'Could not create the admin-only test chat.' : 'Could not create the event chat.');
      return false;
    }
    selectConversation(id);
    return true;
  };

  const finishConversationAction = async (action: () => Promise<boolean>, successMessage: string, target = conversationActions) => {
    if (!target || conversationActionBusy) return;
    setConversationActionBusy(true);
    const affectedId = target.id;
    const ok = await action();
    setConversationActionBusy(false);
    if (!ok) return toast('error', 'That chat action could not be completed.');
    setConversationActions(null);
    if (selectedConvId === affectedId) {
      setSelectedConvId(null);
      navigate('/messages', { replace: true });
    }
    toast('success', successMessage);
  };

  const mobileChatIsOpen = Boolean(selectedConvId);
  const showConversationList = isDesktop || !mobileChatIsOpen;
  const showChatPane = isDesktop || mobileChatIsOpen;

  useEffect(() => {
    document.documentElement.classList.add('messages-page-active');
    document.body.classList.add('messages-page-active');
    return () => {
      document.documentElement.classList.remove('messages-page-active');
      document.body.classList.remove('messages-page-active');
    };
  }, []);

  useEffect(() => {
    const refreshDraftPreviews = () => setDraftRevision(revision => revision + 1);
    window.addEventListener(MESSAGE_DRAFT_CHANGED_EVENT, refreshDraftPreviews);
    window.addEventListener('storage', refreshDraftPreviews);
    return () => {
      window.removeEventListener(MESSAGE_DRAFT_CHANGED_EVENT, refreshDraftPreviews);
      window.removeEventListener('storage', refreshDraftPreviews);
    };
  }, []);

  useLayoutEffect(() => {
    if (!isDesktop) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [isDesktop, selectedConvId]);

  return (
    <div
      className="desktop-chat-workspace relative flex h-full min-h-0 w-full overflow-hidden bg-white dark:bg-[#101010] lg:bg-[#f5f5f7] lg:dark:bg-[#0d0d0f] lg:p-4"
      style={isDesktop ? { paddingTop: 'calc(72px + var(--desktop-safe-area-top, 0px) + var(--app-reminders-height, 0px) + 1rem)' } : undefined}
    >
      <div className="contents lg:relative lg:flex lg:h-full lg:flex-1 lg:min-h-0 lg:overflow-hidden lg:rounded-[2rem] lg:border lg:border-black/[0.06] lg:bg-white lg:shadow-[0_24px_80px_-52px_rgba(15,23,42,0.85)] lg:ring-1 lg:ring-white/70 dark:lg:border-white/[0.07] dark:lg:bg-[#111013] dark:lg:ring-white/[0.04]">
        <div className="pointer-events-none absolute inset-x-10 top-0 z-10 hidden h-px bg-gradient-to-r from-transparent via-white/90 to-transparent dark:via-white/[0.12] lg:block" />

      {/* ── Left: Conversation list ── */}
      <AnimatePresence initial={false}>
        {showConversationList && (
        <motion.div
          key="conversation-list"
          className={`relative z-[1] flex min-h-0 flex-col bg-white dark:bg-[#101010] lg:border-r lg:border-gray-100 dark:lg:border-white/[0.06] lg:bg-white/96 dark:lg:bg-[#111013]/96 ${
            isDesktop ? 'h-full w-[320px] min-w-[320px] shrink-0 relative' : 'fixed inset-0 z-10 h-[100svh] h-[100dvh] w-[100dvw] max-w-none will-change-transform'
          }`}
          style={isDesktop ? undefined : { paddingTop: 'var(--app-reminders-height, 0px)' }}
          initial={isDesktop ? false : { x: 0, opacity: 1 }}
          animate={isDesktop ? undefined : { x: 0, opacity: 1 }}
          exit={isDesktop ? undefined : { x: 0, opacity: 1 }}
          transition={isDesktop ? undefined : mobilePanelTransition}
        >
        {/* List header */}
        <div
          className="relative z-20 shrink-0 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+10px)] sm:pt-[max(env(safe-area-inset-top),1rem)] lg:bg-white/96 lg:backdrop-blur-xl dark:lg:bg-[#111013]/96 lg:pt-4"
        >
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-[20px] font-bold text-gray-900 dark:text-white tracking-[-0.02em]">Chat</h1>
            <button aria-haspopup="dialog"
              type="button"
              onClick={openNewMessage}
              aria-label="Start a new message"
              className="glass-action glass-accent flex h-11 w-11 items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-center gap-2 h-10 px-3 rounded-xl bg-gray-100 dark:bg-white/[0.06] border border-gray-200/60 dark:border-white/[0.05]">
            <Search className="h-3.5 w-3.5 text-gray-400 dark:text-white/25 shrink-0" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="Search conversations"
              placeholder="Search conversations…"
              className="flex-1 text-[13px] bg-transparent text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-white/25 outline-none"
            />
          </div>
        </div>

        {/* Conversations */}
        <div onScroll={swipedId ? () => setSwipedId(null) : undefined} className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white px-2 dark:bg-[#101010] lg:dark:bg-[#111013]" style={{ paddingBottom: 'calc(64px + env(safe-area-inset-bottom) + 1rem)' }}>
          {convsLoading && (
            <div className="flex justify-center py-8" role="status" aria-label="Loading conversations">
              <span className="h-5 w-5 border-2 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" />
            </div>
          )}
          {!convsLoading && !search && filteredConvs.length === 0 && (
            <EmptyState onNew={openNewMessage} className="min-h-[420px] pb-12" />
          )}
          {!convsLoading && search && filteredConvs.length === 0 && (
            <div className="text-center py-12">
              <MessageCircle className="h-8 w-8 text-gray-300 dark:text-white/10 mx-auto mb-3" />
              <p className="text-[13px] text-gray-400 dark:text-white/30">No conversations match</p>
            </div>
          )}
          {filteredConvs.map(c => (
            <ConvItem
              key={c.id}
              conv={c}
              selected={c.id === selectedConvId}
              myUserId={myUserId}
              draft={draftRevision >= 0 ? readMessageDraft(myUserId, c.id) : ''}
              onPrepare={opener ? () => opener.start(c.id) : undefined}
              onSelect={() => selectConversation(c.id)}
              onOptions={() => { setSwipedId(null); setConversationActions(c); }}
              swipe={enableSwipe ? {
                open: swipedId === c.id,
                busy: conversationActionBusy,
                setOpen: expanded => setSwipedId(expanded ? c.id : null),
                archive: () => {
                  setSwipedId(null);
                  void finishConversationAction(() => archiveConversationForMe(c.id), 'Chat archived for you.', c);
                },
              } : undefined}
            />
          ))}
        </div>
        </motion.div>
        )}
      </AnimatePresence>

      {/* ── Right: Chat window ── */}
      <AnimatePresence initial={false}>
        {showChatPane && (
        <motion.div
          key="chat-pane"
          className={`relative z-[1] flex min-h-0 flex-col ${isDesktop ? 'h-full flex-1 min-w-0' : 'mobile-chat-pane left-0 top-0 z-20 w-[100dvw] max-w-none will-change-transform'}`}
          initial={isDesktop ? false : { x: '100%', opacity: 0.96, borderTopLeftRadius: 30, borderBottomLeftRadius: 30, boxShadow: mobilePanelShadow }}
          animate={isDesktop ? undefined : { x: 0, opacity: 1, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, boxShadow: mobilePanelShadow }}
          exit={isDesktop ? undefined : { x: '100%', opacity: 0.96, borderTopLeftRadius: 30, borderBottomLeftRadius: 30, boxShadow: mobilePanelShadow }}
          transition={isDesktop ? undefined : mobilePanelTransition}
          style={isDesktop ? undefined : { overflow: 'visible', zIndex: 2147483000 }}
        >
        <AnimatePresence mode={isDesktop ? 'wait' : 'sync'} initial={false}>
          {selectedConv ? (
            isDesktop ? (
              <motion.div
                key={selectedConv.id}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="flex flex-col h-full min-h-0"
              >
                <ChatWindow
                  conv={selectedConv}
                  opener={opener}
                  myUserId={myUserId}
                  onBack={handleBack}
                  onConvUpdate={refresh}
                  onRequestDelete={requestDeleteConversation}
                  onConfirmDelete={confirmDeleteConversation}
                  onDeleteAsCreator={deleteConversationAsCreator}
                  onRenameGroup={renameGroupConversation}
                  onAddMembers={addGroupConversationMembers}
                  onUpdateGroupPhoto={updateGroupConversationPhoto}
                />
              </motion.div>
            ) : (
              <div key={selectedConv.id} className="flex flex-col h-full min-h-0">
              <ChatWindow
                conv={selectedConv}
                opener={opener}
                myUserId={myUserId}
                onBack={handleBack}
                onConvUpdate={refresh}
                onRequestDelete={requestDeleteConversation}
                onConfirmDelete={confirmDeleteConversation}
                onDeleteAsCreator={deleteConversationAsCreator}
                onRenameGroup={renameGroupConversation}
                onAddMembers={addGroupConversationMembers}
                onUpdateGroupPhoto={updateGroupConversationPhoto}
              />
              </div>
            )
          ) : selectedConvId && convsLoading ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-center justify-center h-full"
              role="status"
              aria-label="Loading conversation"
            >
              <span className="h-6 w-6 border-2 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" />
            </motion.div>
          ) : isDesktop ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="h-full"
            >
              <EmptyState onNew={openNewMessage} />
            </motion.div>
          ) : (
            <div className="hidden" />
          )}
        </AnimatePresence>
        </motion.div>
        )}
      </AnimatePresence>
      </div>

      <NewMessageModal
        open={newMsgOpen}
        onClose={closeNewMessage}
        onSelect={handleNewMessage}
        onCreateGroup={handleNewGroup}
        onCreateEventChat={handleNewEventChat}
        currentUserId={myUserId}
        canCreateAdminTestChat={isOrgAdmin || isAdmin || isPlatformOwner}
      />
      <Modal open={Boolean(conversationActions)} onClose={() => !conversationActionBusy && setConversationActions(null)} title="Chat Options" size="sm" mobileView="dialog" dialogClassName="chat-options">
        {conversationActions && (
          <div className={enableSwipe ? undefined : 'space-y-2 p-1'}>
            <p className={enableSwipe ? 'mb-1 truncate px-2 text-sm font-medium text-gray-600 dark:text-[#aeaeb2]' : 'mb-4 truncate text-sm font-semibold text-gray-900 dark:text-white'}>
              {getConvName(conversationActions, myUserId)}
            </p>
            <button type="button" disabled={conversationActionBusy} onClick={() => finishConversationAction(() => archiveConversationForMe(conversationActions.id), 'Chat archived for you.')} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/[0.06]"><ChatArchiveIcon className={enableSwipe ? 'text-purple-600 dark:text-purple-400' : 'h-4 w-4 text-emerald-500'} /> Archive for Me</button>
            {conversationActions.type === 'group' && conversationActions.created_by !== myUserId && (
              <button type="button" disabled={conversationActionBusy} onClick={() => finishConversationAction(() => leaveConversation(conversationActions.id), 'You left the chat.')} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/[0.06]"><LogOut className="h-4 w-4 text-amber-500" /> Leave Chat</button>
            )}
            {isLeader && (
              <button type="button" disabled={conversationActionBusy} onClick={() => finishConversationAction(() => archiveConversationForEveryone(conversationActions.id), 'Chat archived for everyone.')} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/[0.06]"><ChatArchiveIcon className="h-4 w-4 text-amber-500" /> Archive for Everyone</button>
            )}
            {conversationActions.type !== 'event' && conversationActions.created_by === myUserId && (
              <button type="button" disabled={conversationActionBusy} onClick={async () => {
                setConversationActionBusy(true);
                const ok = conversationActions.type === 'group' ? await deleteConversationAsCreator(conversationActions.id) : await requestDeleteConversation(conversationActions.id);
                setConversationActionBusy(false);
                if (!ok) return toast('error', 'Could not delete this chat.');
                setConversationActions(null);
                toast('success', conversationActions.type === 'group' ? 'Chat deleted.' : 'Delete request sent.');
              }} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-red-500 hover:bg-red-500/10 disabled:opacity-50"><Trash2 className="h-4 w-4" /> Delete Chat</button>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
