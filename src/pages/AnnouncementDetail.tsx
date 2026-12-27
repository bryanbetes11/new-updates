import { isDesktopLayout } from '../hooks/usePhoneLayout';
import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation, type Location } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { motion, AnimatePresence, useReducedMotion, type Variants } from 'framer-motion';
import {
  ArrowLeft, Eye, MessageCircle, Send,
  AlertTriangle, AlertCircle, Image, Pencil, Trash2, MoreVertical, Lock,
  CornerDownRight, X, ChevronLeft, Megaphone, Smile, Flag
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { announcementImageUrl, useAnnouncementImages } from '../lib/announcementMedia';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { PageLoader } from '../components/LoadingSpinner';
import { Modal } from '../components/Modal';
import { ContentReportDialog, type ReportTarget } from '../components/ContentReportDialog';
import { Select } from '../components/Select';
import { Avatar } from '../components/Avatar';
import { FormattedText } from '../components/FormattedText';
import { MentionTextarea } from '../components/MentionTextarea';
import { EmojiReactionPicker, type ReactionEmoji } from '../components/EmojiReactionPicker';
import { AnnouncementReactions } from '../components/AnnouncementReactions';
import { ReactionFlightAnimation, type ReactionFlightPath } from '../components/ReactionFlightAnimation';
import { useSmartBack } from '../lib/navigationHistory';
import { groupEmojiReactions } from '../lib/reactions';
import { playInteractionSound } from '../lib/interactionSounds';
import type { Announcement, AnnouncementComment, AnnouncementCommentReaction, AnnouncementView } from '../types';

interface ContentBlock {
  type: 'text' | 'image';
  content: string;
}

type AnnouncementWithBlocks = Announcement & {
  content_blocks?: ContentBlock[];
  is_leaders_only?: boolean;
};

type CommentReactionFlight = ReactionFlightPath & {
  commentId: string;
  token: number;
};

const PRIORITY_CONFIG = {
  urgent: {
    badge: 'bg-red-50 dark:bg-red-500/[0.12] text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/25',
    accent: 'rgba(239,68,68,0.13)',
    accentBorder: 'rgba(239,68,68,0.22)',
    eyebrow: 'text-red-600 dark:text-red-400',
    icon: AlertCircle,
    iconColor: 'text-red-500',
    label: 'Urgent',
  },
  high: {
    badge: 'bg-amber-50 dark:bg-amber-500/[0.12] text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-500/25',
    accent: 'rgba(245,158,11,0.10)',
    accentBorder: 'rgba(245,158,11,0.22)',
    eyebrow: 'text-amber-600 dark:text-amber-400',
    icon: AlertTriangle,
    iconColor: 'text-amber-500',
    label: 'High',
  },
  normal: {
    badge: '',
    accent: null as string | null,
    accentBorder: null as string | null,
    eyebrow: 'text-amber-600 dark:text-amber-400/80',
    icon: null,
    iconColor: '',
    label: 'Normal',
  },
};

interface SwipeState {
  startX: number;
  currentX: number;
  swiping: boolean;
}

function CommentItem({
  comment,
  replies,
  user,
  editingCommentId,
  editCommentContent,
  setEditCommentContent,
  savingComment,
  onReply,
  onEdit,
  onSaveEdit,
  onCancelEdit,
  onDelete,
  onReport,
  reactionPickerCommentId,
  pendingReactionReveal,
  reactionLanding,
  reactionFlight,
  onToggleReactionPicker,
  onReact,
  onReactionFlightComplete,
  isReply,
}: {
  comment: AnnouncementComment;
  replies: AnnouncementComment[];
  user: { id: string } | null;
  editingCommentId: string | null;
  editCommentContent: string;
  setEditCommentContent: (v: string) => void;
  savingComment: boolean;
  onReply: (c: AnnouncementComment) => void;
  onEdit: (id: string, content: string) => void;
  onSaveEdit: (id: string) => void;
  onCancelEdit: () => void;
  onDelete: (id: string) => void;
  onReport: (id: string) => void;
  reactionPickerCommentId: string | null;
  pendingReactionReveal: { commentId: string; emoji: string } | null;
  reactionLanding: { commentId: string; emoji: string; token: number } | null;
  reactionFlight: CommentReactionFlight | null;
  onToggleReactionPicker: (id: string) => void;
  onReact: (comment: AnnouncementComment, emoji: ReactionEmoji, sourceElement?: HTMLElement) => void;
  onReactionFlightComplete: (flight: CommentReactionFlight) => void;
  isReply?: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const swipeRef = useRef<SwipeState>({ startX: 0, currentX: 0, swiping: false });
  const containerRef = useRef<HTMLDivElement>(null);
  const isOwn = user?.id === comment.user_id;
  const isAwaitingReactionLanding = pendingReactionReveal?.commentId === comment.id;
  const visibleReactions = isAwaitingReactionLanding
    ? (comment.announcement_comment_reactions || []).filter(reaction => !(
        reaction.user_id === user?.id && reaction.emoji === pendingReactionReveal.emoji
      ))
    : (comment.announcement_comment_reactions || []);
  const reactionGroups = groupEmojiReactions(visibleReactions);
  const needsLandingPlaceholder = Boolean(
    isAwaitingReactionLanding
    && !reactionGroups.some(reaction => reaction.emoji === pendingReactionReveal?.emoji)
  );
  const isReactionPickerOpen = reactionPickerCommentId === comment.id;
  const REVEAL_THRESHOLD = 72;

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (!isOwn) return;
    swipeRef.current = { startX: e.touches[0].clientX, currentX: e.touches[0].clientX, swiping: true };
  }, [isOwn]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!swipeRef.current.swiping || !isOwn) return;
    const dx = swipeRef.current.startX - e.touches[0].clientX;
    swipeRef.current.currentX = e.touches[0].clientX;
    if (dx > 0) {
      setSwipeOffset(Math.min(dx, REVEAL_THRESHOLD));
    } else if (revealed) {
      setSwipeOffset(Math.max(REVEAL_THRESHOLD + dx, 0));
    }
  }, [isOwn, revealed]);

  const handleTouchEnd = useCallback(() => {
    if (!isOwn) return;
    swipeRef.current.swiping = false;
    if (swipeOffset >= REVEAL_THRESHOLD * 0.6) {
      setSwipeOffset(REVEAL_THRESHOLD);
      setRevealed(true);
    } else {
      setSwipeOffset(0);
      setRevealed(false);
    }
  }, [isOwn, swipeOffset]);

  const closeSwipe = () => {
    setSwipeOffset(0);
    setRevealed(false);
  };

  return (
    <div
      data-app-nonselect="true"
      data-comment-reaction-root={comment.id}
      className={`relative ${isReply ? '' : 'border-b border-black/[0.03] dark:border-white/[0.04] last:border-0'}`}
    >
      <div className="overflow-hidden">
        <div
          ref={containerRef}
          className="relative transition-transform duration-150 ease-out"
          style={{ transform: `translateX(-${swipeOffset}px)` }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className={`flex items-start gap-3 ${isReply ? 'px-5 pl-14 py-3' : 'px-5 py-4'} hover:bg-gray-50/40 dark:hover:bg-white/[0.01] transition-colors relative`}>
            {isOwn && editingCommentId !== comment.id && !revealed && (
              <div className="sm:hidden absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-gray-300 dark:text-gray-600">
                <ChevronLeft className="h-3 w-3" />
              </div>
            )}
            <Avatar
              src={comment.profiles?.avatar_url}
              firstName={comment.profiles?.first_name || '?'}
              lastName={comment.profiles?.last_name}
              size={isReply ? 'xs' : 'sm'}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <p className="text-sm font-bold text-gray-900 dark:text-white leading-none">
                  {comment.profiles?.first_name}<span className="hidden sm:inline"> {comment.profiles?.last_name}</span>
                </p>
                <span className="text-[11px] text-gray-400 dark:text-gray-500">{format(parseISO(comment.created_at), 'MMM d, h:mm a')}</span>
                <div className="ml-auto flex items-center gap-2">
                  {editingCommentId !== comment.id && (
                    <button
                      type="button"
                      onClick={() => onToggleReactionPicker(comment.id)}
                      className="flex h-11 w-11 items-center justify-center rounded-xl text-gray-400 transition-colors hover:bg-black/[0.035] hover:text-brand-600 dark:hover:bg-white/[0.04] dark:hover:text-brand-400"
                      aria-label={`React to ${comment.profiles?.first_name || 'this'}'s comment`}
                      aria-expanded={isReactionPickerOpen}
                      aria-haspopup="menu"
                    >
                      <Smile className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {editingCommentId !== comment.id && (
                    <button
                      type="button"
                      onClick={() => onReply(comment)}
                      className="flex min-h-11 items-center gap-1 rounded-xl px-2 text-[11px] text-gray-400 transition-colors hover:bg-black/[0.035] hover:text-brand-600 dark:hover:bg-white/[0.04] dark:hover:text-brand-400"
                    >
                      <CornerDownRight className="h-3 w-3" /> Reply
                    </button>
                  )}
                  {!isOwn && editingCommentId !== comment.id && (
                    <button aria-haspopup="dialog" type="button" onClick={() => onReport(comment.id)} className="flex min-h-11 items-center gap-1 rounded-xl px-2 text-[11px] text-gray-400 transition-colors hover:text-amber-600 dark:hover:text-amber-300" aria-label="Report comment">
                      <Flag className="h-3 w-3" /> <span className="hidden sm:inline">Report</span>
                    </button>
                  )}
                  {isOwn && editingCommentId !== comment.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => onEdit(comment.id, comment.content)}
                        className="hidden min-h-11 items-center gap-1 rounded-xl px-2 text-[11px] text-gray-400 transition-colors hover:bg-black/[0.035] hover:text-brand-600 dark:hover:bg-white/[0.04] dark:hover:text-brand-400 sm:flex"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button aria-haspopup="dialog"
                        type="button"
                        onClick={() => onDelete(comment.id)}
                        className="hidden min-h-11 items-center gap-1 rounded-xl px-2 text-[11px] text-gray-400 transition-colors hover:bg-red-500/[0.08] hover:text-red-500 dark:hover:text-red-400 sm:flex"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>


              {editingCommentId === comment.id ? (
                <div className="mt-2 space-y-2">
                  <MentionTextarea
                    value={editCommentContent}
                    onChange={setEditCommentContent}
                    className="input-field text-sm min-h-[80px] resize-none"
                    rows={3}
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={onCancelEdit}
                      className="btn-secondary text-xs px-3 py-1.5"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => onSaveEdit(comment.id)}
                      disabled={savingComment}
                      className="btn-primary text-xs px-3 py-1.5"
                    >
                      {savingComment ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                    <FormattedText text={comment.content} />
                  </p>
                  {(reactionGroups.length > 0 || needsLandingPlaceholder) && (
                    <div className="relative mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
                      {reactionGroups.map(reaction => {
                        const isActive = reaction.users.includes(user?.id || '');
                        const isLanding = reactionLanding?.commentId === comment.id && reactionLanding.emoji === reaction.emoji;
                        return (
                          <motion.button
                            key={reaction.emoji}
                            type="button"
                            onClick={() => onReact(comment, reaction.emoji as ReactionEmoji)}
                            data-reaction-emoji={reaction.emoji}
                            initial={isLanding ? { scale: 0.72, opacity: 0.35 } : false}
                            animate={isLanding
                              ? { scale: [0.72, 1.16, 0.96, 1], opacity: [0.35, 1, 1, 1] }
                              : { scale: 1, opacity: 1 }}
                            transition={isLanding
                              ? { duration: 0.36, times: [0, 0.48, 0.72, 1], ease: [0.16, 1, 0.3, 1] }
                              : { duration: 0.16 }}
                            className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-bold transition-all active:scale-95 ${
                              isActive
                                ? 'bg-brand-500/15 text-brand-700 ring-1 ring-brand-500/30 dark:text-brand-300'
                                : 'bg-gray-100 text-gray-600 ring-1 ring-gray-200/80 hover:bg-gray-200 dark:bg-white/[0.055] dark:text-white/60 dark:ring-white/[0.07] dark:hover:bg-white/[0.1]'
                            }`}
                            aria-pressed={isActive}
                            aria-label={`${isActive ? 'Remove' : 'Add'} ${reaction.emoji} reaction. ${reaction.count} total`}
                          >
                            <span>{reaction.emoji}</span>
                            <span>{reaction.count}</span>
                          </motion.button>
                        );
                      })}
                      {needsLandingPlaceholder && pendingReactionReveal && (
                        <span
                          aria-hidden="true"
                          data-reaction-emoji={pendingReactionReveal.emoji}
                          className="invisible inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-bold"
                        >
                          <span>{pendingReactionReveal.emoji}</span>
                          <span>1</span>
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {isOwn && swipeOffset > 0 && (
          <div
            className="absolute right-0 top-0 bottom-0 flex items-stretch"
            style={{ width: REVEAL_THRESHOLD }}
          >
            <button
              type="button"
              onPointerDown={() => { closeSwipe(); onEdit(comment.id, comment.content); }}
              className="flex-1 flex flex-col items-center justify-center bg-brand-500 text-white text-[10px] font-semibold gap-1 active:bg-brand-600 transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
            <button
              type="button"
              onPointerDown={() => { closeSwipe(); onDelete(comment.id); }}
              className="flex-1 flex flex-col items-center justify-center bg-red-500 text-white text-[10px] font-semibold gap-1 active:bg-red-600 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {isReactionPickerOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-3 top-14 z-40 origin-top-right"
          >
            <EmojiReactionPicker
              animateEntrance={!prefersReducedMotion}
              onPick={(emoji, event) => onReact(comment, emoji, event.currentTarget)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {reactionFlight?.commentId === comment.id && (
          <ReactionFlightAnimation
            key={reactionFlight.token}
            flight={reactionFlight}
            onComplete={() => onReactionFlightComplete(reactionFlight)}
          />
        )}
      </AnimatePresence>

      {replies.length > 0 && (
        <div className="bg-gray-50/60 dark:bg-white/[0.015]">
          {replies.map((reply, replyIdx) => {
            const isLast = replyIdx === replies.length - 1;
            return (
            <div key={reply.id} className="relative">
              {/* Vertical part of L: from top down to avatar center (24px = py-3 + half of h-6) */}
              <div
                className="absolute pointer-events-none"
                style={{
                  left: '36px',
                  top: 0,
                  height: '24px',
                  width: '1.5px',
                  background: 'rgba(156,163,175,0.3)',
                }}
              />
              {/* Horizontal nub of L */}
              <div
                className="absolute pointer-events-none"
                style={{
                  left: '36px',
                  top: '23px',
                  width: '20px',
                  height: '1.5px',
                  background: 'rgba(156,163,175,0.3)',
                }}
              />
              {/* Continuation line for non-last replies */}
              {!isLast && (
                <div
                  className="absolute pointer-events-none"
                  style={{
                    left: '36px',
                    top: '24px',
                    bottom: 0,
                    width: '1.5px',
                    background: 'rgba(156,163,175,0.3)',
                  }}
                />
              )}
              <CommentItem
                comment={reply}
                replies={[]}
                user={user}
                editingCommentId={editingCommentId}
                editCommentContent={editCommentContent}
                setEditCommentContent={setEditCommentContent}
                savingComment={savingComment}
                onReply={onReply}
                onEdit={onEdit}
                onSaveEdit={onSaveEdit}
                onCancelEdit={onCancelEdit}
                onDelete={onDelete}
                onReport={onReport}
                reactionPickerCommentId={reactionPickerCommentId}
                pendingReactionReveal={pendingReactionReveal}
                reactionLanding={reactionLanding}
                reactionFlight={reactionFlight}
                onToggleReactionPicker={onToggleReactionPicker}
                onReact={onReact}
                onReactionFlightComplete={onReactionFlightComplete}
                isReply
              />
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const blurUp = (delay = 0) => isDesktopLayout() ? {} : ({
  initial: { opacity: 0, y: 22, filter: 'blur(10px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  transition: { duration: 0.85, delay, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
});

const blockList: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.15, delayChildren: 0.48 } },
};
const blockItem: Variants = {
  hidden: { opacity: 0, y: 14, filter: 'blur(5px)' },
  visible: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.65, ease: [0.16, 1, 0.3, 1] } },
};

export function AnnouncementDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const smartBack = useSmartBack('/announcements');
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation;
  const returnToAnnouncements = () => {
    if (isDesktopLayout() && location.state?.fromList) return navigate(-1);
    if (backgroundLocation && ['/announcements', '/dashboard'].includes(backgroundLocation.pathname)) {
      navigate(`${backgroundLocation.pathname}${backgroundLocation.search}${backgroundLocation.hash}`, { replace: true });
    } else {
      smartBack();
    }
  };
  const { user } = useAuth();
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();
  const [announcement, setAnnouncement] = useState<AnnouncementWithBlocks | null>(null);
  const [comments, setComments] = useState<AnnouncementComment[]>([]);
  const [views, setViews] = useState<AnnouncementView[]>([]);
  const [newComment, setNewComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<AnnouncementComment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isLeaving, setIsLeaving] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [showDeleteCommentConfirm, setShowDeleteCommentConfirm] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editPriority, setEditPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [editContentBlocks, setEditContentBlocks] = useState<ContentBlock[]>([]);
  useAnnouncementImages([
    ...(announcement?.content_blocks?.filter(block => block.type === 'image').map(block => block.content) ?? []),
    ...editContentBlocks.filter(block => block.type === 'image').map(block => block.content),
  ], user?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editCommentContent, setEditCommentContent] = useState('');
  const [savingComment, setSavingComment] = useState(false);
  const [reactionPickerCommentId, setReactionPickerCommentId] = useState<string | null>(null);
  const [pendingReactionReveal, setPendingReactionReveal] = useState<{ commentId: string; emoji: string } | null>(null);
  const [reactionLanding, setReactionLanding] = useState<{ commentId: string; emoji: string; token: number } | null>(null);
  const [reactionFlight, setReactionFlight] = useState<CommentReactionFlight | null>(null);
  const reactionMutationsRef = useRef(new Set<string>());
  const [userProfile, setUserProfile] = useState<{ first_name: string; last_name: string; avatar_url: string | null } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);

  const loadAnnouncement = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase
      .from('announcements')
      .select('*, profiles!announcements_created_by_fkey(first_name, last_name, avatar_url), announcement_views(user_id, viewed_at, profiles!announcement_views_user_id_fkey(first_name, last_name, avatar_url))')
      .eq('id', id)
      .maybeSingle();
    setAnnouncement(data);
    setViews((data?.announcement_views || []) as AnnouncementView[]);
  }, [id]);

  const loadComments = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase
      .from('announcement_comments')
      .select('*, profiles!announcement_comments_user_id_fkey(first_name, last_name, avatar_url), announcement_comment_reactions(id, org_id, announcement_id, comment_id, user_id, emoji, created_at), reply_comment:reply_to(id, content, user_id, profiles!announcement_comments_user_id_fkey(first_name, last_name, avatar_url))')
      .eq('announcement_id', id)
      .order('created_at');
    setComments((data || []) as AnnouncementComment[]);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const init = async () => {
      await loadAnnouncement();
      setLoading(false);
      if (user) {
        await supabase.from('announcement_views').upsert(
          { announcement_id: id, user_id: user.id },
          { onConflict: 'announcement_id,user_id' }
        );
        const { data: profile } = await supabase
          .from('profiles')
          .select('first_name, last_name, avatar_url')
          .eq('id', user.id)
          .maybeSingle();
        if (profile) setUserProfile(profile);
      }
    };
    init();
  }, [id, user, loadAnnouncement]);

  useEffect(() => {
    if (!id) return;
    loadComments();

    const channel = supabase
      .channel(`announcement-comments-${id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'announcement_comments',
          filter: `announcement_id=eq.${id}`,
        },
        () => { loadComments(); }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'announcement_comment_reactions',
          filter: `announcement_id=eq.${id}`,
        },
        () => { loadComments(); }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [id, loadComments]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleComment = async () => {
    if (!user || !newComment.trim() || !id) return;
    setSubmitting(true);
    const { error } = await supabase.from('announcement_comments').insert({
      announcement_id: id,
      user_id: user.id,
      content: newComment.trim(),
      reply_to: replyingTo?.id ?? null,
    });
    setSubmitting(false);
    if (error) { toast('error', 'Failed to post comment'); return; }
    setNewComment('');
    setReplyingTo(null);
    await loadComments();
  };

  const handleDelete = async () => {
    if (!id) return;
    setDeleting(true);
    const { error } = await supabase.from('announcements').delete().eq('id', id);
    if (error) {
      toast('error', 'Failed to delete announcement');
      setDeleting(false);
      return;
    }
    toast('success', 'Announcement deleted');
    navigate('/announcements');
  };

  const handleDeleteComment = async () => {
    if (!deletingCommentId) return;
    const { error } = await supabase.from('announcement_comments').delete().eq('id', deletingCommentId);
    if (error) { toast('error', 'Failed to delete comment'); return; }
    toast('success', 'Comment deleted');
    setShowDeleteCommentConfirm(false);
    setDeletingCommentId(null);
    await loadComments();
  };

  const handleEdit = () => {
    if (!announcement) return;
    setEditTitle(announcement.title);
    setEditPriority(announcement.priority as 'normal' | 'high' | 'urgent');
    setEditContentBlocks(announcement.content_blocks || [{ type: 'text', content: announcement.content }]);
    setShowEdit(true);
    setShowMenu(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !editTitle.trim()) return;
    setSaving(true);
    const { error } = await supabase
      .from('announcements')
      .update({
        title: editTitle.trim(),
        priority: editPriority,
        content_blocks: editContentBlocks,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) {
      toast('error', 'Failed to update announcement');
      setSaving(false);
      return;
    }
    toast('success', 'Announcement updated');
    setSaving(false);
    setShowEdit(false);
    await loadAnnouncement();
  };

  const updateEditBlock = (index: number, content: string) => {
    setEditContentBlocks(prev => prev.map((b, i) => i === index ? { ...b, content } : b));
  };

  const removeEditBlock = (index: number) => {
    setEditContentBlocks(prev => prev.filter((_, i) => i !== index));
  };

  const handleEditComment = (commentId: string, content: string) => {
    setEditingCommentId(commentId);
    setEditCommentContent(content);
  };

  const handleSaveComment = async (commentId: string) => {
    if (!editCommentContent.trim()) return;
    setSavingComment(true);
    const { error } = await supabase
      .from('announcement_comments')
      .update({ content: editCommentContent.trim() })
      .eq('id', commentId);
    setSavingComment(false);
    if (error) { toast('error', 'Failed to update comment'); return; }
    toast('success', 'Comment updated');
    setEditingCommentId(null);
    setEditCommentContent('');
    await loadComments();
  };

  const startReply = (comment: AnnouncementComment) => {
    setReplyingTo(comment);
    const mentionHandle = `@${comment.profiles?.first_name}_${comment.profiles?.last_name}`;
    setNewComment(prev => {
      const base = prev.trim();
      if (base.startsWith(mentionHandle)) return prev;
      return `${mentionHandle} `;
    });
    setTimeout(() => {
      const el = commentInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 50);
  };

  const handleCommentReaction = async (comment: AnnouncementComment, emoji: ReactionEmoji, sourceElement?: HTMLElement) => {
    if (!user || !id) return;
    if (reactionMutationsRef.current.has(comment.id)) return;

    reactionMutationsRef.current.add(comment.id);
    const previousReactions = comment.announcement_comment_reactions || [];
    const existing = comment.announcement_comment_reactions?.find(
      reaction => reaction.user_id === user.id && reaction.emoji === emoji
    );
    const optimisticId = `optimistic-${comment.id}-${user.id}-${emoji}`;
    const reactionRoot = sourceElement?.closest<HTMLElement>('[data-comment-reaction-root]') || null;
    const rootRect = reactionRoot?.getBoundingClientRect();
    const sourceRect = sourceElement?.getBoundingClientRect();
    const flightOrigin = rootRect && sourceRect
      ? { x: sourceRect.left - rootRect.left + sourceRect.width / 2, y: sourceRect.top - rootRect.top + sourceRect.height / 2 }
      : null;
    const shouldAnimateFlight = !existing && !prefersReducedMotion && Boolean(reactionRoot && flightOrigin);

    if (shouldAnimateFlight) {
      setPendingReactionReveal({ commentId: comment.id, emoji });
    }

    setComments(current => current.map(item => item.id === comment.id
      ? {
          ...item,
          announcement_comment_reactions: existing
            ? (item.announcement_comment_reactions || []).filter(reaction => reaction.id !== existing.id)
            : [
                ...(item.announcement_comment_reactions || []),
                {
                  id: optimisticId,
                  org_id: '',
                  announcement_id: id,
                  comment_id: comment.id,
                  user_id: user.id,
                  emoji,
                  created_at: new Date().toISOString(),
                },
              ],
        }
      : item));

    if (shouldAnimateFlight && reactionRoot && flightOrigin) {
      window.requestAnimationFrame(() => {
        const target = Array.from(reactionRoot.querySelectorAll<HTMLElement>('[data-reaction-emoji]'))
          .find(element => element.dataset.reactionEmoji === emoji);
        if (!target) {
          setPendingReactionReveal(null);
          setReactionPickerCommentId(null);
          return;
        }
        const currentRootRect = reactionRoot.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        setReactionFlight({
          commentId: comment.id,
          emoji,
          token: Date.now(),
          from: flightOrigin,
          to: {
            x: targetRect.left - currentRootRect.left + targetRect.width / 2,
            y: targetRect.top - currentRootRect.top + targetRect.height / 2,
          },
        });
      });
    } else {
      setReactionPickerCommentId(null);
    }

    try {
      const { data, error } = existing
        ? await supabase
            .from('announcement_comment_reactions')
            .delete()
            .eq('id', existing.id)
            .select('id')
            .maybeSingle()
        : await supabase
            .from('announcement_comment_reactions')
            .insert({
              announcement_id: id,
              comment_id: comment.id,
              user_id: user.id,
              emoji,
            })
            .select('id, org_id, announcement_id, comment_id, user_id, emoji, created_at')
            .single();

      if (error || (existing && !data)) {
        throw error || new Error('The reaction was not removed.');
      }

      if (!existing && data) {
        setComments(current => current.map(item => item.id === comment.id
          ? {
              ...item,
              announcement_comment_reactions: (item.announcement_comment_reactions || []).map(reaction =>
                reaction.id === optimisticId ? data as AnnouncementCommentReaction : reaction
              ),
            }
          : item));
      }
      if (existing) playInteractionSound('reactionRemove');
      else if (!shouldAnimateFlight) playInteractionSound('reactionLand');
    } catch (error) {
      console.error('Update announcement comment reaction error:', error);
      setComments(current => current.map(item => item.id === comment.id
        ? { ...item, announcement_comment_reactions: previousReactions }
        : item));
      setReactionFlight(current => current?.commentId === comment.id ? null : current);
      setPendingReactionReveal(current => current?.commentId === comment.id ? null : current);
      setReactionLanding(current => current?.commentId === comment.id ? null : current);
      setReactionPickerCommentId(null);
      toast('error', 'Could not update reaction');
    } finally {
      reactionMutationsRef.current.delete(comment.id);
      await loadComments();
    }
  };

  const handleReactionFlightComplete = (completedFlight: CommentReactionFlight) => {
    const landing = {
      commentId: completedFlight.commentId,
      emoji: completedFlight.emoji,
      token: completedFlight.token,
    };
    setPendingReactionReveal(current => current?.commentId === completedFlight.commentId ? null : current);
    setReactionLanding(landing);
    setReactionFlight(current => current?.token === completedFlight.token ? null : current);
    setReactionPickerCommentId(current => current === completedFlight.commentId ? null : current);
    playInteractionSound('reactionLand');
    window.setTimeout(() => {
      setReactionLanding(current => current?.token === landing.token ? null : current);
    }, 420);
  };

  const rootComments = comments.filter(c => !c.reply_to);
  const repliesMap = comments.reduce<Record<string, AnnouncementComment[]>>((acc, c) => {
    if (c.reply_to) {
      if (!acc[c.reply_to]) acc[c.reply_to] = [];
      acc[c.reply_to].push(c);
    }
    return acc;
  }, {});

  const isCreator = user?.id === announcement?.created_by;

  if (loading) return <PageLoader />;
  if (!announcement) {
    return (
      <div className="page-container page-bottom-pad px-4 py-12 text-center">
        <div className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-6 dark:border-white/[0.08] dark:bg-white/[0.035]">
          <Megaphone className="mx-auto h-8 w-8 text-gray-400" />
          <h1 className="mt-4 text-xl font-black text-gray-900 dark:text-white">Announcement unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-gray-500 dark:text-gray-400">
            This update may have been removed, or it could not be loaded.
          </p>
          <button type="button" onClick={returnToAnnouncements} className="btn-primary mt-5 min-h-11">
            Back to News
          </button>
        </div>
      </div>
    );
  }

  const blocks = announcement.content_blocks;
  const viewCount = views.length;
  const hasPhotos = blocks?.some(b => b.type === 'image');
  const pConfig = PRIORITY_CONFIG[announcement.priority as keyof typeof PRIORITY_CONFIG] ?? PRIORITY_CONFIG.normal;
  const PriorityIcon = pConfig.icon;

  const goBack = () => {
    if (isDesktopLayout()) return returnToAnnouncements();
    setIsLeaving(true);
    setTimeout(returnToAnnouncements, 300);
  };

  return (
    <div className="page-container page-bottom-pad">
      <motion.div
        animate={isDesktopLayout() ? undefined : isLeaving ? { opacity: 0, y: -12, filter: 'blur(8px)' } : { opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.28, ease: [0.4, 0, 1, 1] }}
        className="announcement-reading-page max-w-2xl lg:max-w-6xl xl:max-w-[1560px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-5 space-y-5"
      >

        {/* ── Back ─────────────────────────────────────── */}
        <motion.button
          type="button"
          initial={isDesktopLayout() ? false : { opacity: 0, x: -12 }}
          animate={isLeaving ? { opacity: 0, x: -12 } : { opacity: 1, x: 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          onClick={goBack}
          className="inline-flex h-11 items-center gap-1.5 rounded-full border border-black/[0.06] bg-white/70 pl-3 pr-4 text-[12px] font-semibold text-gray-600 backdrop-blur-md transition-colors hover:bg-white active:scale-[0.97] dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/55 dark:hover:bg-white/[0.07]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isDesktopLayout() && backgroundLocation?.pathname === '/dashboard' ? 'Back to Home' : 'Announcements'}
        </motion.button>

        {/* ── Hero Card ────────────────────────────────── */}
        <motion.div
          {...blurUp(0.08)}
          className="relative rounded-3xl overflow-hidden bg-white dark:bg-white/[0.025] border border-gray-200/80 dark:border-white/[0.06]"
          style={{
            borderColor: pConfig.accentBorder ?? undefined,
            backgroundImage: pConfig.accent
              ? `linear-gradient(135deg, ${pConfig.accent}, transparent 60%)`
              : undefined,
            boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 28px -16px rgba(15,23,42,0.12)',
          }}
        >
          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-black/[0.06] dark:via-white/[0.12] to-transparent" />

          <div className="relative px-5 sm:px-7 pt-6 pb-5 border-b border-black/[0.04] dark:border-white/[0.05]">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                {/* Eyebrow */}
                <div className="flex items-center gap-2 mb-2.5">
                  <div className="relative shrink-0">
                    <div
                      className="absolute inset-0 rounded-xl"
                      style={{ background: 'radial-gradient(circle, rgba(245,158,11,0.35), transparent 70%)', filter: 'blur(8px)', transform: 'scale(1.4)' }}
                    />
                    <div
                      className="relative h-7 w-7 rounded-xl flex items-center justify-center"
                      style={{ background: 'linear-gradient(145deg, #f59e0b, #d97706)', boxShadow: '0 3px 10px rgba(245,158,11,0.35)' }}
                    >
                      <Megaphone className="h-3.5 w-3.5 text-white" />
                    </div>
                  </div>
                  <p className={`text-[10px] font-mono font-medium uppercase tracking-[0.22em] ${pConfig.eyebrow}`}>
                    {announcement.priority === 'urgent' ? 'Urgent · Team Update' : announcement.priority === 'high' ? 'High Priority · Team Update' : 'Team Update'}
                  </p>
                </div>

                {/* Title */}
                <div className="flex items-start gap-2 flex-wrap">
                  {PriorityIcon && <PriorityIcon className={`h-5 w-5 shrink-0 mt-1 ${pConfig.iconColor}`} />}
                  {announcement.is_leaders_only && <Lock className="h-4 w-4 text-amber-500 shrink-0 mt-1.5" />}
                  <h1 className="text-[1.6rem] font-black leading-[1.1] text-gray-900 dark:text-white sm:text-[1.9rem]">
                    {announcement.title}
                  </h1>
                  {announcement.priority !== 'normal' && (
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg shrink-0 mt-1.5 ${pConfig.badge}`}>{pConfig.label}</span>
                  )}
                </div>

                {/* Author + meta row */}
                <div className="flex items-center gap-2.5 flex-wrap mt-4 pt-4 border-t border-black/[0.04] dark:border-white/[0.05]">
                  <div className="flex items-center gap-2.5">
                    <Avatar
                      src={announcement.profiles?.avatar_url}
                      firstName={announcement.profiles?.first_name || '?'}
                      lastName={announcement.profiles?.last_name}
                      size="sm"
                      className="ring-1 ring-black/[0.06] dark:ring-white/[0.08]"
                    />
                    <div>
                      <p className="text-[13px] font-bold text-gray-900 dark:text-white leading-none tracking-tight">
                        {announcement.profiles?.first_name}<span className="hidden sm:inline"> {announcement.profiles?.last_name}</span>
                      </p>
                      <p className="text-[11px] font-mono text-gray-400 dark:text-white/30 mt-1 tracking-wide">{format(parseISO(announcement.created_at), 'EEE · MMM d, yyyy')}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 ml-auto flex-wrap justify-end">
                    <button aria-haspopup="dialog"
                      type="button"
                      onClick={() => setShowViewers(true)}
                      className="inline-flex h-11 min-w-12 items-center justify-center gap-1 rounded-full border border-black/[0.06] bg-white/70 px-3 text-[11px] font-semibold text-gray-500 transition-colors hover:text-amber-600 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/45 dark:hover:text-amber-400"
                      aria-label={`View ${viewCount} readers`}
                    >
                      <Eye className="h-3 w-3" />{viewCount}
                    </button>
                    <span className="inline-flex h-11 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full border border-black/[0.06] bg-white/70 px-3 text-[11px] font-semibold text-gray-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/45">
                      <MessageCircle className="h-3 w-3" />{comments.length}
                    </span>
                    {hasPhotos && (
                      <span className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-black/[0.06] bg-white/70 px-3 text-[11px] font-semibold text-gray-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/45">
                        <Image className="h-3 w-3" /> Photos
                      </span>
                    )}
                    {!isCreator && (
                      <button aria-haspopup="dialog" type="button" onClick={() => setReportTarget({ kind: 'announcement', id: announcement.id, label: 'announcement' })} className="inline-flex h-11 items-center gap-2 rounded-full border border-black/[0.06] bg-white/70 px-3 text-[11px] font-semibold text-gray-600 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/60" aria-label="Report announcement">
                        <Flag className="h-3.5 w-3.5" /> Report
                      </button>
                    )}
                    {isCreator && (
                      <div className="relative shrink-0" ref={menuRef}>
                        <button
                          type="button"
                          onClick={() => setShowMenu(!showMenu)}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-black/[0.06] bg-white/70 text-gray-400 transition-colors hover:bg-white dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/40 dark:hover:bg-white/[0.07]"
                          aria-label="Announcement actions"
                          aria-expanded={showMenu}
                          aria-haspopup="menu"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                        {showMenu && (
                          <div className="absolute right-0 z-10 mt-1 w-40 rounded-2xl bg-white py-1 shadow-xl ring-1 ring-black/[0.07] dark:bg-[#232325] dark:ring-white/[0.08]" role="menu">
                            <button aria-haspopup="dialog"
                              type="button"
                              onClick={handleEdit}
                              className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-white/[0.05]"
                              role="menuitem"
                            >
                              <Pencil className="h-3.5 w-3.5 text-gray-400" /> Edit
                            </button>
                            <button aria-haspopup="dialog"
                              type="button"
                              onClick={() => { setShowMenu(false); setShowDeleteConfirm(true); }}
                              className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
                              role="menuitem"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Body */}
          <div className="relative px-5 sm:px-7 py-7">
            {blocks && blocks.length > 0 ? (
              <motion.div className="space-y-5" variants={blockList} initial={isDesktopLayout() ? false : "hidden"} animate="visible">
                {blocks.map((block, i) =>
                  block.type === 'text' ? (
                    <motion.div key={i} variants={blockItem} className="whitespace-pre-wrap text-[15px] leading-[1.8] text-gray-700 dark:text-white/70 sm:text-[16px]">
                      <FormattedText text={block.content} />
                    </motion.div>
                  ) : (
                    <motion.div key={i} variants={blockItem} className="rounded-2xl overflow-hidden border border-black/[0.06] dark:border-white/[0.07] bg-gray-50 dark:bg-white/[0.03]">
                      <img src={announcementImageUrl(block.content)} alt={`Announcement attachment ${i + 1}`} className="w-full object-contain" />
                    </motion.div>
                  )
                )}
              </motion.div>
            ) : (
              <motion.div variants={blockList} initial={isDesktopLayout() ? false : "hidden"} animate="visible">
                <motion.div variants={blockItem} className="whitespace-pre-wrap text-[15px] leading-[1.8] text-gray-700 dark:text-white/70 sm:text-[16px]">
                  <FormattedText text={announcement.content} />
                </motion.div>
              </motion.div>
            )}
          </div>
          {user && <AnnouncementReactions key={`${announcement.id}:${user.id}`} announcementId={announcement.id} userId={user.id} />}
        </motion.div>

        {/* ── Comments Card ────────────────────────────── */}
        <motion.div
          {...blurUp(0.22)}
          className="relative rounded-3xl overflow-hidden bg-white dark:bg-white/[0.025] border border-gray-200/80 dark:border-white/[0.06]"
          style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 6px 20px -12px rgba(15,23,42,0.10)' }}
        >
          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-black/[0.06] dark:via-white/[0.12] to-transparent" />

          <div className="relative flex items-center gap-2.5 px-5 py-4 border-b border-black/[0.04] dark:border-white/[0.05]">
            <span className="lg:hidden text-[10px] font-mono font-semibold tabular-nums text-gray-400/70 dark:text-white/25 tracking-widest">02</span>
            <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-gray-500 dark:text-white/45 flex items-center gap-1.5">
              <MessageCircle className="h-3 w-3" /> Comments
            </span>
            {comments.length > 0 && (
              <span className="ml-auto text-[11px] font-mono font-semibold tabular-nums text-gray-400 dark:text-white/30 tracking-wide">
                {comments.length} total
              </span>
            )}
          </div>

          {rootComments.length === 0 ? (
            <p className="relative px-5 py-12 text-center text-[13px] text-gray-400 dark:text-white/30">No comments yet. Be the first to comment.</p>
          ) : (
            <div className="relative">
              <AnimatePresence initial={!isDesktopLayout()}>
                {rootComments.map((c, i) => (
                  <motion.div
                    key={c.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.55, delay: i * 0.1, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <CommentItem
                      comment={c}
                      replies={repliesMap[c.id] || []}
                      user={user}
                      editingCommentId={editingCommentId}
                      editCommentContent={editCommentContent}
                      setEditCommentContent={setEditCommentContent}
                      savingComment={savingComment}
                      onReply={startReply}
                      onEdit={handleEditComment}
                      onSaveEdit={handleSaveComment}
                      onCancelEdit={() => { setEditingCommentId(null); setEditCommentContent(''); }}
                      onDelete={(commentId) => { setDeletingCommentId(commentId); setShowDeleteCommentConfirm(true); }}
                      onReport={(commentId) => setReportTarget({ kind: 'announcement_comment', id: commentId, label: 'comment' })}
                      reactionPickerCommentId={reactionPickerCommentId}
                      pendingReactionReveal={pendingReactionReveal}
                      reactionLanding={reactionLanding}
                      reactionFlight={reactionFlight}
                      onToggleReactionPicker={(commentId) => {
                        if (reactionPickerCommentId !== commentId) playInteractionSound('reactionOpen');
                        setReactionPickerCommentId(current => current === commentId ? null : commentId);
                      }}
                      onReact={(comment, emoji, sourceElement) => { void handleCommentReaction(comment, emoji, sourceElement); }}
                      onReactionFlightComplete={handleReactionFlightComplete}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}

          {/* Composer */}
          <div className="relative px-5 py-4 border-t border-black/[0.04] dark:border-white/[0.05] bg-gray-50/50 dark:bg-white/[0.015]">
            {replyingTo && (
              <div className="flex items-center gap-2 mb-3 px-3 py-2 rounded-2xl bg-amber-50 dark:bg-amber-500/[0.08] border border-amber-200/70 dark:border-amber-500/25">
                <CornerDownRight className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <p className="text-[12px] text-amber-700 dark:text-amber-300 flex-1 truncate">
                  Replying to <span className="font-bold">{replyingTo.profiles?.first_name}</span>: {replyingTo.content.slice(0, 60)}{replyingTo.content.length > 60 ? '…' : ''}
                </p>
                <button
                  type="button"
                  onClick={() => { setReplyingTo(null); setNewComment(''); }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-amber-400 transition-colors hover:bg-amber-500/[0.08] hover:text-amber-600"
                  aria-label="Cancel reply"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-start gap-3">
              {user && (
                <div className="shrink-0 mt-0.5">
                  <Avatar src={userProfile?.avatar_url} firstName={userProfile?.first_name || user.email?.[0]?.toUpperCase() || '?'} lastName={userProfile?.last_name} size="sm" className="ring-1 ring-black/[0.06] dark:ring-white/[0.08]" />
                </div>
              )}
              <div className="flex-1">
                <MentionTextarea
                  textareaRef={commentInputRef}
                  value={newComment}
                  onChange={setNewComment}
                  placeholder={replyingTo ? `Reply to ${replyingTo.profiles?.first_name}... (type @ to mention)` : 'Write a comment... (type @ to mention)'}
                  className="input-field text-sm resize-none w-full overflow-y-auto"
                  style={{ maxHeight: 'calc(6 * 1.5rem + 1.5rem)' }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleComment();
                    }
                  }}
                  rows={2}
                />
              </div>
              <button
                type="button"
                onClick={handleComment}
                disabled={!newComment.trim() || submitting}
                className="mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white transition-all active:scale-[0.95] disabled:opacity-40"
                style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)', boxShadow: '0 3px 10px rgba(245,158,11,0.35)' }}
                aria-label={replyingTo ? 'Post reply' : 'Post comment'}
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* Viewers Modal */}
      <Modal open={showViewers} onClose={() => setShowViewers(false)} title="Who Read This">
        <div className="space-y-1">
          {views.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">No one has read this yet.</p>
          ) : (
            <>
              <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">{views.length} {views.length === 1 ? 'person has' : 'people have'} read this announcement.</p>
              <div className="space-y-1 max-h-80 overflow-y-auto scrollbar-thin -mx-1 px-1">
                {views
                  .slice()
                  .sort((a, b) => new Date(a.viewed_at).getTime() - new Date(b.viewed_at).getTime())
                  .map((v, i) => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors">
                      <Avatar
                        src={v.profiles?.avatar_url}
                        firstName={v.profiles?.first_name || '?'}
                        lastName={v.profiles?.last_name}
                        size="sm"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                          {v.profiles?.first_name} {v.profiles?.last_name}
                        </p>
                        <p className="text-[11px] text-gray-400 dark:text-gray-500">
                          {format(parseISO(v.viewed_at), 'MMM d, yyyy · h:mm a')}
                        </p>
                      </div>
                    </div>
                  ))}
              </div>
            </>
          )}
        </div>
        <div className="mt-4 flex justify-end">
          <button onClick={() => setShowViewers(false)} className="btn-secondary">Close</button>
        </div>
      </Modal>

      {/* Delete announcement confirmation */}
      <Modal open={showDeleteConfirm} onClose={() => setShowDeleteConfirm(false)} title="Delete Announcement" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Are you sure you want to delete "{announcement?.title}"? This cannot be undone.
          </p>
          <div className="flex justify-end gap-3">
            <button onClick={() => setShowDeleteConfirm(false)} disabled={deleting} className="btn-secondary">Cancel</button>
            <button onClick={handleDelete} disabled={deleting} className="btn-danger">
              {deleting ? <><span className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block" /> Deleting...</> : 'Delete'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete comment confirmation */}
      <Modal open={showDeleteCommentConfirm} onClose={() => { setShowDeleteCommentConfirm(false); setDeletingCommentId(null); }} title="Delete Comment" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Are you sure you want to delete this comment? This cannot be undone.
          </p>
          <div className="flex justify-end gap-3">
            <button onClick={() => { setShowDeleteCommentConfirm(false); setDeletingCommentId(null); }} className="btn-secondary">Cancel</button>
            <button onClick={handleDeleteComment} className="btn-danger">Delete</button>
          </div>
        </div>
      </Modal>

      {/* Edit announcement modal */}
      {showEdit && (
        <Modal open={showEdit} onClose={() => setShowEdit(false)} title="Edit Announcement" size="lg">
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Title</label>
              <input
                type="text"
                value={editTitle}
                onChange={e => setEditTitle(e.target.value)}
                className="input-field"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Priority</label>
              <Select
                value={editPriority}
                onChange={v => setEditPriority(v as 'normal' | 'high' | 'urgent')}
                options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'high', label: 'High' },
                  { value: 'urgent', label: 'Urgent' },
                ]}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Content</label>
              <div className="space-y-3">
                {editContentBlocks.map((block, index) => (
                  <div key={index}>
                    {block.type === 'text' ? (
                      <div className="relative group">
                        <textarea
                          value={block.content}
                          onChange={e => updateEditBlock(index, e.target.value)}
                          className="input-field min-h-[180px]"
                          placeholder="Write your announcement..."
                          rows={7}
                        />
                        {editContentBlocks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeEditBlock(index)}
                            className="absolute top-2 right-2 p-1 text-gray-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="relative rounded-2xl overflow-hidden ring-1 ring-black/[0.06] dark:ring-white/[0.07]">
                        <img src={announcementImageUrl(block.content)} alt="" className="w-full rounded-lg" />
                        <button
                          type="button"
                          onClick={() => removeEditBlock(index)}
                          className="absolute top-2 right-2 p-2 bg-black/50 rounded-lg text-white hover:bg-black/70 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2 justify-end pt-4">
              <button type="button" onClick={() => setShowEdit(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      <ContentReportDialog target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
  );
}
