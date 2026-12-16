import { useState, useEffect, useRef } from 'react';
import { Send, Loader2 } from 'lucide-react';
import { chatService, type Message } from '@/services/chat';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Avatar } from '@/components/ui/avatar';
import { useAuth } from '@/contexts/AuthContext';
import { tx } from '../locales/tx';

interface TripChatProps {
  tripId: string;
  onClose?: () => void;
}

function useTripChatMessages(tripId: string, userId?: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    const initialize = async () => {
      setLoading(true);
      setChatError(null);
      try {
        const data = await chatService.getMessages(tripId);
        if (!active) {return;}
        setMessages(data);

        const unreadIds = data
          .filter(message => message.sender_id !== (userId ?? '') && !message.read_by.includes(userId ?? ''))
          .map(message => message.id);
        if (unreadIds.length > 0) {
          void chatService.markAsRead(unreadIds).catch(() => {
            console.error('Failed to mark trip messages as read.');
          });
        }
      } catch {
        console.error('Failed to load trip messages.');
        if (active) {setChatError(tx('tripChat.failed_to_load_messages'));}
      } finally {
        if (active) {setLoading(false);}
      }

      if (!active) {return;}
      try {
        const stop = chatService.subscribeToTrip(
          tripId,
          message => {
            setMessages(previous => [...previous, message]);
            if (message.sender_id !== userId) {
              void chatService.markAsRead([message.id]).catch(() => {
                console.error('Failed to mark trip message as read.');
              });
            }
          },
          () => {
            console.error('Trip chat subscription failed.');
            setChatError(tx('tripChat.failed_to_load_messages'));
          },
        );
        if (active) {unsubscribe = stop;}
        else {stop();}
      } catch {
        console.error('Failed to subscribe to trip chat.');
        if (active) {setChatError(tx('tripChat.failed_to_load_messages'));}
      }
    };

    void initialize();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [tripId, userId]);

  return { messages, loading, chatError, setChatError };
}

export function TripChat({ tripId, onClose }: TripChatProps) {
  const { user } = useAuth();
  const { messages, loading, chatError, setChatError } = useTripChatMessages(tripId, user?.id);
  const [newMessage, setNewMessage] = useState('');
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  };

   useEffect(() => {
     scrollToBottom();
   }, [messages]);

  const handleSend = async () => {
    if (!newMessage.trim() || sending) {return;}

    setSending(true);
    setChatError(null);
    try {
      await chatService.sendMessage({
        tripId,
        content: newMessage.trim(),
      });
      setNewMessage('');
      inputRef.current?.focus();
    } catch {
      console.error('Failed to send trip message.');
      setChatError(tx('tripChat.failed_to_send_message'));
    } finally {
      setSending(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  if (loading) {
    return (
      <Card className="flex items-center justify-center h-96">
        <Loader2 className="animate-spin" size={32} />
      </Card>
    );
  }

  return (
    <Card className="flex flex-col h-[600px] max-h-[80vh]">
      <div className="flex items-center justify-between p-4 border-b">
        <h3 className="font-semibold">{tx('tripChat.trip_chat')}</h3>
        {onClose && (
          <button aria-label={tx('common.close')} onClick={() => { void onClose(); }} className="text-[var(--wasel-text-dim)] hover:text-[var(--wasel-text)]">
            ✕
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="text-center text-[var(--wasel-text-muted)] py-8">
            {tx('tripChat.no_messages_yet_start_the_conversation')}
          </div>
        ) : (
          messages.map(message => {
            const isOwn = message.sender_id === user?.id;
            return (
              <div key={message.id} className={`flex gap-3 ${isOwn ? 'flex-row-reverse' : ''}`}>
                <Avatar className="w-8 h-8 flex-shrink-0">
                  {message.sender?.avatar_url ? (
                    <img src={message.sender.avatar_url} alt={message.sender.full_name} />
                  ) : (
                    <div className="w-full h-full bg-[var(--wasel-cyan)] flex items-center justify-center text-[var(--wasel-ink)] text-sm">
                      {message.sender?.full_name?.[0] || '?'}
                    </div>
                  )}
                </Avatar>
                <div className={`flex-1 ${isOwn ? 'text-right' : ''}`}>
                  <div
                    className={`inline-block px-4 py-2 rounded-lg max-w-[70%] ${
                      isOwn ? 'bg-[var(--wasel-cyan)] text-[var(--wasel-ink)]' : 'bg-[var(--wasel-card)] text-[var(--wasel-text)]'
                    }`}
                  >
                    {message.content}
                  </div>
                  <div className="text-xs text-[var(--wasel-text-muted)] mt-1">
                    {new Date(message.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="p-4 border-t">
        {chatError && (
          <p className="text-xs text-destructive mb-2" role="alert">{chatError}</p>
        )}
        <div className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={newMessage}
            onChange={e => setNewMessage(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder={tx('messages.typeMessage')}
            className="flex-1 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-[var(--wasel-cyan)] focus:border-transparent"
            disabled={sending}
          />
          <Button aria-label={tx('common.sendMessage')} onClick={() => { void handleSend(); }} disabled={!newMessage.trim() || sending} className="px-4">
            {sending ? <Loader2 className="animate-spin" size={20} /> : <Send size={20} />}
          </Button>
        </div>
      </div>
    </Card>
  );
}
