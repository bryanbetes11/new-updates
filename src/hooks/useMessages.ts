import { createConversationOpener } from '../lib/conversationOpener';
import { usesSessionLists } from '../lib/nativePlatform';
import { acknowledgeMessage } from '../lib/messageDelivery';
import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { dispatchMessagingRefresh } from '../lib/realtimeSignals';

export interface MessageSender {
  first_name: string | null;
  last_name: string | null;
  nickname: string | null;
  avatar_url: string | null;
}

export interface MessageReaction {
  emoji: string;
  user_id: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  is_pinned: boolean;
  reply_to: string | null;
  sender: MessageSender;
  reactions: MessageReaction[];
  reply_preview: { content: string; sender_name: string } | null;
  delivery_state?: 'sending' | 'sent';
}

export interface TypingUser {
  user_id: string;
  name: string;
}

interface TypingPayload {
  user_id: string;
  name: string;
  is_typing?: boolean;
}

export interface MemberReadTime {
  user_id: string;
  last_read_at: string | null;
}

type MessageQueryRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  is_pinned: boolean | null;
  reply_to: string | null;
  profiles: MessageSender | null;
  message_reactions: MessageReaction[] | null;
};

type ReplyMessageQueryRow = {
  id: string;
  content: string;
  profiles: Pick<MessageSender, 'first_name' | 'last_name' | 'nickname'> | null;
};

