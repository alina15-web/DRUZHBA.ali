import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import type { Lang } from '../shared/constants';
import type { ChatMessage, Conversation, User } from '../types';
import { apiRequest, formatPrice, getMemoryToken } from '../lib/api';
import { t } from '../i18n/translations';

interface ChatViewProps {
  lang: Lang;
  user: User;
  initialConversationId: number | null;
  onSelectConversation: (id: number | null) => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  lang,
  user,
  initialConversationId,
  onSelectConversation,
}) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(initialConversationId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveId(initialConversationId);
  }, [initialConversationId]);

  async function loadConversations() {
    const res = await apiRequest<{ conversations: Conversation[] }>('/api/chats');
    setConversations(res.conversations);
  }

  async function loadMessages(convId: number) {
    const res = await apiRequest<{ messages: ChatMessage[] }>(`/api/chats/${convId}/messages`);
    setMessages(res.messages);
  }

  useEffect(() => {
    loadConversations().catch(() => {});
  }, []);

  useEffect(() => {
    if (activeId) {
      loadMessages(activeId).catch(() => {});
    } else {
      setMessages([]);
    }
  }, [activeId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Real-time WebSocket connection for instant chat delivery
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getMemoryToken();
    const wsUrl = `${protocol}//${window.location.host}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    const socket = new WebSocket(wsUrl);

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as {
          type: string;
          conversationId: number;
          message: ChatMessage;
        };
        if (data.type === 'chat:message') {
          loadConversations().catch(() => {});
          if (data.conversationId === activeId) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === data.message.id)) return prev;
              return [...prev, data.message];
            });
          }
        }
      } catch {
        // Ignore malformed packets
      }
    };

    return () => {
      socket.close();
    };
  }, [activeId]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !text.trim()) return;
    setSending(true);
    try {
      const res = await apiRequest<{ message: ChatMessage }>(`/api/chats/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: text.trim() }),
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
      setText('');
      loadConversations().catch(() => {});
    } finally {
      setSending(false);
    }
  }

  const activeConv = conversations.find((c) => c.id === activeId);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1426]">{t(lang, 'chatTitle')}</h1>
        <p className="text-sm text-slate-600 mt-1">{t(lang, 'chatSubtitle')}</p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[540px]">
        {/* Left: Conversation list */}
        <aside className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">{t(lang, 'chatEmpty')}</div>
          ) : (
            conversations.map((conv) => {
              const otherName = conv.buyer_id === user.id ? conv.seller_name : conv.buyer_name;
              const isSelected = conv.id === activeId;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    setActiveId(conv.id);
                    onSelectConversation(conv.id);
                  }}
                  className={`w-full text-left p-4 transition-colors ${
                    isSelected ? 'bg-[#0B1426] text-white' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm truncate">{otherName}</span>
                    {conv.unread_count > 0 && !isSelected && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#D4AF37] text-[#0B1426] tabular-nums">
                        {conv.unread_count}
                      </span>
                    )}
                  </div>
                  <p className={`text-xs truncate mt-0.5 ${isSelected ? 'text-[#E5C158]' : 'text-[#9A7411]'}`}>
                    {conv.listing_title}
                  </p>
                  <p className={`text-xs truncate mt-1 ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                    {conv.last_message || '...'}
                  </p>
                </button>
              );
            })
          )}
        </aside>

        {/* Right: Active Thread */}
        <div className="md:col-span-8 flex flex-col h-[540px]">
          {activeConv ? (
            <>
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-bold text-sm text-[#0B1426] truncate">
                    {activeConv.buyer_id === user.id ? activeConv.seller_name : activeConv.buyer_name}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{activeConv.listing_title}</p>
                </div>
                <span className="font-mono text-sm font-bold text-[#0B1426] tabular-nums shrink-0">
                  {formatPrice(activeConv.listing_price, activeConv.listing_currency, t(lang, 'negotiable'))}
                </span>
              </div>

              <div className="flex-1 p-5 overflow-y-auto space-y-3 bg-[#F8FAFC]">
                {messages.map((msg) => {
                  const mine = msg.sender_id === user.id;
                  return (
                    <div key={msg.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          mine
                            ? 'bg-[#0B1426] text-white rounded-br-sm'
                            : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{msg.body}</p>
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              <form onSubmit={handleSend} className="p-3.5 border-t border-slate-200 bg-white flex items-center gap-2.5">
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t(lang, 'chatInputPlaceholder')}
                  className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B1426]"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="min-h-[42px] px-4 py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">{t(lang, 'sendBtn')}</span>
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 gap-3">
              <MessageCircle className="w-10 h-10 text-slate-300" />
              <p className="text-sm max-w-sm">{t(lang, 'chatEmpty')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
