import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TripChat } from '../TripChat';

const chatMocks = vi.hoisted(() => ({
  getMessages: vi.fn(),
  markAsRead: vi.fn(),
  sendMessage: vi.fn(),
  subscribeToTrip: vi.fn(),
}));

vi.mock('@/services/chat', () => ({
  chatService: chatMocks,
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}));

describe('TripChat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chatMocks.getMessages.mockResolvedValue([]);
    chatMocks.markAsRead.mockResolvedValue(undefined);
    chatMocks.subscribeToTrip.mockReturnValue(vi.fn());
  });

  it('sends a message and clears the composer after success', async () => {
    chatMocks.sendMessage.mockResolvedValue({ id: 'message-1' });
    render(<TripChat tripId="trip-1" />);

    const composer = await screen.findByRole('textbox');
    fireEvent.change(composer, { target: { value: '  Hello driver  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.sendMessage' }));

    await waitFor(() => {
      expect(chatMocks.sendMessage).toHaveBeenCalledWith({
        tripId: 'trip-1',
        content: 'Hello driver',
      });
    });
    expect((composer as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a send error and keeps the draft when sending fails', async () => {
    chatMocks.sendMessage.mockRejectedValue(new Error('Message could not be sent'));
    render(<TripChat tripId="trip-1" />);

    const composer = await screen.findByRole('textbox');
    fireEvent.change(composer, { target: { value: 'Keep this draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.sendMessage' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Message could not be sent');
    expect((composer as HTMLInputElement).value).toBe('Keep this draft');
  });
});