function getFullName(profile: { first_name: string | null; last_name: string | null } | null | undefined): string {
  return `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || 'Unknown';
}

function isTypingPayload(payload: unknown): payload is TypingPayload {
  if (!payload || typeof payload !== 'object') return false;
  const value = payload as Record<string, unknown>;
  return typeof value.user_id === 'string' && typeof value.name === 'string';
}

function getPayloadSenderId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = payload as { new?: unknown };
  if (!value.new || typeof value.new !== 'object') return null;
  const row = value.new as Record<string, unknown>;
  return typeof row.sender_id === 'string' ? row.sender_id : null;
}

export const INITIAL_CHAT_SIZE = 48;
const HISTORY_PAGE_SIZE = 500;

function messageQuery(conversationId: string) {
  return supabase.from('messages')
    .select(`
      id, conversation_id, sender_id, content, created_at, is_pinned, reply_to,
      profiles!sender_id(first_name, last_name, nickname, avatar_url),
      message_reactions!message_reactions_message_org_fkey(emoji, user_id)
    `)
    .eq('conversation_id', conversationId)
    .is('deleted_at', null);
}

function asMessages(rows: MessageQueryRow[], replies: Map<string, ReplyMessageQueryRow>): Message[] {
  return rows.map(message => {
    const reply = message.reply_to ? replies.get(message.reply_to) : null;
    return {
      id: message.id,
      conversation_id: message.conversation_id,
      sender_id: message.sender_id,
      content: message.content,
      created_at: message.created_at,
      is_pinned: message.is_pinned ?? false,
      reply_to: message.reply_to,
      sender: message.profiles ?? { first_name: null, last_name: null, nickname: null, avatar_url: null },
      reactions: message.message_reactions ?? [],
      reply_preview: reply ? { content: reply.content, sender_name: getFullName(reply.profiles) } : null,
    };
  });
}

export function createChatOpener() {
  return createConversationOpener(id => messageQuery(id)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(INITIAL_CHAT_SIZE));
}

export function useMessages(conversationId: string | null, opener?: ReturnType<typeof createChatOpener>) {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [memberReadTimes, setMemberReadTimes] = useState<MemberReadTime[]>([]);
  const typingTimeouts = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const loadedConversationRef = useRef<string | null>(null);
  const loadedMessageIds = useRef(new Set<string>());
  const fetchRequestRef = useRef(0);
  const readFailureNotifiedRef = useRef(false);

  const fetchMemberReadTimes = useCallback(async () => {
    if (!conversationId) return;
    const { data } = await supabase
      .from('conversation_members')
      .select('user_id, last_read_at')
      .eq('conversation_id', conversationId);
    if (data) setMemberReadTimes(data);
  }, [conversationId]);

  const fetchMessages = useCallback(async () => {
    if (!conversationId) return;
    const requestId = ++fetchRequestRef.current;
    const isInitialLoad = loadedConversationRef.current !== conversationId;
    if (isInitialLoad) setLoading(true);

    const paged = usesSessionLists();
    const query = messageQuery(conversationId).order('created_at', { ascending: !paged });
    const pageSize = isInitialLoad ? INITIAL_CHAT_SIZE : HISTORY_PAGE_SIZE;
    if (paged) query.order('id', { ascending: false }).limit(pageSize);
    const started = paged && isInitialLoad ? opener?.take(conversationId) : undefined;
    const { data, error } = await (started ?? query);

    if (requestId !== fetchRequestRef.current) return;
    if (error) {
      console.error('Failed to load conversation messages:', error);
      setLoadError('Messages could not be loaded. Please try again.');
      setLoading(false);
      return;
    }

    setLoadError(null);
    if (!data) { setLoading(false); return; }

    const messageRows = data as unknown as MessageQueryRow[];
    if (paged) messageRows.reverse();
    const replies = new Map<string, ReplyMessageQueryRow>();
    if (paged) {
      for (const row of messageRows) replies.set(row.id, row);
      const needsReply = messageRows.some(row => row.reply_to && !replies.has(row.reply_to));
      if (isInitialLoad && (messageRows.length === INITIAL_CHAT_SIZE || needsReply)) {
        // Show the newest page immediately. Keep older pins, search and media
        // available without waiting for the full thread before first paint.
        const recent = asMessages(messageRows, replies);
        const recentIds = new Set(replies.keys());
        setMessages(current => [...recent, ...current.filter(m =>
          m.delivery_state === 'sending' && !recentIds.has(m.id))]);
        setLoading(false);
      }
      // A stable tie-breaker keeps equal timestamps and arriving messages
      // from shifting older pages. Abandon work as soon as a newer read wins.
      let more = messageRows.length === pageSize;
      while (more) {
        const first = messageRows[0];
        const older = await messageQuery(conversationId)
          .or(`created_at.lt.${first.created_at},and(created_at.eq.${first.created_at},id.lt.${first.id})`)
          .order('created_at', { ascending: false }).order('id', { ascending: false })
          .limit(HISTORY_PAGE_SIZE);
        if (requestId !== fetchRequestRef.current) return;
        if (older.error) {
          toast('error', 'Older messages could not be loaded. Reopen the chat to try again.');
          return;
        }
        const history = (older.data || []) as unknown as MessageQueryRow[];
        more = history.length === HISTORY_PAGE_SIZE;
        for (const row of history) replies.set(row.id, row);
        messageRows.unshift(...history.reverse());
      }
    }
    const replyIds = [...new Set(messageRows.flatMap(m =>
      m.reply_to && !replies.has(m.reply_to) ? [m.reply_to] : []))];
    if (replyIds.length > 0) {
      const { data: replyData } = await supabase
        .from('messages')
        .select('id, content, profiles!sender_id(first_name, last_name, nickname)')
        .in('id', replyIds);
      for (const reply of (replyData || []) as unknown as ReplyMessageQueryRow[]) replies.set(reply.id, reply);
    }

    if (requestId !== fetchRequestRef.current) return;
    const serverMessages = asMessages(messageRows, replies);
    if (paged) loadedMessageIds.current = new Set(serverMessages.map(message => message.id));
    setMessages(current => {
      const localById = new Map(current.map(message => [message.id, message]));
      const serverIds = new Set(serverMessages.map(message => message.id));
      const merged = serverMessages.map(message => ({
        ...message,
        delivery_state: localById.get(message.id)?.delivery_state,
      }));
      const stillSending = current.filter(message => (
        message.delivery_state === 'sending' && !serverIds.has(message.id)
      ));
      return [...merged, ...stillSending].sort((left, right) => (
        new Date(left.created_at).getTime() - new Date(right.created_at).getTime()
      ));
    });
    loadedConversationRef.current = conversationId;
    setLoading(false);
  }, [conversationId, opener, toast]);

  const markRead = useCallback(async () => {
    if (!conversationId || !user) return;
    const readAt = new Date().toISOString();
    const { error } = await supabase.rpc('set_active_conversation', {
      p_conversation_id: conversationId,
    });
    if (error) {
      console.error('Failed to mark conversation as read:', error);
      if (!readFailureNotifiedRef.current) {
        readFailureNotifiedRef.current = true;
        toast('error', 'This chat could not update its read status. Please try again.');
      }
      return;
    }

    readFailureNotifiedRef.current = false;
    setMemberReadTimes(previous => {
      const existing = previous.find(member => member.user_id === user.id);
      if (!existing) return [...previous, { user_id: user.id, last_read_at: readAt }];
      return previous.map(member => member.user_id === user.id
        ? { ...member, last_read_at: readAt }
        : member);
    });
    dispatchMessagingRefresh();
  }, [conversationId, toast, user]);

  useEffect(() => {
    if (!conversationId) {
      fetchRequestRef.current += 1;
      loadedConversationRef.current = null;
      setMessages([]);
      setTypingUsers([]);
      setLoadError(null);
      return;
    }
    setLoadError(null);
    fetchMessages();
    void markRead().then(fetchMemberReadTimes);
    return () => { fetchRequestRef.current += 1; };
  }, [fetchMessages, fetchMemberReadTimes, markRead, conversationId]);

  useEffect(() => {
    if (!conversationId || !user) return;
    if (channelRef.current) supabase.removeChannel(channelRef.current);

    const channel = supabase
      .channel(`msgs-${conversationId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, (payload) => {
        const senderId = getPayloadSenderId(payload);
        if (senderId) {
          setTypingUsers(prev => prev.filter(u => u.user_id !== senderId));
          if (typingTimeouts.current[senderId]) {
            clearTimeout(typingTimeouts.current[senderId]);
            delete typingTimeouts.current[senderId];
          }
        }
        fetchMessages();
        markRead();
      })
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'message_reactions',
      }, payload => {
        // The reactions stream covers every thread. A change to another
        // conversation should not trigger a complete history refresh here.
        const row = payload.eventType === 'DELETE' ? payload.old : payload.new;
        if (usesSessionLists() && loadedConversationRef.current === conversationId &&
            typeof row?.message_id === 'string' && !loadedMessageIds.current.has(row.message_id)) return;
        void fetchMessages();
      })
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'conversation_members',
        filter: `conversation_id=eq.${conversationId}`,
      }, fetchMemberReadTimes)
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!isTypingPayload(payload)) return;
        if (payload.user_id === user.id) return;
        if (payload.is_typing === false) {
          setTypingUsers(prev => prev.filter(u => u.user_id !== payload.user_id));
          if (typingTimeouts.current[payload.user_id]) {
            clearTimeout(typingTimeouts.current[payload.user_id]);
            delete typingTimeouts.current[payload.user_id];
          }
          return;
        }
        setTypingUsers(prev => {
          const exists = prev.find(u => u.user_id === payload.user_id);
          if (!exists) return [...prev, { user_id: payload.user_id, name: payload.name }];
          return prev.map(u => u.user_id === payload.user_id ? { ...u, name: payload.name } : u);
        });
        if (typingTimeouts.current[payload.user_id]) clearTimeout(typingTimeouts.current[payload.user_id]);
        typingTimeouts.current[payload.user_id] = setTimeout(() => {
          setTypingUsers(prev => prev.filter(u => u.user_id !== payload.user_id));
          delete typingTimeouts.current[payload.user_id];
        }, 3500);
      })
      .subscribe();

    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
      Object.values(typingTimeouts.current).forEach(clearTimeout);
      typingTimeouts.current = {};
      setTypingUsers([]);
    };
  }, [conversationId, user, fetchMessages, fetchMemberReadTimes, markRead]);

  const sendTyping = useCallback((name: string, isTyping = true) => {
    if (!channelRef.current || !user) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: user.id, name, is_typing: isTyping },
    });
  }, [user]);

  const sendMessage = useCallback(async (content: string, replyTo?: string, clientMessageId: string = crypto.randomUUID()) => {
    if (!conversationId || !user || !content.trim()) return { message: 'Conversation unavailable' };
    const trimmedContent = content.trim();
    const repliedMessage = replyTo ? messages.find(message => message.id === replyTo) : null;
    const optimisticMessage: Message = {
      id: clientMessageId,
      conversation_id: conversationId,
      sender_id: user.id,
      content: trimmedContent,
      created_at: new Date().toISOString(),
      is_pinned: false,
      reply_to: replyTo || null,
      sender: {
        first_name: profile?.first_name ?? null,
        last_name: profile?.last_name ?? null,
        nickname: profile?.nickname ?? null,
        avatar_url: profile?.avatar_url ?? null,
      },
      reactions: [],
      reply_preview: repliedMessage
        ? { content: repliedMessage.content, sender_name: getFullName(repliedMessage.sender) }
        : null,
      delivery_state: 'sending',
    };
    setMessages(current => {
      const existing = current.find(message => message.id === clientMessageId);
      if (existing) {
        return current.map(message => message.id === clientMessageId
          ? { ...message, delivery_state: 'sending' }
          : message);
      }
      return [...current, optimisticMessage];
    });
    const error = await acknowledgeMessage({
      id: clientMessageId, conversation_id: conversationId, sender_id: user.id,
      content: trimmedContent, reply_to: replyTo || null,
    }, message => supabase.from('messages').insert(message),
    messageId => supabase.from('messages').select('content, reply_to').eq('id', messageId).eq('conversation_id', conversationId).eq('sender_id', user.id).maybeSingle());
    if (!error) {
      setMessages(current => current.map(message => message.id === clientMessageId
        ? { ...message, delivery_state: 'sent' }
        : message));
      void fetchMessages();
      markRead();
      dispatchMessagingRefresh();
    } else {
      setMessages(current => current.filter(message => message.id !== clientMessageId));
    }
    return error;
  }, [conversationId, user, profile, messages, markRead, fetchMessages]);

  const pinMessage = useCallback(async (messageId: string, pinned: boolean) => {
    if (!user) return false;
    const { error } = await supabase.from('messages').update({
      is_pinned: pinned,
      pinned_by: pinned ? user.id : null,
      pinned_at: pinned ? new Date().toISOString() : null,
    }).eq('id', messageId);

    if (error) {
      console.error('Failed to update pinned message state:', error);
      toast('error', error.message || `Failed to ${pinned ? 'pin' : 'unpin'} message`);
      return false;
    }

    setMessages(prev => prev.map(message => (
      message.id === messageId ? { ...message, is_pinned: pinned } : message
    )));
    return true;
  }, [toast, user]);

  const deleteMessage = useCallback(async (messageId: string) => {
    if (!user) return false;
    const { error } = await supabase.from('messages').update({
      deleted_at: new Date().toISOString(),
      deleted_by: user.id,
    }).eq('id', messageId);

    if (error) {
      console.error('Failed to delete message:', error);
      toast('error', error.message || 'Failed to delete message');
      return false;
    }

    return true;
  }, [toast, user]);

  const toggleReaction = useCallback(async (messageId: string, emoji: string) => {
    if (!user) return false;
    const msg = messages.find(m => m.id === messageId);
    if (!msg) return false;
    const existing = msg?.reactions.find(r => r.emoji === emoji && r.user_id === user.id);
    const previousReactions = msg.reactions;

    setMessages(current => current.map(message => message.id === messageId
      ? {
          ...message,
          reactions: existing
            ? message.reactions.filter(reaction => !(reaction.emoji === emoji && reaction.user_id === user.id))
            : [...message.reactions, { emoji, user_id: user.id }],
        }
      : message));

    const { error } = existing
      ? await supabase.from('message_reactions').delete()
          .eq('message_id', messageId).eq('user_id', user.id).eq('emoji', emoji)
      : await supabase.from('message_reactions').insert({ message_id: messageId, user_id: user.id, emoji });

    if (error) {
      console.error('Failed to update message reaction:', error);
      setMessages(current => current.map(message => message.id === messageId
        ? { ...message, reactions: previousReactions }
        : message));
      toast('error', 'Could not update reaction');
      return false;
    }

    return true;
  }, [user, messages, toast]);

  return {
    messages,
    loading,
    loadError,
    typingUsers,
    memberReadTimes,
    sendMessage,
    sendTyping,
    pinMessage,
    deleteMessage,
    toggleReaction,
    retry: fetchMessages,
  };
}
